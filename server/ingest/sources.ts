import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { fireflyConnections, ingestMessages, ingestSources } from '@/server/db/schema';
import { tokenHint } from '@/server/crypto';
import { DEFAULT_POLICY, type Policy } from '@/lib/ingest/types';

/**
 * A source is one door into Capture: one phone, one mailbox, one statement folder. It belongs to a
 * user, is bound to the Firefly connection it books into, and is identified on the wire only by a
 * bearer token. The token is shown once, at creation or rotation; the database keeps its hash.
 */

export type SourceStatus = 'active' | 'paused' | 'dry_run';

export interface PublicSource {
  id: string;
  kind: string;
  label: string;
  status: SourceStatus;
  tokenHint: string;
  connectionId: string;
  connectionLabel: string;
  settings: Partial<Policy>;
  lastReceivedAt: Date | null;
  createdAt: Date;
}

export const TOKEN_PREFIX = 'fsc_';

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

export function newToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

export function policyOf(settings: Record<string, unknown> | null | undefined): Policy {
  const s = settings ?? {};
  const str = (key: string, fallback: string) =>
    typeof s[key] === 'string' && (s[key] as string).trim() ? (s[key] as string).trim() : fallback;
  const optional = (key: string, fallback: string | null) =>
    s[key] === null
      ? null
      : typeof s[key] === 'string'
        ? (s[key] as string).trim() || null
        : fallback;
  return {
    unknownPayee: s.unknownPayee === 'create' ? 'create' : 'review',
    fallbackPayee: str('fallbackPayee', DEFAULT_POLICY.fallbackPayee),
    unknownRevenue: str('unknownRevenue', DEFAULT_POLICY.unknownRevenue),
    defaultAccount: optional('defaultAccount', DEFAULT_POLICY.defaultAccount),
    needsReviewTag: str('needsReviewTag', DEFAULT_POLICY.needsReviewTag),
    sourceTag: optional('sourceTag', DEFAULT_POLICY.sourceTag),
    applyRules: typeof s.applyRules === 'boolean' ? s.applyRules : DEFAULT_POLICY.applyRules,
    bridgeAccount: optional('bridgeAccount', DEFAULT_POLICY.bridgeAccount),
    cardInterest: s.cardInterest === true,
    cardInterestPayee: str('cardInterestPayee', DEFAULT_POLICY.cardInterestPayee),
    cardInterestCategory: optional('cardInterestCategory', DEFAULT_POLICY.cardInterestCategory),
    cardInterestBudget: optional('cardInterestBudget', DEFAULT_POLICY.cardInterestBudget),
  };
}

/**
 * The packs a source reads with. `undefined` means it never chose, which is every source made
 * before packs existed — those keep reading with everything.
 */
export function packsOf(
  settings: Record<string, unknown> | null | undefined,
): string[] | undefined {
  const value = settings?.packs;
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;
}

const publicColumns = {
  id: ingestSources.id,
  kind: ingestSources.kind,
  label: ingestSources.label,
  status: ingestSources.status,
  tokenHint: ingestSources.tokenHint,
  connectionId: ingestSources.connectionId,
  connectionLabel: fireflyConnections.label,
  settings: ingestSources.settings,
  lastReceivedAt: ingestSources.lastReceivedAt,
  createdAt: ingestSources.createdAt,
};

export async function listSources(userId: string): Promise<PublicSource[]> {
  const rows = await db
    .select(publicColumns)
    .from(ingestSources)
    .innerJoin(fireflyConnections, eq(fireflyConnections.id, ingestSources.connectionId))
    .where(eq(ingestSources.userId, userId))
    .orderBy(desc(ingestSources.createdAt));
  return rows.map((row) => ({
    ...row,
    status: row.status as SourceStatus,
    settings: row.settings as Partial<Policy>,
  }));
}

