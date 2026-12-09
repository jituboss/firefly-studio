import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '@/server/db';
import { agentDrafts } from '@/server/db/schema';

/** Two-step actions: the first call stores a draft and returns a token; the second spends it. */

const TTL_MS = 15 * 60_000;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createDraft(input: {
  userId: string;
  sourceId: string;
  kind: 'record' | 'adjust';
  payload: Record<string, unknown>;
}): Promise<string> {
  const token = `fsd_${randomBytes(24).toString('base64url')}`;
  await db.insert(agentDrafts).values({
    userId: input.userId,
    sourceId: input.sourceId,
    kind: input.kind,
    tokenHash: hash(token),
    payload: input.payload,
    expiresAt: new Date(Date.now() + TTL_MS),
  });
  return token;
}

/** Spend a token: once, by the source it was issued to, for the kind it was issued for. */
export async function spendDraft(
  sourceId: string,
  kind: 'record' | 'adjust',
  token: string,
): Promise<
  { ok: true; payload: Record<string, unknown> } | { ok: false; reason: 'invalid' | 'expired' }
> {
  const [row] = await db
    .select()
    .from(agentDrafts)
    .where(
      and(
        eq(agentDrafts.tokenHash, hash(token)),
        eq(agentDrafts.sourceId, sourceId),
        eq(agentDrafts.kind, kind),
      ),
    )
    .limit(1);
  if (!row || row.usedAt) return { ok: false, reason: 'invalid' };
  if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: 'expired' };
  const taken = await db
    .update(agentDrafts)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(agentDrafts.id, row.id),
        isNull(agentDrafts.usedAt),
        gt(agentDrafts.expiresAt, new Date()),
      ),
    )
    .returning({ id: agentDrafts.id });
  return taken.length ? { ok: true, payload: row.payload } : { ok: false, reason: 'invalid' };
}
