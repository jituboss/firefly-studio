import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  agentCalls,
  agentEntries,
  agentSources,
  ingestMessages,
  ingestSources,
  transactionVersions,
} from '@/server/db/schema';
import { fireflyGet, getActiveConnection } from '@/server/firefly/api';
import type { Transaction } from '@/server/firefly/types';
import { addMapping, listMappings, updateMapping } from '@/server/ingest/mappings';
import { listSources, policyOf } from '@/server/ingest/sources';
import { logger } from '@/lib/logger';
import { REVIEW_TAG } from '@/lib/hygiene';
import { heardIn, proposeLesson } from '@/lib/history/learning';
import { sameSnapshot, snapshotOf, type Snapshot } from '@/lib/history/snapshot';

/**
 * Keeping versions, and learning from corrections. Neither may ever stop a write to Firefly: a
 * failure here is logged and the change goes through.
 */

export type VersionAction =
  'original' | 'edited' | 'reviewed' | 'converted' | 'reconciled' | 'restored' | 'outside';

export interface Version {
  id: string;
  action: VersionAction;
  actor: string;
  createdAt: Date;
  snapshot: Snapshot;
}

interface Scope {
  userId: string;
  connectionId: string;
}

const KEEP = 100;

const where = (scope: Scope, groupId: string) =>
  and(
    eq(transactionVersions.userId, scope.userId),
    eq(transactionVersions.connectionId, scope.connectionId),
    eq(transactionVersions.groupId, groupId),
  );

export async function listVersions(scope: Scope, groupId: string): Promise<Version[]> {
  const rows = await db
    .select()
    .from(transactionVersions)
    .where(where(scope, groupId))
    .orderBy(desc(transactionVersions.createdAt))
    .limit(KEEP);
  return rows.map((row) => ({
    id: row.id,
    action: row.action as VersionAction,
    actor: row.actor,
    createdAt: row.createdAt,
    snapshot: row.snapshot as unknown as Snapshot,
  }));
}

export async function getVersion(
  scope: Scope,
  groupId: string,
  versionId: string,
): Promise<Version | null> {
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) return null;
  return (await listVersions(scope, groupId)).find((v) => v.id === versionId) ?? null;
}

/** Add a version unless it is the same as the newest one. */
async function record(
  scope: Scope,
  groupId: string,
  snapshot: Snapshot,
  action: VersionAction,
  actor: string,
): Promise<void> {
  const [latest] = await listVersions(scope, groupId);
  if (latest && sameSnapshot(latest.snapshot, snapshot)) return;
  await db.insert(transactionVersions).values({
    ...scope,
    groupId,
    action,
    actor,
    snapshot: snapshot as unknown as Record<string, unknown>,
  });
  const old = await db
    .select({ id: transactionVersions.id })
    .from(transactionVersions)
    .where(where(scope, groupId))
    .orderBy(desc(transactionVersions.createdAt))
    .offset(KEEP);
  if (old.length) {
    await db.delete(transactionVersions).where(
      inArray(
        transactionVersions.id,
        old.map((o) => o.id),
      ),
    );
  }
}

/** A state Studio found rather than made: the first one, or a change from somewhere else. */
async function observe(scope: Scope, groupId: string, snapshot: Snapshot): Promise<void> {
  const [latest] = await listVersions(scope, groupId);
  await record(scope, groupId, snapshot, latest ? 'outside' : 'original', '');
}

export const readSnapshot = async (groupId: string): Promise<Snapshot | null> => {
  try {
    const { data } = await fireflyGet<{ data: Transaction }>(`/v1/transactions/${groupId}`, {
      noCache: true,
    });
    return snapshotOf(data);
  } catch {
    return null;
  }
};

/**
 * The versions of a transaction that is being looked at, including the state it is in now. Read
 * past the cache: a stale copy would be recorded as if someone had undone the latest change.
 */
export async function historyFor(userId: string, groupId: string): Promise<Version[]> {
  try {
    const connection = await getActiveConnection();
    if (!connection) return [];
    const scope = { userId, connectionId: connection.id };
    const current = await readSnapshot(groupId);
    if (current) await observe(scope, groupId, current);
    return await listVersions(scope, groupId);
  } catch (error) {
    logger.warn({ error, groupId }, 'Transaction history unavailable');
    return [];
  }
}

