/**
 * The transaction date, read from the message itself.
 *
 * Why this exists: a wallet's "OTP for PAYMENT of 327.00 … is 527975" once slipped past the OTP
 * filter, the model booked it and invented a date two years back — and the real payment SMS seconds
 * later was then dropped as its duplicate. So the date comes from the text (day first, the order most
 * of the world's banks use); an SMS without one is today's; the model's guess stands only when it
 * is within three days of today.
 *
 * Plain calendar arithmetic on {y, m, d}: no `new Date(string)`, which the lint rules forbid
 * because it resolves in the machine's timezone.
 */

export interface Ymd {
  y: number;
  m: number;
  d: number;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const NUMERIC = /(?<![\d.,])(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})(?!\d|[.,]\d)/g;
const DAY_MON =
  /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?[\s,-]+(\d{4}|\d{2})(?!\d)/g;
const MON_DAY = /\b([A-Za-z]{3,9})\.?,?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/g;
const CUE = /\b(?:on|at|dated|date|dt)\b[:\s]*$/i;

const pad = (n: number) => String(n).padStart(2, '0');

export const toIso = ({ y, m, d }: Ymd): string => `${y}-${pad(m)}-${pad(d)}`;

export function fromIso(value: string | null | undefined): Ymd | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  if (!match) return null;
  const ymd = { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
  return valid(ymd) ? ymd : null;
}

function valid({ y, m, d }: Ymd): boolean {
  if (m < 1 || m > 12 || d < 1 || y < 1900 || y > 2200) return false;
  return d <= daysInMonth(y, m);
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** Days since 1970-01-01 (civil-from-days algorithm), for differences between two calendar dates. */
export function dayNumber({ y, m, d }: Ymd): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export const daysBetween = (a: Ymd, b: Ymd): number => dayNumber(a) - dayNumber(b);

export function addDaysYmd(base: Ymd, days: number): Ymd {
  const z = dayNumber(base) + days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

const fullYear = (value: string): number => {
  const n = Number(value);
  return n < 100 ? n + 2000 : n;
};

/**
 * The date written in the message, or null. Plausible dates only: not after tomorrow, not more
 * than 400 days back. A date right after "on"/"at"/"dated" wins over others (a due date elsewhere).
 */
export function extractSmsDate(text: string, today: Ymd): Ymd | null {
  const found: { cue: number; at: number; date: Ymd }[] = [];

  const consider = (index: number, date: Ymd) => {
    if (!valid(date)) return;
    const age = daysBetween(today, date);
    if (age < -1 || age > 400) return;
    const cue = CUE.test(text.slice(Math.max(0, index - 12), index)) ? 0 : 1;
    found.push({ cue, at: index, date });
  };

  for (const m of text.matchAll(NUMERIC)) {
    consider(m.index ?? 0, { y: fullYear(m[3]!), m: Number(m[2]), d: Number(m[1]) });
  }
  for (const m of text.matchAll(DAY_MON)) {
    const month = MONTHS[m[2]!.slice(0, 3).toLowerCase()];
    if (month) consider(m.index ?? 0, { y: fullYear(m[3]!), m: month, d: Number(m[1]) });
  }
  for (const m of text.matchAll(MON_DAY)) {
    const month = MONTHS[m[1]!.slice(0, 3).toLowerCase()];
    if (month) consider(m.index ?? 0, { y: Number(m[3]), m: month, d: Number(m[2]) });
  }

  if (found.length === 0) return null;
  found.sort((a, b) => a.cue - b.cue || a.at - b.at);
  return found[0]!.date;
}

export interface SettledDate {
  date: string;
  why: 'sms' | 'extracted' | 'today';
}

/** The date to book: the message's own, else the extractor's if it is close to today, else today. */
export function settleDate(
  text: string,
  extractedDate: string | null | undefined,
  today: Ymd,
): SettledDate {
  const own = extractSmsDate(text, today);
  if (own) return { date: toIso(own), why: 'sms' };
  const guess = fromIso(extractedDate);
  if (guess && Math.abs(daysBetween(guess, today)) <= 3)
    return { date: toIso(guess), why: 'extracted' };
  return { date: toIso(today), why: 'today' };
}
