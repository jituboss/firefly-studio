import { addDaysYmd, dayNumber, fromIso, toIso, type Ymd } from '@/lib/ingest/dates';
import { normName } from '@/lib/ingest/canon';
import { type Decimal, toDecimal } from '@/lib/money';
import { lastDayOfMonth } from './ranges';

/**
 * Recurring charges found in spending history. Deterministic and tunable; no model.
 *
 * A *series* is the same payee, in the same currency, charged at a steady cadence for a steady
 * amount:
 *
 *   - **cadence** — the gaps between charges sit within a tolerance of one of weekly (7 days),
 *     fortnightly (14), monthly (≈ 30), quarterly (≈ 91) or yearly (≈ 365). A gap of about two
 *     cadences is a *missed* charge, not a different rhythm. The tolerance is `tolerancePercent` of
 *     the cadence (at least 2 days, at most 20).
 *   - **minimum occurrences** — default 3 (a yearly charge needs only 2). Fewer is a one-off.
 *   - **steady amount** — across the last eight charges the amounts fall into at most two groups
 *     (the old price and the new one), three when there are six or more. A shop where the amount
 *     varies every time is not a subscription.
 *
 * Whether a series is *tracked* is decided against the owner's Firefly bills and recurring
 * transactions by name (never by guessing at amounts).
 */

export type Cadence = 'weekly' | 'fortnightly' | 'monthly' | 'quarterly' | 'yearly';

const NOMINAL: Record<Cadence, number> = {
  weekly: 7,
  fortnightly: 14,
  monthly: 30.4,
  quarterly: 91.3,
  yearly: 365,
};
const PER_YEAR: Record<Cadence, number> = {
  weekly: 52,
  fortnightly: 26,
  monthly: 12,
  quarterly: 4,
  yearly: 1,
};
const ORDER: Cadence[] = ['weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly'];

export interface Charge {
  date: string;
  amount: string;
  currency: string;
  payee: string;
  billId?: string | null;
}

export interface BillRef {
  id: string;
  name: string;
  active: boolean;
}

export interface DetectOptions {
  today: Ymd;
  /** Default 3. */
  minOccurrences?: number;
  /** Default 15. */
  tolerancePercent?: number;
  /** Names of recurring transactions the owner already set up in Firefly. */
  recurrences?: readonly string[];
  /** Payees the owner never wants reported. */
  ignore?: readonly string[];
}

export interface Series {
  payee: string;
  currency: string;
  cadence: Cadence;
  occurrences: number;
  typical_amount: string;
  last_amount: string;
  last_charged: string;
  next_expected: string;
  /** `steady`: the same amount each time; `drifting`: changes a little each time (interest on a falling balance). */
  amount_pattern: 'steady' | 'drifting';
  /** `active`; `overdue` (a charge is late); `stopped` (more than 2½ cadences without one). */
  status: 'active' | 'overdue' | 'stopped';
  /** The owner already has an active Firefly bill or recurring transaction for it. */
  tracked: boolean;
  bill: string | null;
  monthly_cost: string;
  yearly_cost: string;
}

export interface Change {
  payee: string;
  currency: string;
  cadence: Cadence;
  old_amount: string;
  new_amount: string;
  since: string;
  percent: number;
}

export interface Missed {
  payee: string;
  currency: string;
  cadence: Cadence;
  amount: string;
  expected_on: string;
  /** `overdue`: the latest one has not come; `gap`: one was skipped earlier in the series. */
  kind: 'overdue' | 'gap';
  days_late: number | null;
}

export interface Detected {
  series: Series[];
  changes: Change[];
  missed: Missed[];
  untracked: Series[];
}

const money = (v: Decimal) => v.toFixed(2);

function median(values: Decimal[]): Decimal {
  const sorted = [...values].sort((a, b) => a.cmp(b));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : sorted[mid - 1]!.plus(sorted[mid]!).div(2);
}