/** Run a write to one transaction, keeping the state on each side of it. */
export async function tracked<T>(
  input: { userId: string; groupId: string; action: VersionAction; actor?: string },
  write: (before: Snapshot | null) => Promise<T>,
): Promise<{ result: T; before: Snapshot | null; after: Snapshot | null }> {
  const connection = await getActiveConnection();
  const scope = connection ? { userId: input.userId, connectionId: connection.id } : null;
  const before = await readSnapshot(input.groupId);
  const note = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      logger.warn({ error, groupId: input.groupId }, 'Could not keep a transaction version');
    }
  };
  if (scope && before) await note(() => observe(scope, input.groupId, before));
  const result = await write(before);
  const after = await readSnapshot(input.groupId);
  if (scope && after) {
    await note(() => record(scope, input.groupId, after, input.action, input.actor ?? 'you'));
  }
  return { result, before, after };
}

/** Every tag that means "Studio was not sure": the standard one, and any a source renamed it to. */
export async function reviewTags(userId: string): Promise<Set<string>> {
  const tags = new Set([REVIEW_TAG]);
  try {
    for (const source of await listSources(userId)) {
      tags.add(policyOf(source.settings as Record<string, unknown>).needsReviewTag);
    }
  } catch (error) {
    logger.warn({ error }, 'Could not read capture sources');
  }
  return tags;
}

export interface Learned {
  id: string;
  pattern: string;
  name: string;
  category: string | null;
}

/** What Capture or an agent recorded as the payee's name when it booked this transaction. */
async function heardNameFor(userId: string, groupId: string): Promise<string | null> {
  const connection = await getActiveConnection();
  if (!connection) return null;
  // Group ids are only unique within one Firefly, so both lookups are tied to this connection.
  const [message] = await db
    .select({ trace: ingestMessages.trace })
    .from(ingestMessages)
    .innerJoin(ingestSources, eq(ingestSources.id, ingestMessages.sourceId))
    .where(
      and(
        eq(ingestMessages.userId, userId),
        eq(ingestMessages.fireflyGroupId, groupId),
        eq(ingestSources.connectionId, connection.id),
      ),
    )
    .orderBy(desc(ingestMessages.receivedAt))
    .limit(1);
  if (message) return heardIn(message.trace);

  const [entry] = await db
    .select({ summary: agentEntries.summary, trace: agentCalls.trace })
    .from(agentEntries)
    .innerJoin(agentSources, eq(agentSources.id, agentEntries.sourceId))
    .leftJoin(agentCalls, eq(agentCalls.id, agentEntries.callId))
    .where(
      and(
        eq(agentEntries.userId, userId),
        eq(agentEntries.groupId, groupId),
        eq(agentSources.connectionId, connection.id),
      ),
    )
    .limit(1);
  if (!entry) return null;
  const kept = (entry.summary as { heard?: unknown }).heard;
  return typeof kept === 'string' ? kept : heardIn(entry.trace);
}

/** If this correction teaches something safe, keep it as a payee alias the owner can remove. */
export async function learnFromCorrection(
  userId: string,
  groupId: string,
  before: Snapshot | null,
  after: Snapshot | null,
): Promise<Learned | null> {
  if (!before || !after) return null;
  try {
    const placeholders = ['Cash account', 'Fallback', 'Black Hole'];
    for (const source of await listSources(userId)) {
      const policy = policyOf(source.settings as Record<string, unknown>);
      placeholders.push(policy.fallbackPayee, policy.unknownRevenue);
    }
    const lesson = proposeLesson(before, after, await listMappings(userId), {
      reviewTags: await reviewTags(userId),
      placeholders,
      heard: await heardNameFor(userId, groupId),
    });
    if (!lesson) return null;
    let id = lesson.replaces;
    if (id) {
      if (!(await updateMapping(userId, id, { value: lesson.value })).ok) return null;
    } else {
      const added = await addMapping(userId, 'payee_alias', lesson.pattern, lesson.value);
      if (!added.ok) return null;
      id = added.id;
    }
    return {
      id,
      pattern: lesson.pattern,
      name: lesson.value.name,
      category: lesson.value.category ?? null,
    };
  } catch (error) {
    logger.warn({ error }, 'Could not learn from a correction');
    return null;
  }
}
