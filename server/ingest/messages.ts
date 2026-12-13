import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { and, count, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMessages, ingestSources } from '@/server/db/schema';
import { open, seal } from '@/server/crypto';
import { sealContext } from '@/server/crypto/contexts';
import { normaliseForHash } from '@/lib/ingest/body';
import type { MessageStatus, TraceStep } from '@/lib/ingest/types';

const context = sealContext.ingestMessage;

export const contentHash = (text: string): string =>
  createHash('sha256').update(normaliseForHash(text)).digest('hex');

export async function storeMessage(input: {
  sourceId: string;
  userId: string;
  text: string;
  sender: string | null;
  status?: MessageStatus;
  reason?: string;
}): Promise<{ id: string }> {
  const id = randomUUID();
  const sealed = seal(input.text, context(id));
  await db.insert(ingestMessages).values({
    id,
    sourceId: input.sourceId,
    userId: input.userId,
    rawCiphertext: sealed.ciphertext,
    rawNonce: sealed.nonce,
    rawAuthTag: sealed.authTag,
    keyVersion: sealed.keyVersion,
    sender: input.sender,
    contentHash: contentHash(input.text),
    status: input.status ?? 'received',
    reason: input.reason ?? null,
  });
  return { id };
}

export interface MessageRow {
  id: string;
  sourceId: string;
  sourceLabel: string;
  status: MessageStatus;
  skipCode: string | null;
  reason: string | null;
  parser: string | null;
  sender: string | null;
  candidate: Record<string, unknown> | null;
  trace: TraceStep[];
  fireflyGroupId: string | null;
  error: string | null;
  attempts: number;
  receivedAt: Date;
  processedAt: Date | null;
  /** The sealed text, opened; null once the retention window has blanked it. */
  text: string | null;
}

type Raw = typeof ingestMessages.$inferSelect;

export function openText(
  row: Pick<Raw, 'id' | 'rawCiphertext' | 'rawNonce' | 'rawAuthTag' | 'keyVersion'>,
): string | null {
  if (!row.rawCiphertext || !row.rawNonce || !row.rawAuthTag) return null;
  try {
    return open(
      {
        ciphertext: row.rawCiphertext,
        nonce: row.rawNonce,
        authTag: row.rawAuthTag,
        keyVersion: row.keyVersion,
      },
      context(row.id),
    );
  } catch {
    return null;
  }
}

function present(row: Raw, sourceLabel: string): MessageRow {
  return {
    id: row.id,
    sourceId: row.sourceId,
    sourceLabel,
    status: row.status as MessageStatus,
    skipCode: row.skipCode,
    reason: row.reason,
    parser: row.parser,
    sender: row.sender,
    candidate: row.candidate,
    trace: (row.trace ?? []) as TraceStep[],
    fireflyGroupId: row.fireflyGroupId,
    error: row.error,
    attempts: row.attempts,
    receivedAt: row.receivedAt,
    processedAt: row.processedAt,
    text: openText(row),
  };
}

export async function listMessages(
  userId: string,
  opts: { status?: MessageStatus[]; sourceId?: string; limit?: number; offset?: number } = {},
): Promise<{ rows: MessageRow[]; total: number }> {
  const where = and(
    eq(ingestMessages.userId, userId),
    opts.status?.length ? inArray(ingestMessages.status, opts.status) : undefined,
    opts.sourceId ? eq(ingestMessages.sourceId, opts.sourceId) : undefined,
  );
  const [rows, totals] = await Promise.all([
    db
      .select({ m: ingestMessages, label: ingestSources.label })
      .from(ingestMessages)
      .innerJoin(ingestSources, eq(ingestSources.id, ingestMessages.sourceId))
      .where(where)
      .orderBy(desc(ingestMessages.receivedAt))
      .limit(opts.limit ?? 50)
      .offset(opts.offset ?? 0),
    db.select({ n: count() }).from(ingestMessages).where(where),
  ]);
  return { rows: rows.map((r) => present(r.m, r.label)), total: totals[0]?.n ?? 0 };
}

export async function getMessage(userId: string, id: string): Promise<MessageRow | null> {
  const [row] = await db
    .select({ m: ingestMessages, label: ingestSources.label })
    .from(ingestMessages)
    .innerJoin(ingestSources, eq(ingestSources.id, ingestMessages.sourceId))
    .where(and(eq(ingestMessages.id, id), eq(ingestMessages.userId, userId)))
    .limit(1);
  return row ? present(row.m, row.label) : null;
}

/** Blank the raw text of old messages. The parsed result and the trace stay. */
export async function purgeOldText(days: number): Promise<number> {
  const rows = await db
    .update(ingestMessages)
    .set({ rawCiphertext: null, rawNonce: null, rawAuthTag: null })
    .where(
      and(
        lt(ingestMessages.receivedAt, sql`now() - make_interval(days => ${days})`),
        sql`${ingestMessages.rawCiphertext} is not null`,
      ),
    )
    .returning({ id: ingestMessages.id });
  return rows.length;
}
