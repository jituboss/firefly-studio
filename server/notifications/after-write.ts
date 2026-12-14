import 'server-only';
import { sql } from 'drizzle-orm';
import { after } from 'next/server';
import { db } from '@/server/db';
import { connectionWatermarks } from '@/server/db/schema';
import { forcedConnection } from '@/server/firefly/connection-context';
import { logger } from '@/lib/logger';

/**
 * The person just changed something here. Remember any transaction they made so
 * it is not reported back to them, and look at the connection soon rather than
 * in five minutes.
 */
export async function afterLedgerWrite(
  connectionId: string,
  method: string,
  path: string,
  result: unknown,
): Promise<void> {
  // Agents and background work are not "the person": their writes are news.
  if (forcedConnection()) return;
  try {
    const id = (result as { data?: { id?: unknown } } | undefined)?.data?.id;
    if (method === 'POST' && path.startsWith('/v1/transactions') && typeof id === 'string') {
      const added = JSON.stringify([id]);
      await db
        .insert(connectionWatermarks)
        .values({ connectionId, state: { own: [id] } })
        .onConflictDoUpdate({
          target: connectionWatermarks.connectionId,
          set: {
            state: sql`jsonb_set(${connectionWatermarks.state}, '{own}', coalesce(${connectionWatermarks.state}->'own', '[]'::jsonb) || ${added}::jsonb)`,
          },
        });
    }
    after(async () => {
      const { claim } = await import('@/server/jobs/scheduler');
      const { sweepConnection } = await import('./ledger-sweep');
      if (await claim('sweep', connectionId, 60_000)) await sweepConnection(connectionId);
    });
  } catch (error) {
    logger.warn({ err: error, connectionId }, 'Post-write hook failed');
  }
}