export async function getSource(userId: string, id: string): Promise<PublicSource | null> {
  const rows = await db
    .select(publicColumns)
    .from(ingestSources)
    .innerJoin(fireflyConnections, eq(fireflyConnections.id, ingestSources.connectionId))
    .where(and(eq(ingestSources.userId, userId), eq(ingestSources.id, id)))
    .limit(1);
  const row = rows[0];
  return row
    ? { ...row, status: row.status as SourceStatus, settings: row.settings as Partial<Policy> }
    : null;
}

export async function createSource(input: {
  userId: string;
  connectionId: string;
  label: string;
  kind?: string;
  settings?: Record<string, unknown>;
  /** Cutover: keep an existing bearer token so a phone's Shortcut need not change. */
  token?: string;
}): Promise<{ id: string; token: string }> {
  const [owned] = await db
    .select({ id: fireflyConnections.id })
    .from(fireflyConnections)
    .where(
      and(
        eq(fireflyConnections.id, input.connectionId),
        eq(fireflyConnections.userId, input.userId),
      ),
    )
    .limit(1);
  if (!owned) throw new Error('That Firefly connection is not yours.');

  const token = input.token ?? newToken();
  const [row] = await db
    .insert(ingestSources)
    .values({
      userId: input.userId,
      connectionId: input.connectionId,
      kind: input.kind ?? 'sms',
      label: input.label.trim().slice(0, 80) || 'My phone',
      tokenHash: hashToken(token),
      tokenHint: tokenHint(token),
      settings: input.settings ?? {},
    })
    .returning({ id: ingestSources.id });
  return { id: row!.id, token };
}

export async function rotateSourceToken(userId: string, id: string): Promise<string | null> {
  const token = newToken();
  const rows = await db
    .update(ingestSources)
    .set({ tokenHash: hashToken(token), tokenHint: tokenHint(token), updatedAt: new Date() })
    .where(and(eq(ingestSources.id, id), eq(ingestSources.userId, userId)))
    .returning({ id: ingestSources.id });
  return rows.length ? token : null;
}

export async function updateSource(
  userId: string,
  id: string,
  patch: { label?: string; status?: SourceStatus; settings?: Record<string, unknown> },
): Promise<boolean> {
  const rows = await db
    .update(ingestSources)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(ingestSources.id, id), eq(ingestSources.userId, userId)))
    .returning({ id: ingestSources.id });
  return rows.length > 0;
}

export async function deleteSource(userId: string, id: string): Promise<void> {
  await db
    .delete(ingestSources)
    .where(and(eq(ingestSources.id, id), eq(ingestSources.userId, userId)));
}

/** The source a bearer token belongs to. The token is hashed here; the database never sees it. */
export async function findSourceByToken(token: string) {
  const [row] = await db
    .select()
    .from(ingestSources)
    .where(eq(ingestSources.tokenHash, hashToken(token)))
    .limit(1);
  return row ?? null;
}

export async function touchSource(id: string): Promise<void> {
  await db
    .update(ingestSources)
    .set({ lastReceivedAt: new Date() })
    .where(eq(ingestSources.id, id));
}

export interface SourceStats {
  total: number;
  booked: number;
  skipped: number;
  needsInput: number;
  failed: number;
  duplicate: number;
}

export async function sourceStats(userId: string, sourceId?: string): Promise<SourceStats> {
  const rows = await db
    .select({ status: ingestMessages.status, n: sql<number>`count(*)::int` })
    .from(ingestMessages)
    .where(
      and(
        eq(ingestMessages.userId, userId),
        ...(sourceId ? [eq(ingestMessages.sourceId, sourceId)] : []),
        sql`${ingestMessages.receivedAt} > now() - interval '30 days'`,
      ),
    )
    .groupBy(ingestMessages.status);
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
  const total = rows.reduce((sum, r) => sum + r.n, 0);
  return {
    total,
    booked: by.booked ?? 0,
    skipped: by.skipped ?? 0,
    needsInput: by.needs_input ?? 0,
    failed: by.failed ?? 0,
    duplicate: by.duplicate ?? 0,
  };
}
