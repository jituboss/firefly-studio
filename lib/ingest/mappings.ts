/**
 * The user's capture configuration, validated and compiled once per message.
 *
 * Mappings live in the database as loose rows (`kind`, `pattern`, `value`) because a rule editor
 * needs to add one at a time and a profile export needs to carry them all. Nothing here trusts a
 * row: a value that does not fit its kind is dropped and reported, and a pattern that is not a
 * valid regular expression matches nothing instead of throwing in the middle of an SMS.
 */

import { z } from 'zod';
import type { Mapping, MappingKind, TxType } from './types';
import { isCatastrophic, safeRegex } from './filters';
import { CONCEPT_KEYS } from './concepts';

const text = z.string().trim().min(1).max(200);
const txType = z.enum(['withdrawal', 'deposit', 'transfer']);

export const MAPPING_SCHEMAS = {
  /** A card / account reference (or a word like "wallet") → the user's Firefly account. */
  account_ref: z.object({
    account: text,
    /** Per-currency override: a USD purchase on a dual-currency card goes to its USD account. */
    currencyAccounts: z.record(z.string(), text).optional(),
  }),
  /** "When the message looks like X, change these fields." */
  rule: z.object({
    when: z
      .object({
        type: txType.optional(),
        /** Exact amount, e.g. "20000.00" — the way one fixed instalment is told apart from another. */
        amount: z.string().optional(),
        kind: z.string().optional(),
      })
      .optional(),
    set: z.object({
      type: txType.optional(),
      source: text.optional(),
      destination: text.optional(),
      category: text.optional(),
      description: text.optional(),
      tags: z.array(text).max(10).optional(),
    }),
  }),
  /** A spelling of a payee → the one name Firefly should have. */
  payee_alias: z.object({
    name: text,
    category: text.optional(),
    /** Match the whole name, case-insensitively, instead of treating `pattern` as a regex. */
    exact: z.boolean().optional(),
    /** Studio added this from a correction the owner made. */
    learned: z.boolean().optional(),
  }),
  /** Messages matching `pattern` are not transactions. */
  ignore: z.object({ note: z.string().max(200).optional() }),
  /** `pattern` is a category; the value is the budget its withdrawals count against. */
  category_budget: z.object({ budget: text }),
  /**
   * `pattern` is one of the user's own category names. It can stand for a concept ("food" is what
   * I call Eating out) and answer to other spellings, so a pack's "food" and a model's "dining"
   * both land on the one category the user actually keeps.
   */
  category: z.object({
    concept: z
      .string()
      .refine((c) => CONCEPT_KEYS.includes(c), 'Unknown concept.')
      .optional(),
    aliases: z.array(text).max(30).optional(),
  }),
  /** `pattern` is a regex over the description; it settles a category when the payee did not. */
  keyword: z.object({ category: text }),
  /** `pattern` is a payee; booking it also tags the transaction with the payee's name (trips). */
  travel: z.object({}),
} satisfies Record<MappingKind, z.ZodType>;

export type AccountRefValue = z.infer<typeof MAPPING_SCHEMAS.account_ref>;
export type RuleValue = z.infer<typeof MAPPING_SCHEMAS.rule>;
export type PayeeAliasValue = z.infer<typeof MAPPING_SCHEMAS.payee_alias>;

export const MAPPING_KINDS = Object.keys(MAPPING_SCHEMAS) as MappingKind[];

export function validateMapping(
  kind: MappingKind,
  pattern: string,
  value: unknown,
): { ok: true; pattern: string; value: Record<string, unknown> } | { ok: false; error: string } {
  const trimmed = pattern.trim();
  if (!trimmed) return { ok: false, error: 'A pattern is required.' };
  if (trimmed.length > 300) return { ok: false, error: 'That pattern is too long.' };
  const parsed = MAPPING_SCHEMAS[kind].safeParse(value ?? {});
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid value.' };
  // Patterns that are regexes must compile; the others are plain text.
  const regexKinds: MappingKind[] = ['ignore', 'rule', 'keyword'];
  if (regexKinds.includes(kind) && isCatastrophic(trimmed)) {
    return {
      ok: false,
      error:
        'That pattern could run for a very long time. Simplify it (no repeated groups like (a+)+).',
    };
  }
  if (regexKinds.includes(kind) && !safeRegex(trimmed)) {
    return { ok: false, error: 'That is not a valid pattern (regular expression).' };
  }
  if (kind === 'payee_alias' && !(parsed.data as PayeeAliasValue).exact && !safeRegex(trimmed)) {
    return { ok: false, error: 'That is not a valid pattern (regular expression).' };
  }
  return { ok: true, pattern: trimmed, value: parsed.data as Record<string, unknown> };
}

