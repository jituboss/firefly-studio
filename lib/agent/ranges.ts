import { addDaysYmd, fromIso, toIso, type Ymd } from '@/lib/ingest/dates';
import { describeRange, resolveRangeFromParams } from '@/lib/date-range';

/**
 * The periods an agent can ask for. The calendar presets the report pages already have are
 * resolved by the pages' own code (so an agent and the page agree); the rest are resolved here from
 * the owner's "today", with no clock and no timezone of their own.
 */

/** The presets the report pages know. */
export const PAGE_RANGES = [
  'this-month',
  'last-month',
  'this-quarter',
  'year-to-date',
  'last-12-months',
  'this-year',
  'last-year',
] as const;

/** Added for agents. */
export const AGENT_RANGES = [
  'today',
  'this-week',
  'last-week',
  'last-7-days',
  'last-30-days',
  'last-90-days',
] as const;

export const RANGES = [...PAGE_RANGES, ...AGENT_RANGES] as const;

/** `month:2026-03` and `year:2026`, besides the names above. */
export const RANGE_PATTERN = /^(month:\d{4}-(0[1-9]|1[0-2])|year:\d{4})$/;

export interface AgentRange {
  start: string;
  end: string;
  label: string;
}

const daysIn = (y: number, m: number): number =>
  m === 2
    ? (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
      ? 29
      : 28
    : [4, 6, 9, 11].includes(m)
      ? 30
      : 31;

/** Monday = 0 … Sunday = 6. */
function weekday({ y, m, d }: Ymd): number {
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export const isRangeName = (value: string): boolean =>
  (RANGES as readonly string[]).includes(value) || RANGE_PATTERN.test(value);

/**
 * `null` when the name is not a range this API knows. `start`/`end` (both given) win over a name.
 * `today` is the owner's calendar day.
 */
export function resolveAgentRange(
  input: { range?: string | undefined; start?: string | undefined; end?: string | undefined },
  today: Ymd,
  timezone: string,
  fallback: (typeof RANGES)[number] = 'this-month',
): AgentRange | null {
  if (input.start && input.end) {
    const [from, to] =
      input.start <= input.end ? [input.start, input.end] : [input.end, input.start];
    return { start: from, end: to, label: describeRange(from, to) };
  }
  const name = input.range ?? fallback;
  const iso = (ymd: Ymd) => toIso(ymd);
  const span = (from: Ymd, to: Ymd, label: string): AgentRange => ({
    start: iso(from),
    end: iso(to),
    label,
  });

  switch (name) {
    case 'today':
      return span(today, today, 'Today');
    case 'this-week': {
      const monday = addDaysYmd(today, -weekday(today));
      return span(monday, addDaysYmd(monday, 6), 'This week');
    }
    case 'last-week': {
      const monday = addDaysYmd(today, -weekday(today) - 7);
      return span(monday, addDaysYmd(monday, 6), 'Last week');
    }
    case 'last-7-days':
      return span(addDaysYmd(today, -6), today, 'Last 7 days');
    case 'last-30-days':
      return span(addDaysYmd(today, -29), today, 'Last 30 days');
    case 'last-90-days':
      return span(addDaysYmd(today, -89), today, 'Last 90 days');
  }

  const month = /^month:(\d{4})-(\d{2})$/.exec(name);
  if (month) {
    const y = Number(month[1]);
    const m = Number(month[2]);
    if (m < 1 || m > 12) return null;
    const from = { y, m, d: 1 };
    const to = { y, m, d: daysIn(y, m) };
    return { start: iso(from), end: iso(to), label: describeRange(iso(from), iso(to)) };
  }
  const year = /^year:(\d{4})$/.exec(name);
  if (year) {
    const y = Number(year[1]);
    return { start: `${y}-01-01`, end: `${y}-12-31`, label: String(y) };
  }
  if ((PAGE_RANGES as readonly string[]).includes(name)) {
    const r = resolveRangeFromParams({ range: name }, timezone);
    return { start: r.start, end: r.end, label: r.label };
  }
  return null;
}

/** The same span, ending the day before `range` starts. */
export function previousSpan(range: AgentRange): AgentRange {
  const from = fromIso(range.start)!;
  const to = fromIso(range.end)!;
  const length =
    Math.round(
      (Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / 86_400_000,
    ) + 1;
  // A whole calendar month (or year) is compared with the whole month (or year) before it, not
  // with the 28–31 days that happen to precede it.
  if (from.d === 1 && to.d === daysIn(to.y, to.m) && from.y === to.y && from.m === to.m) {
    const y = from.m === 1 ? from.y - 1 : from.y;
    const m = from.m === 1 ? 12 : from.m - 1;
    const a = toIso({ y, m, d: 1 });
    const b = toIso({ y, m, d: daysIn(y, m) });
    return { start: a, end: b, label: describeRange(a, b) };
  }
  if (from.m === 1 && from.d === 1 && to.m === 12 && to.d === 31 && from.y === to.y) {
    return { start: `${from.y - 1}-01-01`, end: `${from.y - 1}-12-31`, label: String(from.y - 1) };
  }
  const end = addDaysYmd(from, -1);
  const start = addDaysYmd(end, -(length - 1));
  return { start: toIso(start), end: toIso(end), label: describeRange(toIso(start), toIso(end)) };
}

/** The first `scope`-many days of `other`: a month in progress against the same stretch of the last one. */
export function clipToSpan(other: AgentRange, scope: { start: string; end: string }): AgentRange {
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  const length = days(scope.start, scope.end);
  if (days(other.start, other.end) <= length) return other;
  const end = toIso(addDaysYmd(fromIso(other.start)!, length));
  return { start: other.start, end, label: describeRange(other.start, end) };
}

/** The first day of the month `back` months before `today`'s month. */
export function monthStartBack(today: Ymd, back: number): Ymd {
  const index = today.y * 12 + (today.m - 1) - back;
  return { y: Math.floor(index / 12), m: (index % 12) + 1, d: 1 };
}

export const lastDayOfMonth = (y: number, m: number): number => daysIn(y, m);
