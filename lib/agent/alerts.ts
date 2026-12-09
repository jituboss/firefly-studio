import { daysBetween, fromIso, toIso, type Ymd } from '@/lib/ingest/dates';
import { normName } from '@/lib/ingest/canon';
import { type Decimal, formatMoney, toDecimal } from '@/lib/money';
import { lastDayOfMonth } from './ranges';
import type { SplitRow } from './ledger-math';

/**
 * What needs attention today. Studio decides; the agent only delivers. Pure: the caller fetches
 * the bills, cards, budgets and spending, this decides which of them is a finding.
 */

export interface AlertThresholds {
  /** Bills due within this many days. */
  billsDays: number;
  /** Cards whose payment is due within this many days. */
  cardDays: number;
  /** A budget is at risk from this share spent… */
  budgetSpentPercent: number;
  /** …when it is also this many percentage points ahead of the calendar month. */
  budgetAheadPoints: number;
  /** A spend is unusual from this many times the payee's usual amount… */
  unusualMultiple: number;
  /** …and at least this much (in the primary currency). */
  unusualFloor: string;
  /** Any single spend at or above this is reported whatever the history says. */
  bigAmount: string;
}

export const ALERT_DEFAULTS: AlertThresholds = {
  billsDays: 3,
  cardDays: 5,
  budgetSpentPercent: 80,
  budgetAheadPoints: 15,
  unusualMultiple: 3,
  unusualFloor: '1000',
  bigAmount: '10000',
};

export type AlertKind = 'bill_due' | 'card_due' | 'budget_pace' | 'unusual_spend';

export interface Finding {
  kind: AlertKind;
  severity: 'info' | 'warn' | 'high';
  title: string;
  detail: string;
  amount?: string;
  currency?: string;
  /** Pages in Studio that show it, as paths (the agent adds the host). */
  links?: { label: string; path: string }[];
}

export interface AlertBill {
  id?: string;
  name: string;
  /** Firefly's band for what the bill costs. */
  min?: string;
  max?: string;
  /** The next date Firefly expects it, or null. */
  nextExpected: string | null;
  amount: string;
  currency: string;
}

export interface AlertCard {
  name: string;
  /** What is owed, a positive number. */
  owed: string;
  currency: string;
  /** Day of the month the payment is due, when the owner has set it. */
  dueDay: number | null;
}

export interface AlertBudget {
  name: string;
  limit: string;
  spent: string;
  currency: string;
}

export interface AlertInput {
  today: Ymd;
  thresholds: AlertThresholds;
  primaryCurrency: string;
  bills: readonly AlertBill[];
  cards: readonly AlertCard[];
  budgets: readonly AlertBudget[];
  /** Withdrawals on the day being checked. */
  spendToday: readonly SplitRow[];
  /** Earlier withdrawals, to learn what each payee usually costs. */
  history: readonly SplitRow[];
  /** Recent withdrawals and transfers: a bill with a matching one has been paid. */
  payments?: readonly SplitRow[];
  /** Payees never reported as unusual (catch-all accounts). */
  excludePayees?: readonly string[];
  /** An amount in the primary currency, or null when there is no rate. */
  toPrimary(amount: string, currency: string): Decimal | null;
}

const money = (v: Decimal | string) => toDecimal(v).toFixed(2);
const fmt = (v: Decimal | string, currency: string) =>
  formatMoney(toDecimal(v).toFixed(2), { currency });

function median(values: Decimal[]): Decimal {
  const sorted = [...values].sort((a, b) => a.cmp(b));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : sorted[mid - 1]!.plus(sorted[mid]!).div(2);
}

/** A monthly bill is often paid well before its due date (a utility paid ten days early is still that cycle's). */
const EARLY_DAYS = 14;

/**
 * Has this bill been paid since its due date? Firefly only knows a payment when the withdrawal
 * was linked to the bill; owners often did not link it, so a withdrawal also counts when it is to
 * a payee that is named like the bill and the amount is inside the bill's band (a tenth either
 * way). The window opens two weeks before the due date, for a bill paid early.
 */
export function billPaid(
  bill: AlertBill,
  due: Ymd,
  today: Ymd,
  payments: readonly SplitRow[],
): boolean {
  const key = normName(bill.name);
  const lo = toDecimal(bill.min ?? bill.amount).times(0.9);
  const hi = toDecimal(bill.max ?? bill.amount).times(1.1);
  for (const row of payments) {
    const when = fromIso(row.date.slice(0, 10));
    if (!when || daysBetween(when, due) < -EARLY_DAYS || daysBetween(when, today) > 0) continue;
    if (bill.id && row.bill_id === bill.id) return true;
    const names = [normName(row.destination_name), normName(row.description)];
    const named =
      key.length >= 3 && names.some((n) => n.length >= 3 && (n.includes(key) || key.includes(n)));
    const value = toDecimal(row.amount).abs();
    if (named && value.gte(lo) && value.lte(hi)) return true;
  }
  return false;
}

/** The next date on or after `today` that falls on `day` of a month (clamped to the month's end). */
export function nextDueDate(today: Ymd, day: number): Ymd {
  const clamp = (y: number, m: number): Ymd => ({ y, m, d: Math.min(day, lastDayOfMonth(y, m)) });
  const here = clamp(today.y, today.m);
  if (daysBetween(here, today) >= 0) return here;
  return today.m === 12 ? clamp(today.y + 1, 1) : clamp(today.y, today.m + 1);
}

