/**
 * Pairing what a recurring transaction generated with the payment that really
 * happened. Pure, and strict on purpose: a wrong pair removes a real entry, so
 * anything short of certain is only reported.
 */
import { toDecimal } from '@/lib/money';
import { daysBetween } from '@/lib/notifications/rules';

export interface LedgerRow {
  groupId: string;
  journalId: string;
  type: string;
  date: string;
  amount: string;
  currency: string;
  description: string;
  sourceId: string;
  sourceName: string;
  destinationId: string;
  destinationName: string;
  recurrenceId: string | null;
  notes: string;
  /** Has something a removal would lose: attachments, a reconciliation, splits. */
  keep: boolean;
}

export interface Pair {
  scheduled: LedgerRow;
  actual: LedgerRow;
}

export const WINDOW_DAYS = 4;
/** Left in the notes of a scheduled entry once a payment has been folded into it. */
export const MARK = /\[matched:(\d+)\]/;

const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** "Metlife" and "METLIFE ALICO" are the same payee; "Foodi" and "Uber" are not. */
function samePayee(aId: string, aName: string, bId: string, bName: string): boolean {
  if (aId === bId) return true;
  const [short, long] = [plain(aName), plain(bName)].sort((x, y) => x.length - y.length);
  return short!.length >= 3 && ` ${long} `.includes(` ${short} `);
}

/** The person's own account must be the very same; the other side may be spelled differently. */
function sameParties(a: LedgerRow, b: LedgerRow): boolean {
  if (a.type === 'withdrawal') {
    return (
      a.sourceId === b.sourceId &&
      samePayee(a.destinationId, a.destinationName, b.destinationId, b.destinationName)
    );
  }
  if (a.type === 'deposit') {
    return (
      a.destinationId === b.destinationId &&
      samePayee(a.sourceId, a.sourceName, b.sourceId, b.sourceName)
    );
  }
  return a.type === 'transfer' && a.sourceId === b.sourceId && a.destinationId === b.destinationId;
}

const apart = (a: LedgerRow, b: LedgerRow) =>
  Math.abs(daysBetween(a.date.slice(0, 10), b.date.slice(0, 10)));

/**
 * `matched` pairs are safe to merge; `doubtful` ones share the account and payee
 * but differ in amount (by up to a fifth), or hold something a merge would lose.
 */
export function matchScheduled(rows: LedgerRow[]): { matched: Pair[]; doubtful: Pair[] } {
  const scheduled = rows.filter((row) => row.recurrenceId !== null && !MARK.test(row.notes));
  const actual = rows.filter((row) => row.recurrenceId === null);
  const near: Array<Pair & { exact: boolean; days: number }> = [];

  for (const planned of scheduled) {
    for (const real of actual) {
      if (planned.type !== real.type || planned.currency !== real.currency) continue;
      if (apart(planned, real) > WINDOW_DAYS || !sameParties(planned, real)) continue;
      const wanted = toDecimal(planned.amount).abs();
      const paid = toDecimal(real.amount).abs();
      const exact = paid.equals(wanted);
      if (!exact && paid.minus(wanted).abs().greaterThan(wanted.times('0.2'))) continue;
      near.push({ scheduled: planned, actual: real, exact, days: apart(planned, real) });
    }
  }

  // Exact amounts first, then the closest date; each entry is used once.
  near.sort((a, b) => Number(b.exact) - Number(a.exact) || a.days - b.days);
  const used = new Set<string>();
  const matched: Pair[] = [];
  const doubtful: Pair[] = [];
  for (const { scheduled: planned, actual: real, exact } of near) {
    if (used.has(planned.journalId) || used.has(real.journalId)) continue;
    used.add(planned.journalId);
    used.add(real.journalId);
    (exact && !real.keep ? matched : doubtful).push({ scheduled: planned, actual: real });
  }
  return { matched, doubtful };
}
