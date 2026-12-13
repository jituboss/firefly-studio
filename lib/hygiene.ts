/**
 * Ledger hygiene — pure helpers (no I/O) behind /accounts/hygiene and the review inbox.
 *
 * "Same payee, different spelling" is what quietly multiplies expense accounts when transactions arrive from SMS or
 * imports: FOODI, Foodi Express, FOODI EXPRESS LIMITED. The key below strips legal suffixes, place words and
 * punctuation so those collapse to one group, while keeping genuinely different names apart (Coffee Express vs Coffee
 * World stay separate: only an exact normalised match groups).
 */

const NOISE =
  /\b(limited|ltd|bangladesh|bd|dhaka|express|restaurant|restaurent|pvt|inc|llc|co|com)\b|[^a-z0-9]/gi;

export const REVIEW_TAG = 'needs-review';

export function normPayee(name: string): string {
  return name.toLowerCase().replace(NOISE, '');
}

export interface NamedAccount {
  id: string;
  name: string;
}

/** Groups of ≥ 2 accounts that normalise to the same key. The suggested target is the most "plain" spelling. */
export function findDuplicateGroups<T extends NamedAccount>(accounts: readonly T[]): T[][] {
  const byKey = new Map<string, T[]>();
  for (const account of accounts) {
    const key = normPayee(account.name);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), account]);
  }
  return [...byKey.values()]
    .filter((group) => group.length > 1)
    .map((group) => [...group].sort(plainFirst))
    .sort((a, b) => a[0]!.name.localeCompare(b[0]!.name));
}

/** Mixed case beats ALL CAPS, shorter beats longer ("Foodi" before "FOODI EXPRESS LIMITED"). */
function plainFirst(a: NamedAccount, b: NamedAccount): number {
  const caps = (s: string) => (s === s.toUpperCase() && s !== s.toLowerCase() ? 1 : 0);
  return (
    caps(a.name) - caps(b.name) || a.name.length - b.name.length || a.name.localeCompare(b.name)
  );
}

/** The tags of a split with the review tag removed (what "mark reviewed" writes back). */
export function withoutReviewTag(tags: readonly string[] | null | undefined): string[] {
  return (tags ?? []).filter((tag) => tag !== REVIEW_TAG);
}

/** Tags less any in `drop` (the review tag may have been renamed on a source). */
export function withoutTags(
  tags: readonly string[] | null | undefined,
  drop: ReadonlySet<string>,
): string[] {
  return (tags ?? []).filter((tag) => !drop.has(tag));
}
