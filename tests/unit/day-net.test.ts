import { describe, expect, it } from 'vitest';
import { dayNetEffect, signedAmount } from '@/lib/day-net';
import { add, toDecimal } from '@/lib/money';
import type { TransactionSplit } from '@/server/firefly/types';

const EBL = '1';
const CITY = '2';
const MUTUAL = '3';
const SHOP = '90';

function split(overrides: Partial<TransactionSplit> = {}): TransactionSplit {
  return {
    transaction_journal_id: '1',
    type: 'withdrawal',
    date: '2026-12-02T00:00:00+06:00',
    amount: '100',
    currency_code: 'BDT',
    currency_symbol: '৳',
    currency_decimal_places: 2,
    foreign_amount: null,
    foreign_currency_code: null,
    description: 'Something',
    source_id: EBL,
    source_name: 'EBL Visa',
    source_type: 'Asset account',
    destination_id: SHOP,
    destination_name: 'A shop',
    destination_type: 'Expense account',
    category_id: null,
    category_name: null,
    budget_id: null,
    budget_name: null,
    bill_id: null,
    bill_name: null,
    tags: null,
    notes: null,
    reconciled: false,
    internal_reference: null,
    external_url: null,
    ...overrides,
  };
}

const transfer = (amount: string, from: string, to: string) =>
  split({ type: 'transfer', amount, source_id: from, destination_id: to });

const net = (splits: TransactionSplit[], accountId?: string) =>
  add(toDecimal(0), ...splits.map((s) => dayNetEffect(s, accountId))).toString();

// The day that was reported: two transfers between the user's own banks, one
// deposit and three withdrawals. The header read +147,599.
const TODAY = [
  split({ amount: '1304' }),
  split({ amount: '137700' }),
  transfer('138000', MUTUAL, CITY),
  transfer('50000', EBL, MUTUAL),
  split({ type: 'deposit', amount: '100000', source_id: '99', destination_id: EBL }),
  split({ amount: '1397' }),
];

describe('dayNetEffect — whole ledger', () => {
  it('leaves transfers out, so the reported day nets to -40,401 not +147,599', () => {
    // 100,000 in, 140,401 out. The two transfers are 188,000 that never left.
    expect(net(TODAY)).toBe('-40401');
  });

  it('is zero for a day that holds only transfers', () => {
    expect(net([transfer('138000', MUTUAL, CITY), transfer('50000', EBL, MUTUAL)])).toBe('0');
  });

  it('still counts a withdrawal as out and a deposit as in', () => {
    expect(dayNetEffect(split({ amount: '250' })).toString()).toBe('-250');
    expect(
      dayNetEffect(split({ type: 'deposit', amount: '250', destination_id: EBL })).toString(),
    ).toBe('250');
  });

  it('does not change what a row shows for a transfer', () => {
    // The row is unsigned and neutral; only the header's sum skips it.
    expect(signedAmount(transfer('50000', EBL, MUTUAL)).toString()).toBe('50000');
  });
});

describe('dayNetEffect — one account in view', () => {
  it('still counts a transfer out of the account as money out', () => {
    expect(dayNetEffect(transfer('50000', EBL, MUTUAL), EBL).toString()).toBe('-50000');
  });

  it('still counts a transfer into the account as money in', () => {
    expect(dayNetEffect(transfer('50000', EBL, MUTUAL), MUTUAL).toString()).toBe('50000');
  });

  it('gives the account its own net over the reported day', () => {
    // EBL: -1,304 -137,700 -1,397 (withdrawals) -50,000 (transfer out) +100,000
    // (deposit) = -90,401. The 138,000 transfer between two other banks is not its.
    expect(net(TODAY, EBL)).toBe('-90401');
  });

  it('matches signedAmount exactly when an account is set', () => {
    for (const entry of TODAY) {
      expect(dayNetEffect(entry, CITY).toString()).toBe(signedAmount(entry, CITY).toString());
    }
  });

  it('reads a card payment, a withdrawal, as money into the card', () => {
    const payment = split({ amount: '168000', source_id: EBL, destination_id: CITY });
    expect(dayNetEffect(payment, CITY).toString()).toBe('168000');
  });
});
