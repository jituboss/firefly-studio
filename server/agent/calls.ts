import 'server-only';
import { createHash } from 'node:crypto';
import { and, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { agentCalls } from '@/server/db/schema';
import type { Envelope } from '@/lib/agent/envelope';

/** The audit trail and the idempotency store. See the table's comment for the contract. */

export const requestHash = (tool: string, input: unknown): string =>
  createHash('sha256')
    .update(`${tool}:${stableStringify(input)}`)
    .digest('hex');

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export type CallRow = typeof agentCalls.$inferSelect;

/**
 * Start a call. With an idempotency key the insert is the lock: if the key is already there, the
 * earlier call is returned instead and the new one does not run.
 */
export async function beginCall(input: {
  userId: string;
  sourceId: string;
  tool: string;
  key: string | null;
  hash: string;
  via: 'rest' | 'mcp';
}): Promise<{ id: string; existing: null } | { id: null; existing: CallRow }> {
  const inserted = await db
    .insert(agentCalls)
    .values({
      userId: input.userId,
      sourceId: input.sourceId,
      tool: input.tool,
      idempotencyKey: input.key,
      requestHash: input.hash,
      via: input.via,
    })
    .onConflictDoNothing()
    .returning({ id: agentCalls.id });
  if (inserted[0]) return { id: inserted[0].id, existing: null };
  const [existing] = await db
    .select()
    .from(agentCalls)
    .where(
      and(eq(agentCalls.sourceId, input.sourceId), eq(agentCalls.idempotencyKey, input.key ?? '')),
    )
    .limit(1);
  return existing ? { id: null, existing } : beginCall({ ...input, key: null });
}

export async function finishCall(
  id: string,
  result: {
    envelope: Envelope;
    httpStatus: number;
    durationMs: number;
    trace?: Record<string, unknown>[];
  },
): Promise<void> {
  await db
    .update(agentCalls)
    .set({
      status: result.envelope.status,
      errorCode: result.envelope.error?.code ?? null,
      httpStatus: result.httpStatus,
      message: result.envelope.message.slice(0, 500),
      envelope: result.envelope as unknown as Record<string, unknown>,
      trace: result.trace ?? null,
      durationMs: result.durationMs,
    })
    .where(eq(agentCalls.id, id));
}

/** A transient failure must not poison the key: forget the call so a retry runs again. */
export async function forgetCall(id: string): Promise<void> {
  await db.delete(agentCalls).where(eq(agentCalls.id, id));
}

export async function recentCalls(
  userId: string,
  sourceId: string,
  limit = 25,
  statuses?: string[],
): Promise<CallRow[]> {
  return db
    .select()
    .from(agentCalls)
    .where(
      and(
        eq(agentCalls.userId, userId),
        eq(agentCalls.sourceId, sourceId),
        statuses ? inArray(agentCalls.status, statuses) : undefined,
      ),
    )
    .orderBy(desc(agentCalls.createdAt))
    .limit(limit);
}

/** How the last 24 hours went. */
export async function callSummary(
  userId: string,
  sourceId: string,
): Promise<{ total: number; review: number; failed: number }> {
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      review: sql<number>`count(*) filter (where ${agentCalls.status} = 'needs_review')::int`,
      failed: sql<number>`count(*) filter (where ${agentCalls.status} = 'refused')::int`,
    })
    .from(agentCalls)
    .where(
      and(
        eq(agentCalls.userId, userId),
        eq(agentCalls.sourceId, sourceId),
        gt(agentCalls.createdAt, sql`now() - interval '24 hours'`),
      ),
    );
  return row ?? { total: 0, review: 0, failed: 0 };
}

export async function getCall(userId: string, id: string): Promise<CallRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select()
    .from(agentCalls)
    .where(and(eq(agentCalls.userId, userId), eq(agentCalls.id, id)))
    .limit(1);
  return row ?? null;
}

/** Calls older than this are not kept: they are an audit trail, not an archive. */
export async function purgeOldCalls(days: number): Promise<number> {
  const rows = await db
    .delete(agentCalls)
    .where(lt(agentCalls.createdAt, sql`now() - make_interval(days => ${days})`))
    .returning({ id: agentCalls.id });
  return rows.length;
}
