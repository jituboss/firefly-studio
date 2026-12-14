/**
 * The detectors' judgement, kept apart from the Firefly reading so it can be
 * tested. Dates are `yyyy-MM-dd` strings in the user's calendar.
 */
import { abs, divide, toDecimal } from '@/lib/money';

const DAY = 86_400_000;
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
export const shiftDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export type BudgetAlert = 'budget.exceeded' | 'budget.threshold' | 'budget.pace';

/** At most one of these, the most serious. */
export function budgetAlert(input: {
  spent: string;
  limit: string;
  start: string;
  end: string;
  today: string;
  thresholdPct: number;
}): { kind: BudgetAlert; percent: number; elapsed: number } | null {
  const limit = toDecimal(input.limit);
  if (!limit.greaterThan(0)) return null;
  const percent = Math.floor(divide(abs(input.spent), limit).toNumber() * 100);
  const total = daysBetween(input.start, input.end) + 1;
  const passed = Math.min(total, Math.max(0, daysBetween(input.start, input.today) + 1));
  const elapsed = Math.round((passed / Math.max(1, total)) * 100);

  if (abs(input.spent).greaterThan(limit)) return { kind: 'budget.exceeded', percent, elapsed };
  if (percent >= input.thresholdPct) return { kind: 'budget.threshold', percent, elapsed };
  // Too early in a period, one purchase would look like a runaway pace.
  if (percent < 80 && elapsed >= 10 && elapsed < 100 && percent - elapsed >= 20) {
    return { kind: 'budget.pace', percent, elapsed };
  }
  return null;
}

export type BillState =
  | { kind: 'bill.upcoming'; expected: string; days: number }
  | { kind: 'bill.due_today'; expected: string; days: 0 }
  | { kind: 'bill.overdue'; expected: string; days: number };

export function billState(input: {
  nextExpected: string | null;
  paidDates: string[];
  today: string;
  daysBefore: number;
}): BillState | null {
  const expected = input.nextExpected?.slice(0, 10);
  if (!expected) return null;
  // Paid within the week before it fell due counts: banks post early.
  if (input.paidDates.some((paid) => daysBetween(paid.slice(0, 10), expected) <= 7)) return null;
  const days = daysBetween(input.today, expected);
  if (days < 0) return { kind: 'bill.overdue', expected, days: -days };
  if (days === 0) return { kind: 'bill.due_today', expected, days: 0 };
  if (days <= input.daysBefore) return { kind: 'bill.upcoming', expected, days };
  return null;
}

/** The highest quarter a piggy bank has passed: 0, 25, 50, 75 or 100. */
export function piggyBand(current: string | null, target: string | null): number {
  if (!current || !target || !toDecimal(target).greaterThan(0)) return 0;
  const percent = divide(current, target).toNumber() * 100;
  return percent >= 100 ? 100 : Math.max(0, Math.floor(percent / 25) * 25);
}

/** Within 30 days of the target date and saving evenly would no longer get there. */
export function piggyBehind(input: {
  current: string | null;
  target: string | null;
  start: string | null;
  targetDate: string | null;
  today: string;
}): boolean {
  const { current, target, targetDate } = input;
  if (!current || !target || !targetDate) return false;
  const end = targetDate.slice(0, 10);
  const left = daysBetween(input.today, end);
  if (left < 0 || left > 30) return false;
  const start = input.start?.slice(0, 10) ?? shiftDays(end, -365);
  const total = daysBetween(start, end);
  if (total <= 0) return false;
  const expected = toDecimal(target).times(Math.min(1, daysBetween(start, input.today) / total));
  return toDecimal(current).lessThan(expected.times(0.9));
}

/** The next monthly occurrence of a card's payment day. */
export function nextMonthlyDate(anchor: string, today: string): string {
  const day = Number(anchor.slice(8, 10));
  const at = (year: number, month: number) => {
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(day, last))).toISOString().slice(0, 10);
  };
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const thisMonth = at(year, month);
  return thisMonth >= today ? thisMonth : at(year, month + 1);
}

export interface Movement {
  groupId: string;
  journalId: string;
  type: string;
  date: string;
  amount: string;
  currency: string;
  description: string;
  source: string | null;
  destination: string | null;
}

/** Same type, amount and counterparty within two days, in different groups. */
export function suspectedDuplicates(rows: Movement[]): Array<[Movement, Movement]> {
  const seen = new Map<string, Movement[]>();
  const pairs: Array<[Movement, Movement]> = [];
  for (const row of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = [
      row.type,
      toDecimal(row.amount).toString(),
      row.currency,
      row.source,
      row.destination,
    ].join('|');
    const earlier = seen.get(key) ?? [];
    const twin = earlier.find(
      (other) =>
        other.groupId !== row.groupId &&
        daysBetween(other.date.slice(0, 10), row.date.slice(0, 10)) <= 2,
    );
    if (twin) pairs.push([twin, row]);
    seen.set(key, [...earlier, row]);
  }
  return pairs;
}

export const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** A payment more than 3× what this payee usually takes, given four earlier ones. */
export function unusualSpend(row: Movement, history: Movement[]): number | null {
  if (row.type !== 'withdrawal' || !row.destination) return null;
  const earlier = history
    .filter(
      (other) =>
        other.destination === row.destination &&
        other.currency === row.currency &&
        other.journalId !== row.journalId &&
        other.date <= row.date,
    )
    .map((other) => Math.abs(Number(other.amount)));
  if (earlier.length < 4) return null;
  const usual = median(earlier);
  return usual > 0 && Math.abs(Number(row.amount)) > usual * 3 ? usual : null;
}
