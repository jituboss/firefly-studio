/** E11-08 — a rule as a portable JSON document. */
import { z } from 'zod';
import { findAction, findTrigger } from '@/lib/rule-vocabulary';
import type { RuleAttributes } from '@/server/firefly/types';

const row = z.object({
  type: z.string().max(100),
  value: z.string().max(1024).nullable().optional(),
  active: z.boolean().default(true),
  stop_processing: z.boolean().default(false),
});

const ruleDocument = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().max(5000).nullable().optional(),
  trigger: z.enum(['store-journal', 'update-journal', 'manual-activation']),
  strict: z.boolean().default(true),
  stop_processing: z.boolean().default(false),
  triggers: z
    .array(row.extend({ prohibited: z.boolean().default(false) }))
    .min(1)
    .max(50),
  actions: z.array(row).min(1).max(50),
});

export type RuleDocument = z.infer<typeof ruleDocument>;

export function ruleToJson(attributes: RuleAttributes): string {
  // Parsing strips ids, order and the group, none of which travel.
  const value = ruleDocument.safeParse(attributes);
  return JSON.stringify(value.success ? value.data : attributes, null, 2);
}

/** Null when the text is not a rule this app understands. */
export function parseRuleJson(text: string): RuleDocument | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = ruleDocument.safeParse(raw);
  if (!parsed.success) return null;
  const known =
    parsed.data.triggers.every((entry) => findTrigger(entry.type)) &&
    parsed.data.actions.every((entry) => findAction(entry.type));
  return known ? parsed.data : null;
}

/** Firefly refuses two rules with one name, so a copy takes the next free one. */
export function freeTitle(title: string, taken: ReadonlySet<string>): string {
  let candidate = title.slice(0, 100);
  for (let n = 2; taken.has(candidate.toLowerCase()) && n < 100; n += 1) {
    candidate = `${title.slice(0, 94)} (${n})`;
  }
  return candidate;
}
