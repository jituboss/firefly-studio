import { Decimal, toDecimal } from '@/lib/money';

/**
 * Plug-mode balance correction: book the gap between what the ledger says and what a statement
 * says against one of two fixed accounts, instead of Firefly's reconciliation holding account.
 *
 *   the balance has to go UP   → a deposit from the revenue "plug" account into the account
 *   the balance has to go DOWN → a withdrawal from the account to the expense "plug" account
 *
 * Firefly signs balances: an asset holds a positive number, a card or loan you owe on a negative
 * one. For a liability the number the agent states is what is OWED, so the target balance is minus
 * that — and the same two rules then give the right direction (more owed is the balance going down,
 * so a withdrawal; less owed is a deposit). Pure: no accounts are looked up or created here.
 */

export type AccountKind = 'asset' | 'liability';

export interface PlugPlan {
  direction: 'up' | 'down';
  type: 'deposit' | 'withdrawal';
  /** Positive, as Firefly wants it. */
  amount: string;
  /** Firefly's signed balance today, and what it will be after. */
  book: string;
  target: string;
  /** What is owed before and after (liability only), positive. */
  owedBefore?: string;
  owedAfter?: string;
}

export type PlugResult = { ok: true; plan: PlugPlan | null } | { ok: false; message: string };

const places = (value: Decimal, decimals: number) => value.toFixed(decimals);

export function plugPlan(input: {
  kind: AccountKind;
  /** Firefly's signed balance for the day. */
  book: string;
  /** Asset: what it holds. Liability: what is owed (zero or more). */
  stated: string;
  decimals?: number;
}): PlugResult {
  const decimals = input.decimals ?? 2;
  const book = toDecimal(input.book);
  const stated = toDecimal(input.stated);
  if (input.kind === 'liability' && stated.isNegative()) {
    return {
      ok: false,
      message:
        'For a card or loan, `balance` is what is owed, as a positive number (0 if nothing is owed).',
    };
  }
  const target = input.kind === 'liability' ? stated.negated() : stated;
  const delta = target.minus(book);
  if (delta.toDecimalPlaces(decimals).isZero()) return { ok: true, plan: null };
  const up = delta.gt(0);
  return {
    ok: true,
    plan: {
      direction: up ? 'up' : 'down',
      type: up ? 'deposit' : 'withdrawal',
      amount: places(delta.abs(), decimals),
      book: places(book, decimals),
      target: places(target, decimals),
      ...(input.kind === 'liability'
        ? {
            owedBefore: places(Decimal.max(0, book.negated()), decimals),
            owedAfter: places(stated, decimals),
          }
        : {}),
    },
  };
}
