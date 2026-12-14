import 'server-only';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { fireflyConnections, jobRuns, users } from '@/server/db/schema';
import { checkConnectionHealth, listStaleConnections } from '@/server/connections/health';
import { applyRetention } from '@/server/notifications/service';
import { drainDeliveries } from '@/server/notifications/delivery';
import { sweepConnection } from '@/server/notifications/ledger-sweep';
import { runDigests } from '@/server/notifications/digests';
import { logger } from '@/lib/logger';

/**
 * The job runner: a tick a minute inside the app process (or driven by cron).
 *
 * Jobs are rows, not timers. A job is claimed by one conditional upsert, so two
 * replicas never run the same one and a restart loses nothing.
 */

const TICK_MS = 60_000;
const BUDGET_MS = 45_000;

const MINUTE = 60_000;
export const SWEEP_EVERY_MS = 5 * MINUTE;

export async function claim(job: string, scopeId: string, everyMs: number): Promise<boolean> {
  const cutoff = new Date(Date.now() - everyMs + 5_000);
  const rows = await db
    .insert(jobRuns)
    .values({ job, scopeId, lastStartedAt: new Date() })
    .onConflictDoUpdate({
      target: [jobRuns.job, jobRuns.scopeId],
      set: { lastStartedAt: new Date() },
      setWhere: sql`${jobRuns.lastStartedAt} is null or ${jobRuns.lastStartedAt} < ${cutoff}`,
    })
    .returning({ job: jobRuns.job });
  return rows.length > 0;
}

async function run(job: string, scopeId: string, work: () => Promise<unknown>): Promise<void> {
  let error: string | null = null;
  try {
    await work();
  } catch (caught) {
    error = (caught instanceof Error ? caught.message : String(caught)).slice(0, 300);
    logger.warn({ err: caught, job, scopeId }, 'Job failed');
  }
  await db
    .update(jobRuns)
    .set({ lastFinishedAt: new Date(), lastError: error })
    .where(and(eq(jobRuns.job, job), eq(jobRuns.scopeId, scopeId)));
}

export async function tick(): Promise<{ swept: number; delivered: number }> {
  const started = Date.now();
  let swept = 0;

  const rows = await db
    .select({ id: fireflyConnections.id, userId: fireflyConnections.userId })
    .from(fireflyConnections)
    .innerJoin(users, eq(fireflyConnections.userId, users.id))
    .where(and(eq(users.status, 'active'), isNull(users.deletedAt)));

  for (const row of rows) {
    // Whatever is not reached this tick is still overdue at the next.
    if (Date.now() - started > BUDGET_MS) break;
    if (!(await claim('sweep', row.id, SWEEP_EVERY_MS))) continue;
    await run('sweep', row.id, async () => {
      const [stale] = (await listStaleConnections(row.userId)).filter((c) => c.id === row.id);
      if (stale) await checkConnectionHealth(row.userId, row.id);
      await sweepConnection(row.id);
    });
    swept += 1;
  }

  for (const userId of new Set(rows.map((row) => row.userId))) {
    if (Date.now() - started > BUDGET_MS) break;
    if (await claim('digests', userId, 30 * MINUTE)) {
      await run('digests', userId, () => runDigests(userId));
    }
  }

  if (await claim('retention', '', 24 * 60 * MINUTE)) await run('retention', '', applyRetention);

  return { swept, delivered: await drainDeliveries() };
}

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;

export function startScheduler(): void {
  if (timer) return;
  const run = () => {
    if (busy) return;
    busy = true;
    tick()
      .catch((error: unknown) => logger.warn({ err: error }, 'Scheduler tick failed'))
      .finally(() => {
        busy = false;
      });
  };
  timer = setInterval(run, TICK_MS);
  timer.unref();
  setTimeout(run, 20_000).unref();
}
