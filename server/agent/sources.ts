import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { agentCalls, agentSources, fireflyConnections } from '@/server/db/schema';
import { tokenHint } from '@/server/crypto';
import { hashToken } from '@/server/ingest/sources';
import { agentSettingsOf, type AgentSettings } from '@/lib/agent/scopes';

/**
 * An agent source: one program's access to one Firefly. Entirely separate from Capture's sources —
 * its own table, its own token prefix, and Capture's pages never read it.
 */

export const AGENT_TOKEN_PREFIX = 'fsa_';
export const MIN_ADOPTED_TOKEN = 20;

export type AgentStatus = 'active' | 'paused';

export interface AgentSource {
  id: string;
  label: string;
  status: AgentStatus;
  tokenHint: string;
  connectionId: string;
  connectionLabel: string;
  settings: AgentSettings;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export const newAgentToken = (): string =>
  `${AGENT_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;

const columns = {
  id: agentSources.id,
  label: agentSources.label,
  status: agentSources.status,
  tokenHint: agentSources.tokenHint,
  connectionId: agentSources.connectionId,
  connectionLabel: fireflyConnections.label,
  settings: agentSources.settings,
  lastUsedAt: agentSources.lastUsedAt,
  createdAt: agentSources.createdAt,
};

const shape = (row: {
  id: string;
  label: string;
  status: string;
  tokenHint: string;
  connectionId: string;
  connectionLabel: string;
  settings: Record<string, unknown>;
  lastUsedAt: Date | null;
  createdAt: Date;
}): AgentSource => ({
  ...row,
  status: row.status === 'paused' ? 'paused' : 'active',
  settings: agentSettingsOf(row.settings),
});

export async function listAgentSources(userId: string): Promise<AgentSource[]> {
  const rows = await db
    .select(columns)
    .from(agentSources)
    .innerJoin(fireflyConnections, eq(fireflyConnections.id, agentSources.connectionId))
    .where(eq(agentSources.userId, userId))
    .orderBy(desc(agentSources.createdAt));
  return rows.map(shape);
}

export async function getAgentSource(userId: string, id: string): Promise<AgentSource | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select(columns)
    .from(agentSources)
    .innerJoin(fireflyConnections, eq(fireflyConnections.id, agentSources.connectionId))
    .where(and(eq(agentSources.userId, userId), eq(agentSources.id, id)))
    .limit(1);
  return row ? shape(row) : null;
}

export class TokenInUseError extends Error {}

export async function createAgentSource(input: {
  userId: string;
  connectionId: string;
  label: string;
  settings: AgentSettings;
  /** Keep a token the agent already has, so its configuration need not change. */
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

  const token = input.token ?? newAgentToken();
  const [taken] = await db
    .select({ id: agentSources.id })
    .from(agentSources)
    .where(eq(agentSources.tokenHash, hashToken(token)))
    .limit(1);
  if (taken) throw new TokenInUseError('That token is already used by an agent.');

  const [row] = await db
    .insert(agentSources)
    .values({
      userId: input.userId,
      connectionId: input.connectionId,
      label: input.label.trim().slice(0, 80) || 'My agent',
      tokenHash: hashToken(token),
      tokenHint: tokenHint(token),
      settings: input.settings as unknown as Record<string, unknown>,
    })
    .returning({ id: agentSources.id });
  return { id: row!.id, token };
}

export async function rotateAgentToken(userId: string, id: string): Promise<string | null> {
  const token = newAgentToken();
  const rows = await db
    .update(agentSources)
    .set({ tokenHash: hashToken(token), tokenHint: tokenHint(token), updatedAt: new Date() })
    .where(and(eq(agentSources.id, id), eq(agentSources.userId, userId)))
    .returning({ id: agentSources.id });
  return rows.length ? token : null;
}

export async function updateAgentSource(
  userId: string,
  id: string,
  patch: { label?: string; status?: AgentStatus; settings?: AgentSettings },
): Promise<boolean> {
  const rows = await db
    .update(agentSources)
    .set({
      ...(patch.label !== undefined
        ? { label: patch.label.trim().slice(0, 80) || 'My agent' }
        : {}),
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.settings ? { settings: patch.settings as unknown as Record<string, unknown> } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(agentSources.id, id), eq(agentSources.userId, userId)))
    .returning({ id: agentSources.id });
  return rows.length > 0;
}

/** Revoke: the token stops working at once, and the calls it made go with it. */
export async function deleteAgentSource(userId: string, id: string): Promise<void> {
  await db
    .delete(agentSources)
    .where(and(eq(agentSources.id, id), eq(agentSources.userId, userId)));
}

/** The source a bearer token belongs to. Hashed here; the database never sees the token. */
export async function findAgentByToken(token: string) {
  const [row] = await db
    .select()
    .from(agentSources)
    .where(eq(agentSources.tokenHash, hashToken(token)))
    .limit(1);
  return row ?? null;
}

export async function touchAgent(id: string): Promise<void> {
  await db.update(agentSources).set({ lastUsedAt: new Date() }).where(eq(agentSources.id, id));
}

export async function agentCallCounts(
  userId: string,
): Promise<Record<string, { total: number; refused: number }>> {
  const rows = await db
    .select({
      sourceId: agentCalls.sourceId,
      total: sql<number>`count(*)::int`,
      refused: sql<number>`count(*) filter (where ${agentCalls.status} = 'refused')::int`,
    })
    .from(agentCalls)
    .where(
      and(eq(agentCalls.userId, userId), sql`${agentCalls.createdAt} > now() - interval '30 days'`),
    )
    .groupBy(agentCalls.sourceId);
  return Object.fromEntries(rows.map((r) => [r.sourceId, { total: r.total, refused: r.refused }]));
}
