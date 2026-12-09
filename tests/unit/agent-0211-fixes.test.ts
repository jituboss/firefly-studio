import { describe, expect, it } from 'vitest';
import { billPaid, type AlertBill } from '@/lib/agent/alerts';
import { detectSubscriptions, type Charge } from '@/lib/agent/subscriptions';
import { clipToSpan } from '@/lib/agent/ranges';
import type { SplitRow } from '@/lib/agent/ledger-math';

const row = (over: Partial<SplitRow>): SplitRow =>
  ({
    date: '2026-11-19',
    amount: '12542.00',
    currency_code: 'BDT',
    destination_name: 'Desco',
    description: 'Desco',
    ...over,
  }) as SplitRow;

describe('a bill paid early', () => {
  const bill: AlertBill = {
    name: 'Desco Electricity',
    nextExpected: '2026-11-29',
    amount: '13750',
    currency: 'BDT',
  };
  const due = { y: 2026, m: 11, d: 29 };
  const today = { y: 2026, m: 12, d: 9 };
  it('counts a payment ten days before the due date, inside the band', () => {
    expect(billPaid(bill, due, today, [row({})])).toBe(true);
  });
  it('does not count one from the previous cycle', () => {
    expect(billPaid(bill, due, today, [row({ date: '2026-10-19' })])).toBe(false);
  });
});

const charge = (date: string, amount: string, payee: string): Charge => ({
  date,
  amount,
  currency: 'BDT',
  payee,
});
const today = { y: 2026, m: 12, d: 9 };

describe('a series with a pause before its newest run', () => {
  it('finds the monthly charge that resumed after months of silence', () => {
    const charges = [
      '2025-10-02',
      '2025-11-01',
      '2025-12-05',
      '2026-01-02',
      '2026-02-01',
      '2026-03-08',
      '2026-08-01',
      '2026-09-01',
      '2026-10-01',
    ].map((d) => charge(d, '840', 'Amber IT'));
    const found = detectSubscriptions(charges, [], { today });
    const amber = found.series.find((s) => s.payee === 'Amber IT');
    expect(amber?.cadence).toBe('monthly');
    expect(amber?.status).toBe('overdue');
    expect(found.missed.some((m) => m.payee === 'Amber IT' && m.kind === 'overdue')).toBe(true);
  });
  it('finds a loan paid in different amounts after a lump sum to the same account', () => {
    const charges = [
      charge('2026-08-23', '500000', 'BRAC Bank Loan'),
      charge('2026-09-03', '27000', 'BRAC Bank Loan'),
      charge('2026-10-02', '27000', 'BRAC Bank Loan'),
      charge('2026-10-29', '34000', 'BRAC Bank Loan'),
    ];
    expect(detectSubscriptions(charges, [], { today }).series.map((s) => s.payee)).toContain(
      'BRAC Bank Loan',
    );
  });
  it('still ignores a payee that was only ever paid at random', () => {
    const charges = ['2026-01-03', '2026-02-20', '2026-03-02', '2026-06-15', '2026-09-30'].map(
      (d) => charge(d, '500', 'Random Shop'),
    );
    expect(detectSubscriptions(charges, [], { today }).series).toHaveLength(0);
  });
});

describe('same_span', () => {
  it('clips last month to the first days of this one', () => {
    const out = clipToSpan(
      { start: '2026-11-01', end: '2026-11-30', label: 'November 2026' },
      { start: '2026-12-01', end: '2026-12-09' },
    );
    expect(out.start).toBe('2026-11-01');
    expect(out.end).toBe('2026-11-09');
  });
  it('leaves a shorter period alone', () => {
    const other = { start: '2026-02-01', end: '2026-02-05', label: 'x' };
    expect(clipToSpan(other, { start: '2026-12-01', end: '2026-12-31' })).toBe(other);
  });
});
