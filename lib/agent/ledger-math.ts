import { type Decimal, abs, add, toDecimal } from '@/lib/money';

/**
 * Arithmetic over transaction splits: the filters, totals and groupings the agent tools share.
 * Pure. Amounts are strings or Decimals, never floats; a total is always per currency (nothing is
 * converted here — the caller does that, with the rates it discloses).
 */

export interface SplitRow {
  transaction_journal_id: string;
  type: string;
  date: string;
  amount: string;
  currency_code: string;
  description: string;
  source_name: string | null;
  destination_name: string | null;
  category_name: string | null;
  budget_name: string | null;
  bill_id?: string | null;
  tags: string[] | null;
  reconciled?: boolean;
}

export interface SplitFilter {
  type?: string;
  /** Own accounts, canonical names: the split touches any of them on either side. */
  accounts?: string[];
  /** Names the other side may be called (a payee and the spellings that mean it). */
  payees?: string[];
  category?: string;
  budget?: string;
  tag?: string;
  minAmount?: string;
  maxAmount?: string;
  descriptionContains?: string;
}

const eq = (a: string | null | undefined, b: string) =>
  (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/** Does this split pass every filter that is set? */
export function matchesSplit(split: SplitRow, filter: SplitFilter): boolean {
  if (filter.type && split.type !== filter.type) return false;
  if (filter.accounts?.length) {
    const hit = filter.accounts.some(
      (name) => eq(split.source_name, name) || eq(split.destination_name, name),
    );
    if (!hit) return false;
  }
  if (filter.payees?.length) {
    // The other side: where a withdrawal went, where a deposit came from; either for a transfer.
    const sides =
      split.type === 'deposit'
        ? [split.source_name]
        : split.type === 'withdrawal'
          ? [split.destination_name]
          : [split.source_name, split.destination_name];
    if (!filter.payees.some((name) => sides.some((side) => eq(side, name)))) return false;
  }
  if (filter.category && !eq(split.category_name, filter.category)) return false;
  if (filter.budget && !eq(split.budget_name, filter.budget)) return false;
  if (filter.tag && !(split.tags ?? []).some((t) => eq(t, filter.tag!))) return false;
  const amount = abs(split.amount);
  if (filter.minAmount && amount.lt(toDecimal(filter.minAmount))) return false;
  if (filter.maxAmount && amount.gt(toDecimal(filter.maxAmount))) return false;
  if (
    filter.descriptionContains &&
    !split.description.toLowerCase().includes(filter.descriptionContains.trim().toLowerCase())
  ) {
    return false;
  }
  return true;
}

export const filterSplits = (splits: readonly SplitRow[], filter: SplitFilter): SplitRow[] =>
  splits.filter((split) => matchesSplit(split, filter));

export interface Totals {
  count: number;
  /** type → currency → sum (positive magnitudes). */
  by_type: Record<string, Record<string, string>>;
}

/** Count and the sum by type and currency of a set of splits. */
export function totalsOf(splits: readonly SplitRow[]): Totals {
  const sums = new Map<string, Map<string, Decimal>>();
  for (const split of splits) {
    const byCurrency = sums.get(split.type) ?? new Map<string, Decimal>();
    byCurrency.set(
      split.currency_code,
      add(byCurrency.get(split.currency_code) ?? 0, abs(split.amount)),
    );
    sums.set(split.type, byCurrency);
  }
  const by_type: Totals['by_type'] = {};
  for (const [type, byCurrency] of [...sums.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    by_type[type] = Object.fromEntries(
      [...byCurrency.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([c, v]) => [c, v.toFixed(2)]),
    );
  }
  return { count: splits.length, by_type };
}

export type GroupBy = 'category' | 'payee' | 'budget' | 'account' | 'month';

/** The label a split falls under for a grouping. */
export function groupKey(split: SplitRow, by: GroupBy): string {
  switch (by) {
    case 'category':
      return split.category_name || 'No category';
    case 'budget':
      return split.budget_name || 'No budget';
    case 'month':
      return split.date.slice(0, 7);
    case 'payee':
      return (split.type === 'deposit' ? split.source_name : split.destination_name) || 'Unknown';
    case 'account':
      return (split.type === 'deposit' ? split.destination_name : split.source_name) || 'Unknown';
  }
}

export interface InsightRow {
  id: string;
  name: string;
  difference: string;
  currency_code: string;
}

/**
 * Splits as the `insight` rows the report builders already take (one per label and currency), so a
 * filtered figure is totalled, converted and ranked by exactly the code an unfiltered one is.
 */
export function toInsightRows(splits: readonly SplitRow[], by: GroupBy): InsightRow[] {
  const sums = new Map<string, { name: string; currency: string; sum: Decimal }>();
  for (const split of splits) {
    const name = groupKey(split, by);
    const key = `${name}\u0000${split.currency_code}`;
    const hit = sums.get(key) ?? { name, currency: split.currency_code, sum: toDecimal(0) };
    hit.sum = add(hit.sum, abs(split.amount));
    sums.set(key, hit);
  }
  return [...sums.values()].map((row) => ({
    id: row.name,
    name: row.name,
    difference: row.sum.toString(),
    currency_code: row.currency,
  }));
}

/** Money as the agent should read it: two places, never Firefly's twelve. */
export const money2 = (value: string | Decimal): string => toDecimal(value).toFixed(2);

/**
 * Is this split paying off a card (or filed under a category the owner says is not spending)?
 * A card *purchase* counts when it is made, so the later payment must not count again.
 */
export function isCardPayment(
  split: Pick<SplitRow, 'type' | 'destination_name' | 'category_name'>,
  cards: ReadonlySet<string>,
  categories: ReadonlySet<string>,
): boolean {
  if (split.type !== 'withdrawal' && split.type !== 'transfer') return false;
  if (cards.has((split.destination_name ?? '').trim().toLowerCase())) return true;
  return (
    split.type === 'withdrawal' && categories.has((split.category_name ?? '').trim().toLowerCase())
  );
}

export interface Excluded<T> {
  kept: T[];
  excluded: T[];
}

/** Split rows into spending and card payments. */
export function withoutCardPayments<
  T extends Pick<SplitRow, 'type' | 'destination_name' | 'category_name'>,
>(rows: readonly T[], cards: ReadonlySet<string>, categories: ReadonlySet<string>): Excluded<T> {
  const kept: T[] = [];
  const excluded: T[] = [];
  for (const row of rows) (isCardPayment(row, cards, categories) ? excluded : kept).push(row);
  return { kept, excluded };
}

/** One decimal place, as a number (percent and usage figures). */
export const round1 = (value: number): number => Math.round(value * 10) / 10;
