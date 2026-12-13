/**
 * A profile is everything a person has taught Capture, in one JSON file: which packs they read
 * with, how unknowns are handled, and their rules. It is how a setup moves between instances
 * ("export from the old one, import into the new one"), and how a shipped preset is expressed —
 * a preset is just a profile with a name.
 *
 * Nothing in a profile is a secret: tokens and model keys are never exported.
 */

import { z } from 'zod';
import { MAPPING_KINDS } from './mappings';
import type { MappingKind, Policy } from './types';

const policySchema = z
  .object({
    unknownPayee: z.enum(['review', 'create']),
    fallbackPayee: z.string().trim().max(80),
    unknownRevenue: z.string().trim().max(80),
    defaultAccount: z.string().trim().max(120).nullable(),
    needsReviewTag: z.string().trim().max(40),
    sourceTag: z.string().trim().max(40).nullable(),
    applyRules: z.boolean(),
    bridgeAccount: z.string().trim().max(120).nullable(),
    cardInterest: z.boolean(),
    cardInterestPayee: z.string().trim().max(80),
    cardInterestCategory: z.string().trim().max(120).nullable(),
    cardInterestBudget: z.string().trim().max(120).nullable(),
  })
  .partial();

const mappingSchema = z.object({
  kind: z.string().refine((k): k is MappingKind => (MAPPING_KINDS as string[]).includes(k)),
  pattern: z.string(),
  value: z.record(z.string(), z.unknown()).default({}),
  enabled: z.boolean().optional(),
});

const profileSchema = z.object({
  version: z.literal(1),
  name: z.string().max(80).optional(),
  description: z.string().max(300).optional(),
  /** Pack ids to read with. Absent = leave the source's choice alone. */
  packs: z.array(z.string().max(40)).max(20).optional(),
  policy: policySchema.optional(),
  mappings: z.array(z.unknown()).max(5000).default([]),
});

export interface CaptureProfile {
  version: 1;
  name?: string;
  description?: string;
  packs?: string[];
  policy?: Partial<Policy>;
  mappings: {
    kind: MappingKind;
    pattern: string;
    value: Record<string, unknown>;
    enabled?: boolean;
  }[];
}

/** Read a profile from untrusted JSON. Rows that do not fit are counted, not fatal. */
export function parseProfile(
  input: unknown,
): { ok: true; profile: CaptureProfile; invalid: number } | { ok: false; error: string } {
  const head = profileSchema.safeParse(input);
  if (!head.success) {
    return { ok: false, error: 'That is not a Capture profile (expected version 1).' };
  }
  const mappings: CaptureProfile['mappings'] = [];
  let invalid = 0;
  for (const row of head.data.mappings) {
    const parsed = mappingSchema.safeParse(row);
    if (parsed.success) mappings.push({ ...parsed.data, kind: parsed.data.kind as MappingKind });
    else invalid += 1;
  }
  const { mappings: _rows, ...rest } = head.data;
  void _rows;
  return { ok: true, profile: { ...rest, mappings }, invalid };
}

export function buildProfile(input: {
  name?: string;
  packs?: string[];
  policy?: Partial<Policy>;
  mappings: readonly {
    kind: MappingKind;
    pattern: string;
    value: Record<string, unknown>;
    enabled: boolean;
  }[];
}): CaptureProfile {
  return {
    version: 1,
    ...(input.name ? { name: input.name } : {}),
    ...(input.packs ? { packs: input.packs } : {}),
    ...(input.policy ? { policy: input.policy } : {}),
    mappings: input.mappings.map(({ kind, pattern, value, enabled }) => ({
      kind,
      pattern,
      value,
      enabled,
    })),
  };
}
