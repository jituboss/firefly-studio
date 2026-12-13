import 'server-only';
import { activeUserIds } from '@/server/auth/active';
import { and, inArray, isNotNull, lte, sql, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMessages } from '@/server/db/schema';
import { getEnv } from '@/lib/env';
import { logger } from '@/lib/logger';
import { purgeOldText } from './messages';
import { processMessage } from './process';
import { purgeOldCalls } from '@/server/agent/calls';

/**
 * Capture's background loop.
 *
 * A message is stored before it is read, so something has to come back for the ones that were
 * left half-way: a model that was down, a Firefly that timed out, a restart in the middle of a
 * booking. This runs inside the app process (there is no separate worker) and does four things:
 *
 *   1. re-reads messages whose retry time has come,
 *   2. un-sticks anything left in `processing` by a crash,
 *   3. books the half of a two-message event whose other half never came (see `pairing.ts`),
 *   4. blanks raw text past the retention window.
 *
 * Safe with more than one instance: claiming a message is a single conditional UPDATE.
 */

const TICK_MS = 60_000;
let started = false;

export async function sweepOnce(): Promise<{
  retried: number;
  flushed: number;
  unstuck: number;
  purged: number;
}> {
  const unstuck = await db
    .update(ingestMessages)
    .set({ status: 'failed', nextAttemptAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(ingestMessages.status, 'processing'),
        sql`${ingestMessages.updatedAt} < now() - interval '5 minutes'`,
      ),
    )
    .returning({ id: ingestMessages.id });

  const due = await db
    .select({ id: ingestMessages.id })
    .from(ingestMessages)
    .where(
      and(
        inArray(ingestMessages.status, ['received', 'failed']),
        inArray(ingestMessages.userId, activeUserIds()),
        isNotNull(ingestMessages.nextAttemptAt),
        lte(ingestMessages.nextAttemptAt, new Date()),
      ),
    )
    .limit(20);
  for (const row of due) await processMessage(row.id);

  // Halves of a pair whose partner never came: book each on its own.
  const waited = await db
    .select({ id: ingestMessages.id })
    .from(ingestMessages)
    .where(
      and(
        eq(ingestMessages.status, 'held'),
        lte(ingestMessages.nextAttemptAt, new Date()),
        inArray(ingestMessages.userId, activeUserIds()),
      ),
    )
    .limit(20);
  let flushed = 0;
  for (const row of waited) {
    const taken = await db
      .update(ingestMessages)
      .set({ status: 'received', updatedAt: new Date() })
      .where(and(eq(ingestMessages.id, row.id), eq(ingestMessages.status, 'held')))
      .returning({ id: ingestMessages.id });
    if (taken.length === 0) continue; // its partner just arrived and claimed it
    await processMessage(row.id, { noPair: true });
    flushed += 1;
  }

  const purged = await purgeOldText(getEnv().CAPTURE_RETENTION_DAYS);
  // Agents' call log is an audit trail, not an archive.
  await purgeOldCalls(90).catch(() => 0);
  return { retried: due.length, flushed, unstuck: unstuck.length, purged };
}

export function startCaptureSweeper(): void {
  if (started) return;
  started = true;
  const tick = () => {
    sweepOnce()
      .then((result) => {
        if (result.retried || result.flushed || result.unstuck || result.purged)
          logger.info(result, 'Capture sweep');
      })
      .catch((error: unknown) => logger.warn({ err: error }, 'Capture sweep failed'));
  };
  const timer = setInterval(tick, TICK_MS);
  timer.unref();
  setTimeout(tick, 15_000).unref();
}
