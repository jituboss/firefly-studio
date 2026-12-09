import { convert, type RateTable } from '@/lib/fx';
import { type Decimal, toDecimal } from '@/lib/money';
import { insightTotal } from '@/lib/reports';
import {
  money2,
  round1,
  toInsightRows,
  totalsOf,
  type InsightRow,
  type SplitRow,
} from './ledger-math';

/** What was left out of a figure because no exchange rate was stored for it, with the amounts. */
export interface Unconverted {
  currency: string;
  amount: string;
}

export function unconvertedOf(
  rows: readonly Pick<InsightRow, 'difference' | 'currency_code'>[],
  currency: string,
  rates: RateTable | null,
): Unconverted[] {
  const target = currency.toUpperCase();
  const sums = new Map<string, Decimal>();
  for (const row of rows) {
    const code = (row.currency_code ?? '').toUpperCase();
    if (!code || code === target) continue;
    const value = toDecimal(row.difference).abs();
    if (rates && convert(value.toString(), code, target, rates) !== null) continue;
    sums.set(code, (sums.get(code) ?? toDecimal(0)).plus(value));
  }
  return [...sums.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, sum]) => ({ currency: code, amount: sum.toFixed(2) }));
}

/** Card payments (or other non-spending rows) that a report left out. */
export interface ExcludedNote {
  count: number;
  by_currency: Record<string, string>;
}

export function excludedNote(excluded: readonly SplitRow[]): ExcludedNote {
  const t = totalsOf(excluded);
  const byCurrency: Record<string, string> = {};
  for (const sums of Object.values(t.by_type)) {
    for (const [code, v] of Object.entries(sums)) {
      byCurrency[code] = toDecimal(byCurrency[code] ?? 0)
        .plus(v)
        .toFixed(2);
    }
  }
  return { count: excluded.length, by_currency: byCurrency };
}

const ymOf = (iso: string) => iso.slice(0, 7);

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The calendar months a range touches, each clipped to the range. */
export function monthsOf(range: { start: string; end: string }) {
  const out: { month: string; start: string; end: string }[] = [];
  let y = Number(range.start.slice(0, 4));
  let m = Number(range.start.slice(5, 7));
  const last = range.end.slice(0, 7);
  const pad = (n: number) => String(n).padStart(2, '0');
  while (`${y}-${pad(m)}` <= last && out.length < 48) {
    const first = `${y}-${pad(m)}-01`;
    const end = `${y}-${pad(m)}-${pad(lastDay(y, m))}`;
    out.push({
      month: `${y}-${pad(m)}`,
      start: first < range.start ? range.start : first,
      end: end > range.end ? range.end : end,
    });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

type InsightEntry = { difference: string; currency_code?: string | null };

/**
 * Cash flow from the two sources the `income` and `spending` reports use, so the three agree:
 * income is Firefly's income insight, spending is the withdrawals left after card payments.
 */
export function composeFlow(input: {
  months: { month: string }[];
  incomeAll: readonly InsightEntry[];
  incomeByMonth: readonly (readonly InsightEntry[])[];
  spending: readonly SplitRow[];
  currency: string;
  rates: RateTable | null;
}) {
  const { currency, rates } = input;
  const rows = (entries: readonly InsightEntry[]) =>
    entries.map((e) => ({ difference: e.difference, currency_code: e.currency_code ?? '' }));
  const income = insightTotal(rows(input.incomeAll) as never, currency, rates);
  const spendRows = toInsightRows(input.spending, 'category');
  const spent = insightTotal(spendRows, currency, rates);
  const net = toDecimal(income).minus(spent);
  const months = input.months.map((m, i) => {
    const earned = insightTotal(rows(input.incomeByMonth[i] ?? []) as never, currency, rates);
    const out = insightTotal(
      toInsightRows(
        input.spending.filter((r) => ymOf(r.date) === m.month),
        'category',
      ),
      currency,
      rates,
    );
    return {
      month: `${m.month}-01`,
      income: money2(earned),
      spending: money2(out),
      net: money2(toDecimal(earned).minus(out)),
    };
  });
  const all = [...rows(input.incomeAll), ...spendRows];
  const notConverted = unconvertedOf(all, currency, rates);
  const lost = new Set(notConverted.map((n) => n.currency));
  const converted = [
    ...new Set(
      all
        .map((e) => (e.currency_code ?? '').toUpperCase())
        .filter((c) => c && c !== currency.toUpperCase() && !lost.has(c)),
    ),
  ].sort();
  return {
    income: money2(income),
    spending: money2(spent),
    net: money2(net),
    savingsRate: toDecimal(income).isZero() ? null : round1(net.div(income).times(100).toNumber()),
    months,
    convertedFrom: converted,
    notConverted,
  };
}

/** Budgets that have a limit in the period but no spending, so Firefly's overview left them out. */
export function unusedBudgets(
  present: readonly string[],
  budgets: readonly { id: string; name: string }[],
  limits: readonly { budgetId: string; amount: string; currency: string }[],
  currency: string,
  rates: RateTable | null,
) {
  const have = new Set(present.map((n) => n.toLowerCase()));
  const names = new Map(budgets.map((b) => [b.id, b.name]));
  const sums = new Map<string, Decimal>();
  for (const limit of limits) {
    const name = names.get(limit.budgetId);
    if (!name || have.has(name.toLowerCase()) || toDecimal(limit.amount).lte(0)) continue;
    const code = limit.currency.toUpperCase();
    const value =
      code === currency.toUpperCase()
        ? limit.amount
        : rates
          ? convert(limit.amount, code, currency, rates)
          : null;
    if (value === null) continue;
    sums.set(name, (sums.get(name) ?? toDecimal(0)).plus(value));
  }
  return [...sums.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, budgeted]) => ({
      name,
      budgeted: budgeted.toString(),
      spent: '0',
      left: budgeted.toString(),
      overspent: '0',
      usage: 0,
      variance: budgeted.toString(),
    }));
}
