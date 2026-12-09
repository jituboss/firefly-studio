import { Decimal } from '@/lib/money';

/**
 * Is this entry already in the ledger? Conservative on purpose: a false "duplicate" silently loses a
 * real payment, a missed one only shows up twice. A ledger row matches when it is the same day, the
 * same amount, and either the same description (ignoring case, spacing and punctuation) or the same
 * pair of accounts. Each ledger row can be matched once (`claimed`), so two identical payments sent
 * together are two entries when the ledger holds one of them, not zero.
 */

export interface LedgerRow {
  id: string;
  amount: string;
  description: string;
  source_name: string | null;
  destination_name: string | null;
}

export interface DuplicateHit {
  row: LedgerRow;
  /** What matched, in words an agent can relay. */
  why: string;
}

const flat = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const same = (a: string | null, b: string | null): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

export function matchDuplicate(
  rows: readonly LedgerRow[],
  entry: {
    amount: string;
    description: string;
    source: string | null;
    destination: string | null;
  },
  claimed: ReadonlySet<string> = new Set(),
): DuplicateHit | null {
  const amount = new Decimal(entry.amount).abs();
  for (const row of rows) {
    if (claimed.has(row.id) || !new Decimal(row.amount).abs().eq(amount)) continue;
    if (flat(entry.description) && flat(row.description) === flat(entry.description)) {
      return { row, why: `same day, same amount and the same description (“${row.description}”)` };
    }
    if (
      (entry.source || entry.destination) &&
      same(row.source_name, entry.source) &&
      same(row.destination_name, entry.destination)
    ) {
      return {
        row,
        why: `same day, same amount and the same accounts (${row.source_name ?? '?'} → ${row.destination_name ?? '?'})`,
      };
    }
  }
  return null;
}