export function buildAlerts(input: AlertInput): Finding[] {
  const { today, thresholds: t } = input;
  const findings: Finding[] = [];

  for (const bill of input.bills) {
    const due = fromIso(bill.nextExpected);
    if (!due) continue;
    const days = daysBetween(due, today);
    if (days > t.billsDays || days < -14) continue;
    if (days <= 0 && billPaid(bill, due, today, input.payments ?? [])) continue;
    findings.push({
      kind: 'bill_due',
      severity: days <= 0 ? 'high' : 'warn',
      title:
        days < 0
          ? `${bill.name} was due ${-days} day${days === -1 ? '' : 's'} ago`
          : days === 0
            ? `${bill.name} is due today`
            : `${bill.name} is due in ${days} day${days === 1 ? '' : 's'}`,
      detail: `Expected ${toIso(due)}, about ${fmt(bill.amount, bill.currency)}.${days < 0 ? ' No matching payment found since then.' : ''}`,
      amount: money(bill.amount),
      currency: bill.currency,
      links: [{ label: 'Bills', path: '/bills' }],
    });
  }

  for (const card of input.cards) {
    if (card.dueDay === null || toDecimal(card.owed).lte(0)) continue;
    const due = nextDueDate(today, card.dueDay);
    const days = daysBetween(due, today);
    if (days > t.cardDays) continue;
    findings.push({
      kind: 'card_due',
      severity: days <= 1 ? 'high' : 'warn',
      title:
        days === 0
          ? `${card.name} payment is due today`
          : `${card.name} payment is due in ${days} day${days === 1 ? '' : 's'}`,
      detail: `${fmt(card.owed, card.currency)} owed; due ${toIso(due)}.`,
      amount: money(card.owed),
      currency: card.currency,
      links: [{ label: 'Accounts', path: '/accounts' }],
    });
  }

  const elapsed = (today.d / lastDayOfMonth(today.y, today.m)) * 100;
  for (const budget of input.budgets) {
    const limit = toDecimal(budget.limit);
    if (limit.lte(0)) continue;
    const spent = toDecimal(budget.spent);
    const used = spent.div(limit).times(100).toNumber();
    const over = spent.gt(limit);
    if (!over && !(used >= t.budgetSpentPercent && used - elapsed >= t.budgetAheadPoints)) continue;
    findings.push({
      kind: 'budget_pace',
      severity: over ? 'high' : 'warn',
      title: over
        ? `${budget.name} is over budget`
        : `${budget.name} is ${Math.round(used)}% spent`,
      detail: over
        ? `Spent ${fmt(spent, budget.currency)} of ${fmt(limit, budget.currency)}, ${fmt(spent.minus(limit), budget.currency)} over.`
        : `Spent ${fmt(spent, budget.currency)} of ${fmt(limit, budget.currency)} with ${Math.round(elapsed)}% of the month gone.`,
      amount: money(spent),
      currency: budget.currency,
      links: [{ label: 'Budgets', path: '/budgets' }],
    });
  }

  // Unusual spending: against what the payee usually costs, or simply big. Catch-all payees are
  // skipped, and when a payee has several, the one furthest from usual is the one reported.
  const skip = new Set((input.excludePayees ?? []).map((n) => normName(n)));
  const usual = new Map<string, Decimal[]>();
  for (const row of input.history) {
    const value = input.toPrimary(row.amount, row.currency_code);
    const key = normName(row.destination_name);
    if (!value || !key) continue;
    usual.set(key, [...(usual.get(key) ?? []), value.abs()]);
  }
  const floor = toDecimal(t.unusualFloor);
  const big = toDecimal(t.bigAmount);
  const best = new Map<string, { finding: Finding; ratio: number }>();
  for (const row of input.spendToday) {
    if (skip.has(normName(row.destination_name))) continue;
    const value = input.toPrimary(row.amount, row.currency_code)?.abs();
    if (!value) continue;
    const payee = row.destination_name ?? 'Unknown';
    const past = usual.get(normName(row.destination_name)) ?? [];
    const typical = past.length >= 2 ? median(past) : null;
    const isBig = value.gte(big);
    const isUnusual =
      !!typical && typical.gt(0) && value.gte(typical.times(t.unusualMultiple)) && value.gte(floor);
    if (!isBig && !isUnusual) continue;
    const ratio =
      typical && typical.gt(0) ? value.div(typical).toNumber() : value.div(big).toNumber();
    const finding: Finding = {
      kind: 'unusual_spend',
      severity: isBig ? 'high' : 'warn',
      title: `${fmt(value, input.primaryCurrency)} at ${payee}`,
      detail: isUnusual
        ? `About ${ratio.toFixed(1)}× what ${payee} usually costs (usually ${fmt(typical!, input.primaryCurrency)}).`
        : `A single spend of ${fmt(value, input.primaryCurrency)}, at or above ${fmt(big, input.primaryCurrency)}.`,
      amount: money(value),
      currency: input.primaryCurrency,
      links: [{ label: 'Transactions', path: '/transactions' }],
    };
    const key = normName(row.destination_name) || payee;
    const hit = best.get(key);
    if (!hit || ratio > hit.ratio) best.set(key, { finding, ratio });
  }
  findings.push(
    ...[...best.values()].sort((a, b) => b.ratio - a.ratio).map((entry) => entry.finding),
  );

  const rank = { high: 0, warn: 1, info: 2 } as const;
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
