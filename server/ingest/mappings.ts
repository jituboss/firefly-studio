import 'server-only';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMappings } from '@/server/db/schema';
import { compileMappings, duplicateOf, validateMapping } from '@/lib/ingest/mappings';
import { buildProfile, type CaptureProfile } from '@/lib/ingest/profile';
import type { Mapping, MappingKind, Policy } from '@/lib/ingest/types';

/** A user's rules are read on every message; this keeps that bounded however they got there. */
export const MAX_MAPPINGS = 3000;

export async function listMappings(userId: string): Promise<Mapping[]> {
  const rows = await db
    .select()
    .from(ingestMappings)
    .where(eq(ingestMappings.userId, userId))
    .orderBy(asc(ingestMappings.createdAt), asc(ingestMappings.id));
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as MappingKind,
    pattern: row.pattern,
    value: row.value,
    enabled: row.enabled,
  }));
}

export async function loadCompiledMappings(userId: string) {
  return compileMappings(await listMappings(userId));
}

export async function addMapping(
  userId: string,
  kind: MappingKind,
  pattern: string,
  value: unknown,
): Promise<{ ok: true; id: string } | { ok: false; error: string; duplicate?: boolean }> {
  const check = validateMapping(kind, pattern, value);
  if (!check.ok) return check;
  // Check and insert under one lock, so two saves at once cannot both add the same rule.
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`mappings:${userId}`}))`);
    const rows = await tx.select().from(ingestMappings).where(eq(ingestMappings.userId, userId));
    if (duplicateOf(rows, kind, check.pattern, check.value)) {
      return { ok: false as const, error: DUPLICATE, duplicate: true };
    }
    if (rows.length >= MAX_MAPPINGS) {
      return { ok: false as const, error: `You have reached the limit of ${MAX_MAPPINGS} rules.` };
    }
    const [row] = await tx
      .insert(ingestMappings)
      .values({ userId, kind, pattern: check.pattern, value: check.value })
      .returning({ id: ingestMappings.id });
    return { ok: true as const, id: row!.id };
  });
}

const DUPLICATE = 'You already have a rule for that. Edit or remove the existing one.';

export async function updateMapping(
  userId: string,
  id: string,
  patch: { enabled?: boolean; pattern?: string; value?: unknown },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [existing] = await db
    .select()
    .from(ingestMappings)
    .where(and(eq(ingestMappings.id, id), eq(ingestMappings.userId, userId)))
    .limit(1);
  if (!existing) return { ok: false, error: 'That row no longer exists.' };

  const set: Partial<typeof ingestMappings.$inferInsert> = { updatedAt: new Date() };
  if (patch.enabled !== undefined) set.enabled = patch.enabled;
  if (patch.pattern !== undefined || patch.value !== undefined) {
    const check = validateMapping(
      existing.kind as MappingKind,
      patch.pattern ?? existing.pattern,
      patch.value ?? existing.value,
    );
    if (!check.ok) return check;
    const rows = await listMappings(userId);
    if (duplicateOf(rows, existing.kind as MappingKind, check.pattern, check.value, id)) {
      return { ok: false, error: DUPLICATE };
    }
    set.pattern = check.pattern;
    set.value = check.value;
  }
  await db
    .update(ingestMappings)
    .set(set)
    .where(and(eq(ingestMappings.id, id), eq(ingestMappings.userId, userId)));
  return { ok: true };
}

export async function deleteMapping(userId: string, id: string): Promise<void> {
  await db
    .delete(ingestMappings)
    .where(and(eq(ingestMappings.id, id), eq(ingestMappings.userId, userId)));
}

export function exportProfile(
  mappings: readonly Mapping[],
  extras: { packs?: string[]; policy?: Partial<Policy> } = {},
): CaptureProfile {
  return buildProfile({ ...extras, mappings });
}

/** Add a profile's rows. Rows that already exist (same kind and pattern) are left alone. */
/** Add a profile's rows. Rows that already exist (same kind and pattern) are left alone. */
export async function importProfile(
  userId: string,
  profile: Pick<CaptureProfile, 'mappings'>,
  alreadyInvalid = 0,
): Promise<{ added: number; skipped: number; invalid: number }> {
  const existing = await listMappings(userId);
  const seen = new Set(existing.map((m) => `${m.kind}\u0000${m.pattern.toLowerCase()}`));
  const toInsert: (typeof ingestMappings.$inferInsert)[] = [];
  let skipped = 0;
  let invalid = alreadyInvalid;

  for (const row of profile.mappings) {
    const check = validateMapping(row.kind, String(row.pattern ?? ''), row.value);
    if (!check.ok) {
      invalid += 1;
      continue;
    }
    const key = `${row.kind}\u0000${check.pattern.toLowerCase()}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    toInsert.push({
      userId,
      kind: row.kind,
      pattern: check.pattern,
      value: check.value,
      enabled: row.enabled !== false,
    });
  }
  const room = Math.max(0, MAX_MAPPINGS - existing.length);
  if (toInsert.length > room) {
    invalid += toInsert.length - room;
    toInsert.length = room;
  }
  for (let i = 0; i < toInsert.length; i += 200) {
    await db.insert(ingestMappings).values(toInsert.slice(i, i + 200));
  }
  return { added: toInsert.length, skipped, invalid };
}
