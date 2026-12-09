import type { PackPair } from '../types';

/**
 * Two events that Bangladeshi banks announce in two messages.
 *
 * Home-loan installment — the account is debited twice, back to back: once with "Interest on
 * Retail Loan", once with "Retail Principal". Together they are one installment, booked as one
 * transaction with an interest split and a principal split.
 *
 * Card bill paid in another currency — the bank announces the debit in taka ("as … Credit Card USD
 * Payment"); minutes later the card announces the credit in dollars. Only the second knows the
 * foreign amount, so the first waits for it.
 */
export const BD_PAIRS: readonly PackPair[] = [
  {
    id: 'bd-loan-installment',
    label: 'Loan installment (interest + principal)',
    mode: 'split',
    roles: ['interest', 'principal'],
    windowSeconds: 180,
    title: 'Loan installment — {date}',
    classify(_text, read) {
      if (read.kind !== 'bank_debit') return null;
      const what = read.description ?? '';
      const role = /interest\s+on\s+retail\s+loan/i.test(what)
        ? 'interest'
        : /retail\s+principal/i.test(what)
          ? 'principal'
          : null;
      return role ? { role, key: read.accountRef ?? '' } : null;
    },
  },
  {
    id: 'bd-card-payment-foreign',
    label: 'Card bill paid in another currency',
    mode: 'bridge',
    roles: ['debit', 'credit'],
    windowSeconds: 15 * 60,
    classify(_text, read) {
      if (read.kind === 'bank_debit') {
        const m = /credit\s+card\s+([A-Z]{3})\s+payment/i.exec(read.description ?? '');
        return m ? { role: 'debit', key: m[1]!.toUpperCase() } : null;
      }
      if (read.kind === 'card_payment' && read.currency && read.currency.toUpperCase() !== 'BDT')
        return { role: 'credit', key: read.currency.toUpperCase() };
      return null;
    },
  },
];
