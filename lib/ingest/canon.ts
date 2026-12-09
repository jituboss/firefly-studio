/**
 * Name matching: what counts as "the same payee", and the one budget rule that is not a matter
 * of taste. Nothing here is vocabulary — categories live in `concepts.ts` and the user's rules.
 */

const NOISE =
  /\b(limited|ltd|bangladesh|bd|dhaka|express|restaurant|restaurent|pvt|inc|llc|co|com)\b|[^a-z0-9]/gi;

/** 'FOODI EXPRESS LIMITED' → 'foodi'; 'firsttrip.com' → 'firsttrip'. For matching payee spellings only. */
export function normName(name: string | null | undefined): string {
  return (name ?? '').toLowerCase().replace(NOISE, '');
}

/** The existing account that is the same payee spelled differently, or null. Exact normalised match only. */
export function matchKnown(name: string, known: ReadonlyMap<string, string>): string | null {
  const key = normName(name);
  return key ? (known.get(key) ?? null) : null;
}

/** Budgets exist for withdrawals only; the table is the user's, keyed by lower-case category. */
export function budgetFor(
  category: string | null,
  type: string,
  table: Readonly<Record<string, string>>,
): string | null {
  if (type !== 'withdrawal' || !category) return null;
  return table[category.toLowerCase()] ?? null;
}