export interface CompiledRule {
  id: string;
  pattern: string;
  rx: RegExp;
  when: { type?: TxType; amount?: string; kind?: string };
  set: RuleValue['set'];
}

export interface CompiledAlias {
  id: string;
  pattern: string;
  rx: RegExp | null;
  exact: string | null;
  name: string;
  category: string | null;
}

export interface CompiledCategory {
  name: string;
  concept: string | null;
  /** The name and its aliases, lower case. */
  names: Set<string>;
}

export interface CompiledKeyword {
  pattern: string;
  rx: RegExp;
  category: string;
}

export interface CompiledMappings {
  ignore: string[];
  rules: CompiledRule[];
  accountRefs: { pattern: string; value: AccountRefValue }[];
  aliases: CompiledAlias[];
  /** Keyed by lower-case category name. */
  categoryBudget: Record<string, string>;
  categories: CompiledCategory[];
  keywords: CompiledKeyword[];
  travel: Set<string>;
  /** Rows that did not validate, for the rules page to show. */
  rejected: { id: string; kind: MappingKind; reason: string }[];
}

export function compileMappings(rows: readonly Mapping[]): CompiledMappings {
  const out: CompiledMappings = {
    ignore: [],
    rules: [],
    accountRefs: [],
    aliases: [],
    categoryBudget: {},
    categories: [],
    keywords: [],
    travel: new Set(),
    rejected: [],
  };

  for (const row of rows) {
    if (!row.enabled) continue;
    const check = validateMapping(row.kind, row.pattern, row.value);
    if (!check.ok) {
      out.rejected.push({ id: row.id, kind: row.kind, reason: check.error });
      continue;
    }
    const value = check.value;
    switch (row.kind) {
      case 'ignore':
        out.ignore.push(check.pattern);
        break;
      case 'rule': {
        const v = value as RuleValue;
        const rx = safeRegex(check.pattern);
        if (rx)
          out.rules.push({
            id: row.id,
            pattern: check.pattern,
            rx,
            when: v.when ?? {},
            set: v.set,
          });
        break;
      }
      case 'account_ref':
        out.accountRefs.push({ pattern: check.pattern, value: value as AccountRefValue });
        break;
      case 'payee_alias': {
        const v = value as PayeeAliasValue;
        out.aliases.push({
          id: row.id,
          pattern: check.pattern,
          rx: v.exact ? null : safeRegex(check.pattern),
          exact: v.exact ? check.pattern.toLowerCase() : null,
          name: v.name,
          category: v.category ?? null,
        });
        break;
      }
      case 'category_budget':
        out.categoryBudget[check.pattern.toLowerCase()] = (value as { budget: string }).budget;
        break;
      case 'category': {
        const v = value as { concept?: string; aliases?: string[] };
        out.categories.push({
          name: check.pattern,
          concept: v.concept ?? null,
          names: new Set([check.pattern, ...(v.aliases ?? [])].map((n) => n.toLowerCase())),
        });
        break;
      }
      case 'keyword': {
        const rx = safeRegex(check.pattern);
        if (rx)
          out.keywords.push({
            pattern: check.pattern,
            rx,
            category: (value as { category: string }).category,
          });
        break;
      }
      case 'travel':
        out.travel.add(check.pattern);
        break;
    }
  }
  // The most specific nickname wins, whatever order the rows were added in. The sort is stable and
  // the rows arrive oldest first (then by id), so equally long keys keep a fixed order too.
  out.accountRefs.sort((a, b) => b.pattern.trim().length - a.pattern.trim().length);
  return out;
}

export const EMPTY_MAPPINGS: CompiledMappings = compileMappings([]);

/**
 * The row that already says this: same kind and pattern, whatever its case. Booking rules may
 * share a pattern when their conditions differ, which is how one instalment amount is told apart.
 */
export function duplicateOf(
  rows: readonly { id: string; kind: string; pattern: string; value: unknown }[],
  kind: MappingKind,
  pattern: string,
  value: unknown,
  ignoreId?: string,
): string | null {
  const when = (v: unknown) =>
    JSON.stringify(
      Object.entries((v as { when?: Record<string, unknown> } | null)?.when ?? {})
        .filter(([, x]) => x)
        .sort(),
    );
  const wanted = pattern.trim().toLowerCase();
  return (
    rows.find(
      (r) =>
        r.id !== ignoreId &&
        r.kind === kind &&
        r.pattern.trim().toLowerCase() === wanted &&
        (kind !== 'rule' || when(r.value) === when(value)),
    )?.id ?? null
  );
}