function addMonths(date: Ymd, months: number): Ymd {
  const index = date.y * 12 + (date.m - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return { y, m, d: Math.min(date.d, lastDayOfMonth(y, m)) };
}

export function nextAfter(last: Ymd, cadence: Cadence): Ymd {
  switch (cadence) {
    case 'weekly':
      return addDaysYmd(last, 7);
    case 'fortnightly':
      return addDaysYmd(last, 14);
    case 'monthly':
      return addMonths(last, 1);
    case 'quarterly':
      return addMonths(last, 3);
    case 'yearly':
      return addMonths(last, 12);
  }
}

/**
 * A short cadence is easy to hit by chance (any three payments about two weeks apart look like a
 * fortnightly charge), so weekly and fortnightly series need more evidence than a monthly one.
 */
const MIN_BY_CADENCE: Record<Cadence, number> = {
  weekly: 6,
  fortnightly: 4,
  monthly: 3,
  quarterly: 3,
  yearly: 2,
};

/** Amounts that move a little each time, never a lot: each change within 12%, typically within 5%. */
function drifts(amounts: Decimal[]): boolean {
  if (amounts.length < 4) return false;
  const steps = amounts.slice(1).map((v, i) =>
    v
      .minus(amounts[i]!)
      .abs()
      .div(amounts[i]!.isZero() ? 1 : amounts[i]!)
      .toNumber(),
  );
  const sorted = [...steps].sort((a, b) => a - b);
  return Math.max(...steps) <= 0.12 && sorted[Math.floor(sorted.length / 2)]! <= 0.05;
}

const toleranceDays = (cadence: Cadence, percent: number) =>
  Math.max(2, Math.min(20, (NOMINAL[cadence] * percent) / 100));

/** Which cadence the gaps (in days) follow, or null. */
function cadenceOf(gaps: number[], percent: number, minOccurrences: number): Cadence | null {
  let best: { cadence: Cadence; hits: number } | null = null;
  for (const cadence of ORDER) {
    const tol = toleranceDays(cadence, percent);
    const nominal = NOMINAL[cadence];
    const hits = gaps.filter((g) => Math.abs(g - nominal) <= tol).length;
    const skipped = gaps.filter((g) => Math.abs(g - 2 * nominal) <= tol * 1.5).length;
    const needed = cadence === 'yearly' ? 1 : Math.max(2, minOccurrences - 1);
    if (hits < needed) continue;
    if (hits / gaps.length < 0.6 || (hits + skipped) / gaps.length < 0.8) continue;
    if (!best || hits > best.hits) best = { cadence, hits };
  }
  return best?.cadence ?? null;
}

/** Group amounts that are within `percent` of each other; how many groups are there? */
function clusters(amounts: Decimal[], percent: number): number {
  const sorted = [...amounts].sort((a, b) => a.cmp(b));
  let count = 0;
  let start: Decimal | null = null;
  for (const value of sorted) {
    if (!start || value.gt(start.times(1 + percent / 100))) {
      count += 1;
      start = value;
    }
  }
  return count;
}

const AMOUNT_TOLERANCE = 2.5;

export function detectSubscriptions(
  charges: readonly Charge[],
  bills: readonly BillRef[],
  options: DetectOptions,
): Detected {
  const minOccurrences = options.minOccurrences ?? 3;
  const percent = options.tolerancePercent ?? 15;
  const { today } = options;

  // One day, one payee, one currency: a single charge (two taps of the same button are one).
  const groups = new Map<
    string,
    { payee: string; currency: string; days: Map<string, Decimal>; bills: Set<string> }
  >();
  for (const charge of charges) {
    const key = `${normName(charge.payee) || charge.payee.toLowerCase()}\u0000${charge.currency}`;
    const group = groups.get(key) ?? {
      payee: charge.payee,
      currency: charge.currency,
      days: new Map<string, Decimal>(),
      bills: new Set<string>(),
    };
    const day = charge.date.slice(0, 10);
    group.days.set(day, (group.days.get(day) ?? toDecimal(0)).plus(toDecimal(charge.amount).abs()));
    if (charge.billId) group.bills.add(charge.billId);
    groups.set(key, group);
  }

  const ignored = new Set((options.ignore ?? []).map((n) => normName(n)).filter(Boolean));
  const activeBills = bills.filter((b) => b.active);
  const trackedNames = [
    ...activeBills.map((b) => ({ name: b.name, id: b.id })),
    ...(options.recurrences ?? []).map((name) => ({ name, id: '' })),
  ];

  const series: Series[] = [];
  const changes: Change[] = [];
  const missed: Missed[] = [];

  for (const group of groups.values()) {
    if (ignored.has(normName(group.payee))) continue;
    let days = [...group.days.entries()].sort(([a], [b]) => a.localeCompare(b));
    if (days.length < 2) continue;
    const gapsOf = (list: typeof days) =>
      list.slice(1).map(([d], i) => dayNumber(fromIso(d)!) - dayNumber(fromIso(list[i]![0])!));
    let gaps = gapsOf(days);

    let cadence = cadenceOf(gaps, percent, minOccurrences);
    if (!cadence) {
      // A pause (a loan skipped for months) or a one-off payment to the same payee breaks the whole
      // history but not the newest run: judge the last few charges on their own.
      const needed = Math.max(2, minOccurrences - 1);
      for (let take = Math.min(gaps.length - 1, 8); take >= needed && !cadence; take -= 1) {
        cadence = cadenceOf(gaps.slice(-take), percent, minOccurrences);
        if (cadence) {
          days = days.slice(-(take + 1));
          gaps = gapsOf(days);
        }
      }
    }
    if (!cadence) continue;
    const ymds = days.map(([d]) => fromIso(d)!);
    const amounts = days.map(([, v]) => v);
    if (
      days.length < Math.max(MIN_BY_CADENCE[cadence], cadence === 'yearly' ? 2 : minOccurrences)
    ) {
      continue;
    }

    const recent = amounts.slice(-8);
    const short = cadence === 'weekly' || cadence === 'fortnightly';
    const allowed = short ? 2 : recent.length >= 6 ? 3 : 2;
    let pattern: Series['amount_pattern'] = 'steady';
    if (clusters(recent, AMOUNT_TOLERANCE) > allowed) {
      if (short || !drifts(recent)) continue;
      pattern = 'drifting';
    }

    const last = amounts[amounts.length - 1]!;
    // A change: the newest run of equal amounts differs from what came before it.
    let runStart = amounts.length - 1;
    while (
      runStart > 0 &&
      amounts[runStart - 1]!.minus(last)
        .abs()
        .lte(last.times(AMOUNT_TOLERANCE / 100))
    ) {
      runStart -= 1;
    }
    // What it costs now: the newest price, not an average across a price change.
    const typical = median(amounts.slice(runStart));
    const lastYmd = ymds[ymds.length - 1]!;
    const next = nextAfter(lastYmd, cadence);
    const sinceLast = dayNumber(today) - dayNumber(lastYmd);
    const nominal = NOMINAL[cadence];
    const grace = Math.max(3, Math.round(nominal * 0.1));
    const late = dayNumber(today) - dayNumber(next);
    const status: Series['status'] =
      sinceLast > nominal * 2.5 ? 'stopped' : late > grace ? 'overdue' : 'active';

    const key = normName(group.payee);
    const match = trackedNames.find((t) => {
      const n = normName(t.name);
      return n.length >= 3 && key.length >= 3 && (n === key || n.includes(key) || key.includes(n));
    });
    const tracked = group.bills.size > 0 || !!match;
    const billName = match && match.id ? match.name : null;

    const yearly = typical.times(PER_YEAR[cadence]);
    const row: Series = {
      payee: group.payee,
      currency: group.currency,
      cadence,
      occurrences: days.length,
      typical_amount: money(typical),
      last_amount: money(last),
      last_charged: toIso(lastYmd),
      next_expected: toIso(next),
      amount_pattern: pattern,
      status,
      tracked,
      bill: billName,
      monthly_cost: money(yearly.div(12)),
      yearly_cost: money(yearly),
    };
    series.push(row);

    if (runStart > 0 && pattern === 'steady') {
      const old = median(amounts.slice(Math.max(0, runStart - 3), runStart));
      if (
        old.gt(0) &&
        !last
          .minus(old)
          .abs()
          .lte(old.times(AMOUNT_TOLERANCE / 100))
      ) {
        changes.push({
          payee: group.payee,
          currency: group.currency,
          cadence,
          old_amount: money(old),
          new_amount: money(last),
          since: toIso(ymds[runStart]!),
          percent: Math.round(last.minus(old).div(old).times(1000).toNumber()) / 10,
        });
      }
    }

    // Missed: a skipped charge inside the series, and a late one at the end.
    ymds.slice(1).forEach((date, i) => {
      const gap = gaps[i]!;
      if (Math.abs(gap - 2 * nominal) <= toleranceDays(cadence, percent) * 1.5) {
        const expected = nextAfter(ymds[i]!, cadence);
        if (dayNumber(today) - dayNumber(expected) <= 400) {
          missed.push({
            payee: group.payee,
            currency: group.currency,
            cadence,
            amount: money(typical),
            expected_on: toIso(expected),
            kind: 'gap',
            days_late: null,
          });
        }
        void date;
      }
    });
    if (status === 'overdue') {
      missed.push({
        payee: group.payee,
        currency: group.currency,
        cadence,
        amount: money(typical),
        expected_on: toIso(next),
        kind: 'overdue',
        days_late: late,
      });
    }
  }

  const byName = (a: { payee: string }, b: { payee: string }) => a.payee.localeCompare(b.payee);
  series.sort(byName);
  return {
    series,
    changes: changes.sort(byName),
    missed: missed.sort((a, b) => a.expected_on.localeCompare(b.expected_on) || byName(a, b)),
    untracked: series.filter((s) => !s.tracked && s.status !== 'stopped'),
  };
}
