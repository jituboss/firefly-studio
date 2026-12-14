/** E6-09 — moving part of one envelope into another. */
import { add, subtract, toDecimal } from '@/lib/money';

export interface Envelope {
  amount: string;
  currency: string;
  start: string;
  end: string;
}

/** The two new limits, or why the move cannot be made. */
export function moveBetween(
  from: Envelope,
  to: Envelope,
  amount: string,
): { from: string; to: string } | { error: string } {
  if (!/^\d{1,12}(\.\d{1,8})?$/.test(amount) || !toDecimal(amount).greaterThan(0)) {
    return { error: 'Enter an amount above zero.' };
  }
  if (from.currency !== to.currency) return { error: 'Those budgets use different currencies.' };
  if (
    from.start.slice(0, 10) !== to.start.slice(0, 10) ||
    from.end.slice(0, 10) !== to.end.slice(0, 10)
  ) {
    return { error: 'Those budgets cover different periods.' };
  }
  // Firefly refuses a limit of zero, so something must stay behind.
  if (!toDecimal(from.amount).greaterThan(amount)) {
    return { error: 'Leave something in the budget you are taking from.' };
  }
  return { from: subtract(from.amount, amount).toString(), to: add(to.amount, amount).toString() };
}
