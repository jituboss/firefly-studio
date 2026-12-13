import { safeRegex } from '@/lib/ingest/filters';
import type { Mapping } from '@/lib/ingest/types';
import type { Snapshot, SplitSnapshot } from './snapshot';

/**
 * What the owner's correction of a flagged transaction teaches Capture. Pure.
 *
 * It only ever proposes an *exact* payee alias, for the name Capture actually heard. A rule the
 * owner wrote is never changed, and a name any existing alias (enabled or not) matches is left
 * alone; the one exception is a rule learned here, which a second correction of the same
 * transaction may put right. When it cannot tell what the message called the payee it stays
 * silent: a missed lesson costs one more review, a wrong one books quietly to the wrong place.
 */

export interface Lesson {
  pattern: string;
  value: { name: string; category?: string; exact: true; learned: true };
  /** The learned rule this corrects, rather than adds to. */
  replaces?: string;
}

const lower = (text: string | null | undefined) => (text ?? '').trim().toLowerCase();

/** The payee side: where a withdrawal went, where a deposit came from. */
const payeeOf = (s: SplitSnapshot) =>
  s.type === 'withdrawal' ? s.destinationName : s.type === 'deposit' ? s.sourceName : null;

/** The name the message used, which Capture keeps when it books to the fallback account. */
const merchantOf = (description: string) =>
  /\[merchant:\s*([^\]]+)\]/i.exec(description)?.[1]?.trim() ?? null;

const matching = (name: string, mappings: readonly Mapping[]) =>
  mappings.filter((m) => {
    if (m.kind !== 'payee_alias') return false;
    const exact = (m.value as { exact?: boolean }).exact;
    return exact ? lower(m.pattern) === lower(name) : !!safeRegex(m.pattern)?.test(name);
  });

/** Words a message may use where a name should be. A rule on one of these would catch anything. */
const GENERIC = new Set([
  'atm',
  'cash',
  'cash withdrawal',
  'merchant',
  'online',
  'online payment',
  'other',
  'others',
  'payment',
  'pos',
  'purchase',
  'transaction',
  'transfer',
  'unknown',
  'withdrawal',
]);

/** A name specific enough to hang a rule on: letters in it, or a long number (a wallet number). */
const specific = (name: string) =>
  name.length >= 3 &&
  name.length <= 200 &&
  !GENERIC.has(lower(name)) &&
  (/\p{L}/u.test(name) || /\d{6}/.test(name));

/**
 * The payee name Capture heard, from the steps it recorded while booking. This is the record to
 * trust: the description only carries the name when it did not already contain it.
 */
export function heardIn(trace: unknown): string | null {
  if (!Array.isArray(trace)) return null;
  const names = new Set<string>();
  for (const step of trace as { stage?: unknown; label?: unknown }[]) {
    if (step?.stage !== 'policy' || typeof step.label !== 'string') continue;
    const name = /^Unknown payee “(.+)” → /.exec(step.label)?.[1]?.trim();
    if (name) names.add(name);
  }
  // Two names in one record means it is not clear which was this transaction's.
  return names.size === 1 ? [...names][0]! : null;
}

export function proposeLesson(
  before: Snapshot,
  after: Snapshot,
  mappings: readonly Mapping[],
  options: {
    /** Tags that mean "Studio was not sure". */
    reviewTags: ReadonlySet<string>;
    /** Catch-all names that are never a real payee. */
    placeholders: readonly string[];
    /** The payee name recorded when this was booked, if Capture or an agent booked it. */
    heard?: string | null;
  },
): Lesson | null {
  if (before.splits.length !== 1 || after.splits.length !== 1) return null;
  const was = before.splits[0]!;
  const now = after.splits[0]!;
  const placeholder = new Set(options.placeholders.map(lower));
  const payee = payeeOf(now)?.trim();
  if (!payee || placeholder.has(lower(payee))) return null;

  const flagged = was.tags.some((t) => options.reviewTags.has(t));
  const heard = options.heard?.trim() || merchantOf(was.description);
  const previous = payeeOf(was);
  const category = now.categoryName ?? undefined;
  const changed = lower(previous) !== lower(payee) || lower(category) !== lower(was.categoryName);

  let pattern: string;
  if (heard) {
    pattern = heard;
  } else {
    // No message name kept. Only a category correction on a real payee is safe to remember.
    if (!flagged || lower(previous) !== lower(payee) || !category || !changed) return null;
    pattern = payee;
  }
  if (!specific(pattern) || placeholder.has(lower(pattern))) return null;

  const value: Lesson['value'] = {
    name: payee,
    ...(category ? { category } : {}),
    exact: true,
    learned: true,
  };
  const existing = matching(pattern, mappings);
  if (existing.length === 0) return flagged ? { pattern, value } : null;

  // Correcting a correction: this transaction shows what our own rule says, and is being changed.
  const [rule] = existing;
  const held = rule!.value as { name?: string; learned?: boolean; exact?: boolean };
  if (existing.length > 1 || !rule!.enabled || !held.learned || !held.exact) return null;
  if (!changed || lower(held.name) !== lower(previous)) return null;
  return { pattern: rule!.pattern, value, replaces: rule!.id };
}
