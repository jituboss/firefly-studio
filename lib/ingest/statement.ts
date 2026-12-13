import { Decimal } from '@/lib/money';

/**
 * A credit-card statement notice: what is due, on which card, for which month. It is not a
 * transaction, but when more is due than Firefly has on the card, the gap is what the bank added
 * (interest and charges). Pure.
 */

export interface Statement {
  /** Total due, plain decimal string with two places. */
  total: string;
  currency: string;
  /** As the message writes it ("Dec-2026", "JUN 2026"), or null. */
  month: string | null;
  /** The card number as written ("**5524", "423800******1167"), or null. */
  ref: string | null;
}

const MONEY = String.raw`(\d[\d,]*(?:\.\d{1,2})?)`;
const CUR = '(BDT|USD|Tk)';

const TOTAL: RegExp[] = [
  // "Total due: BDT 2,08,083.25", "Total Due is BDT 193391.27", "Total Due\nTk 493615.02"
  new RegExp(String.raw`Total\s+Due(?:\s+is)?\s*:?\s*${CUR}\.?\s*${MONEY}(\s*Cr\b)?`, 'i'),
  // No label, the amount stands before the minimum: "BDT 507734.21 Min due"
  new RegExp(String.raw`${CUR}\.?\s*${MONEY}(\s*Cr\b)?[\s,.;]*Min(?:imum)?\.?\s*Due`, 'i'),
];

const MONTH = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
const MONTHS = new RegExp(String.raw`\b((?:${MONTH})[a-z]*[\s'’-]?(?:20)?\d{2})\b`, 'i');

const CARD_REF = [
  /\b\d{3,6}[*xX]+\d{3,4}\b/,
  /\*+\s?\d{3,4}\b/,
  /\bcard\s*#\s*\d{3,4}\b/i,
  /\bcard\s+(?:ending\s+(?:in\s+|with\s+)?)\d{3,4}\b/i,
];

export function readStatement(text: string): Statement | null {
  let found: RegExpExecArray | null = null;
  for (const rx of TOTAL) if ((found = rx.exec(text))) break;
  // "Cr" means the card is in credit: nothing is due.
  if (!found || found[3]) return null;
  const total = new Decimal(found[2]!.replace(/,/g, ''));
  let ref: string | null = null;
  for (const rx of CARD_REF) {
    ref = rx.exec(text)?.[0] ?? null;
    if (ref) break;
  }
  return {
    total: total.toFixed(2),
    currency: found[1]!.toUpperCase() === 'TK' ? 'BDT' : found[1]!.toUpperCase(),
    month: MONTHS.exec(text)?.[1] ?? null,
    ref,
  };
}

/**
 * What to book: the amount due beyond what Firefly has, or null. `balance` is the card account's
 * balance as Firefly reports it, negative when money is owed (positive: the card is in credit).
 */
export function interestOf(total: string, balance: string): string | null {
  const gap = new Decimal(total).minus(new Decimal(balance).negated());
  return gap.gte('0.01') ? gap.toFixed(2) : null;
}
