import { toDecimal, type Decimal } from './money';
import type { TransactionSplit } from '@/server/firefly/types';

/**
 * Which way this split points, and by how much.
 *
 * With no account in view the transaction type is the right answer: a
 * withdrawal is money leaving the ledger and a deposit is money arriving.
 *
 * Filtered to ONE account it is not, and a credit card is where that comes
 * apart. Firefly records paying the card off from a current account as a
 * `withdrawal` — it allows ASSET → DEBT for withdrawals and no transfer between
 * them at all — so the card's own list holds two withdrawals moving money in
 * opposite directions. Typed as spending, a 168,000 payment INTO the card
 * rendered as "−168,000" in red, directly under totals that now correctly call
 * it money in. Which side of the split the account sits on is the only thing
 * that answers it.
 *
 * This is what a ROW shows. A day header's net is `dayNetEffect`, which differs
 * for exactly one case.
 */
export function signedAmount(split: TransactionSplit, accountId?: string): Decimal {
  const magnitude = toDecimal(split.amount).abs();
  if (accountId) {
    if (split.source_id === accountId) return magnitude.negated();
    if (split.destination_id === accountId) return magnitude;
    return toDecimal(0);
  }
  return split.type === 'withdrawal' ? magnitude.negated() : magnitude;
}

/**
 * What one split contributes to a day header's net.
 *
 * **Across the whole ledger a transfer contributes nothing.** It moves money
 * between two accounts you own, so it cannot change what you have. The row for
 * a transfer still shows its amount (neutral, unsigned), but `signedAmount`
 * calls every non-withdrawal positive, and a day header that summed it that way
 * read "+147,599" for a day that spent 140,401 and received 100,000, because
 * two transfers (138,000 and 50,000) were counted as money in.
 *
 * With an account in view a transfer is real movement: out of the source and
 * into the destination, which is what `signedAmount` already answers, so that
 * view is unchanged.
 */
export function dayNetEffect(split: TransactionSplit, accountId?: string): Decimal {
  if (!accountId && split.type === 'transfer') return toDecimal(0);
  return signedAmount(split, accountId);
}
