import 'server-only';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { agentEntries } from '@/server/db/schema';
import type { Candidate } from '@/lib/ingest/types';
import { summaryOf } from '@/lib/agent/summary';
import type { EntrySummary } from '@/lib/agent/envelope';

/**
 * What each agent source created. This table is the whole of an agent's authority over
 * existing entries: `revise` and `undo` look an id up here, by source, and nothing else.
 */

export type AgentEntryRow = typeof agentEntries.$inferSelect;

export async function rememberEntry(input: {
  userId: string;
  sourceId: string;
  callId: string | null;
  groupId: string;
  kind?: 'record' | 'adjust';
  candidate: Candidate;
  /** The payee name as heard, when it was booked to the fallback account: learning needs it. */
  heard?: string | null;
}): Promise<string> {
  const [row] = await db
    .insert(agentEntries)
    .values({
      userId: input.userId,
      sourceId: input.sourceId,
      callId: input.callId,
      groupId: input.groupId,
      kind: input.kind ?? 'record',
      summary: {
        ...summaryOf(input.candidate),
        ...(input.heard ? { heard: input.heard } : {}),
      } as Record<string, unknown>,
    })
    .onConflictDoUpdate({
      target: [agentEntries.sourceId, agentEntries.groupId],
      set: { state: 'active', updatedAt: new Date() },
    })
    .returning({ id: agentEntries.id });
  return row!.id;
}

export async function findEntry(sourceId: string, id: string): Promise<AgentEntryRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select()
    .from(agentEntries)
    .where(and(eq(agentEntries.sourceId, sourceId), eq(agentEntries.id, id)))
    .limit(1);
  return row ?? null;
}

export async function findEntryByGroup(
  sourceId: string,
  groupId: string,
): Promise<AgentEntryRow | null> {
  const [row] = await db
    .select()
    .from(agentEntries)
    .where(and(eq(agentEntries.sourceId, sourceId), eq(agentEntries.groupId, groupId)))
    .limit(1);
  return row ?? null;
}

export async function listEntries(sourceId: string, limit: number): Promise<AgentEntryRow[]> {
  return db
    .select()
    .from(agentEntries)
    .where(eq(agentEntries.sourceId, sourceId))
    .orderBy(desc(agentEntries.createdAt))
    .limit(limit);
}

export async function updateEntry(
  id: string,
  patch: { summary?: EntrySummary; state?: 'active' | 'undone' | 'gone'; revised?: boolean },
): Promise<void> {
  await db
    .update(agentEntries)
    .set({
      ...(patch.summary ? { summary: patch.summary as unknown as Record<string, unknown> } : {}),
      ...(patch.state ? { state: patch.state } : {}),
      ...(patch.revised ? { revisions: sql`${agentEntries.revisions} + 1` } : {}),
      updatedAt: new Date(),
    })
    .where(eq(agentEntries.id, id));
}

/** Which of these Firefly groups did this agent create? (id by group id) */
export async function entriesByGroups(
  sourceId: string,
  groupIds: string[],
): Promise<Map<string, AgentEntryRow>> {
  if (groupIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(agentEntries)
    .where(and(eq(agentEntries.sourceId, sourceId), inArray(agentEntries.groupId, groupIds)));
  return new Map(rows.map((row) => [row.groupId, row]));
}
