import { abs, add, toDecimal } from '@/lib/money';
import { convert, type RateTable } from '@/lib/fx';
import type { InsightEntry } from '@/server/firefly/types';

/**
 * Lifetime totals for payees (expense accounts) and income sources (revenue accounts).
 *
 * Firefly's `current_balance` on these is only the part in the account's own currency, so a shop
 * you paid in dollars shows 0 when the account is in taka. The insight endpoints report every
 * currency separately; this adds them up in the primary currency, and when a rate is missing it
 * says so instead of dropping the money — a payee never shows zero while money went to it.
 */

export interface PayeeTotal {
  /** In `currency`. */
  amount: string;
  currency: string;
  /** Foreign currencies that were converted into `amount`. */
  converted: string[];
  /** Amounts with no rate, still in their own currency. Never folded into `amount`. */
  unconverted: { currency: string; amount: string }[];
}

export function totalsByPayee(
  entries: readonly InsightEntry[],
  primary: string,
  rates: RateTable | null,
): Map<string, PayeeTotal> {
  const target = primary.toUpperCase();
  const byId = new Map<
    string,
    {
      sum: ReturnType<typeof toDecimal>;
      converted: Set<string>;
      other: Map<string, ReturnType<typeof toDecimal>>;
    }
  >();

  for (const entry of entries) {
    if (!entry.id) continue;
    const code = (entry.currency_code ?? target).toUpperCase();
    const value = abs(entry.difference).toString();
    const slot = byId.get(entry.id) ?? {
      sum: toDecimal(0),
      converted: new Set<string>(),
      other: new Map(),
    };
    byId.set(entry.id, slot);
    if (code === target) {
      slot.sum = add(slot.sum, value);
      continue;
    }
    const inPrimary = rates ? convert(value, code, target, rates) : null;
    if (inPrimary === null) {
      slot.other.set(code, add(slot.other.get(code) ?? 0, value));
    } else {
      slot.sum = add(slot.sum, inPrimary);
      slot.converted.add(code);
    }
  }

  const out = new Map<string, PayeeTotal>();
  for (const [id, slot] of byId) {
    const unconverted = [...slot.other.entries()]
      .map(([currency, amount]) => ({ currency, amount: amount.toString() }))
      .sort((a, b) => toDecimal(b.amount).comparedTo(toDecimal(a.amount)));
    out.set(id, {
      amount: slot.sum.toString(),
      currency: target,
      converted: [...slot.converted].sort(),
      unconverted,
    });
  }
  return out;
}

export interface ShownTotal {
  value: string;
  currency: string;
  /** "incl. USD converted", "+ USD 40.00 not converted" — what a reader needs to trust the number. */
  note?: string;
}

/**
 * The one figure to put on screen for a payee. With nothing in the primary currency and only
 * unconvertible money, that is the money itself in its own currency — never a zero.
 */
export function shownTotal(total: PayeeTotal): ShownTotal {
  const [other] = total.unconverted;
  if (other && toDecimal(total.amount).isZero()) {
    return {
      value: other.amount,
      currency: other.currency,
      note: total.unconverted.length > 1 ? 'more currencies, no rate' : 'no exchange rate',
    };
  }
  const bits = [
    total.converted.length > 0 ? `incl. ${total.converted.join(', ')} converted` : null,
    other ? `+ ${other.currency} ${other.amount} not converted` : null,
  ].filter(Boolean);
  return {
    value: total.amount,
    currency: total.currency,
    ...(bits.length > 0 ? { note: bits.join(' · ') } : {}),
  };
}
