import { describe, expect, it } from 'vitest';
import { CATALOG, describeNotification, pushText, targetOf } from '@/lib/notifications/catalog';
import {
  billState,
  budgetAlert,
  nextMonthlyDate,
  piggyBand,
  piggyBehind,
  suspectedDuplicates,
  unusualSpend,
  type Movement,
} from '@/lib/notifications/rules';
import { isQuiet, parseSettings, releaseAt } from '@/lib/notifications/settings';

describe('catalogue', () => {
  it.each(Object.keys(CATALOG))('%s renders and targets an app path with no data', (kind) => {
    const { title } = describeNotification(kind, {});
    expect(title).not.toMatch(/undefined|NaN|null/);
    expect(targetOf(kind, {})).toMatch(/^\/[a-z]/);
  });

  it('never lets a payload steer the link off the app', () => {
    const hostile = { groupId: '//evil.test', budgetId: '../..', url: 'https://evil.test' };
    expect(targetOf('transaction.created', hostile)).toBe('/transactions/%2F%2Fevil.test');
    expect(targetOf('budget.exceeded', hostile)).toBe('/budgets/..%2F..');
    expect(targetOf('no.such.kind', hostile)).toBe('/notifications');
  });

  it('keeps amounts off the lock screen unless asked', () => {
    const data = { name: 'Food', spent: '90', limit: '80', currency: 'EUR' };
    expect(pushText('budget.exceeded', data, false).body).toBe('');
    expect(pushText('budget.exceeded', data, true).body).toBe('90 EUR of 80 EUR');
  });
});

describe('budget alerts', () => {
  const base = { limit: '100', start: '2026-12-01', end: '2026-12-31', thresholdPct: 80 };

  it('reports the most serious state only', () => {
    expect(budgetAlert({ ...base, spent: '-101', today: '2026-12-10' })?.kind).toBe(
      'budget.exceeded',
    );
    expect(budgetAlert({ ...base, spent: '-85', today: '2026-12-10' })?.kind).toBe(
      'budget.threshold',
    );
    expect(budgetAlert({ ...base, spent: '-60', today: '2026-12-10' })?.kind).toBe('budget.pace');
    expect(budgetAlert({ ...base, spent: '-30', today: '2026-12-10' })).toBeNull();
  });

  it('does not call the first day a runaway pace', () => {
    expect(budgetAlert({ ...base, spent: '-40', today: '2026-12-01' })).toBeNull();
  });
});

describe('bills', () => {
  const base = { nextExpected: '2026-12-20T00:00:00+00:00', paidDates: [], daysBefore: 3 };

  it('moves from upcoming to due to overdue', () => {
    expect(billState({ ...base, today: '2026-12-16' })).toBeNull();
    expect(billState({ ...base, today: '2026-12-17' })).toMatchObject({ kind: 'bill.upcoming' });
    expect(billState({ ...base, today: '2026-12-20' })).toMatchObject({ kind: 'bill.due_today' });
    expect(billState({ ...base, today: '2026-12-22' })).toMatchObject({
      kind: 'bill.overdue',
      days: 2,
    });
  });

  it('is quiet once paid for the period', () => {
    expect(billState({ ...base, paidDates: ['2026-12-18'], today: '2026-12-22' })).toBeNull();
  });
});

describe('savings and cards', () => {
  it('bands piggy banks', () => {
    expect(piggyBand('49', '100')).toBe(25);
    expect(piggyBand('120', '100')).toBe(100);
    expect(piggyBand('10', null)).toBe(0);
  });

  it('spots a piggy bank that will miss its date', () => {
    const input = {
      current: '10',
      target: '100',
      start: '2026-01-01',
      targetDate: '2026-12-31',
      today: '2026-12-14',
    };
    expect(piggyBehind(input)).toBe(true);
    expect(piggyBehind({ ...input, current: '95' })).toBe(false);
  });

  it('clamps a payment day to the month', () => {
    expect(nextMonthlyDate('2026-01-31', '2027-02-01')).toBe('2027-02-28');
    expect(nextMonthlyDate('2026-01-05', '2026-12-14')).toBe('2027-01-05');
  });
});

const row = (over: Partial<Movement>): Movement => ({
  groupId: '1',
  journalId: '1',
  type: 'withdrawal',
  date: '2026-12-10',
  amount: '10',
  currency: 'EUR',
  description: 'x',
  source: 'Bank',
  destination: 'Shop',
  ...over,
});

describe('transaction heuristics', () => {
  it('pairs near-identical rows from different groups', () => {
    expect(
      suspectedDuplicates([
        row({}),
        row({ groupId: '2', journalId: '2', date: '2026-12-11', amount: '10.00' }),
      ]),
    ).toHaveLength(1);
    expect(suspectedDuplicates([row({}), row({ groupId: '2', date: '2026-12-20' })])).toEqual([]);
  });

  it('needs history before calling a payment unusual', () => {
    const history = [1, 2, 3, 4].map((n) => row({ journalId: `h${n}`, date: '2026-11-01' }));
    expect(unusualSpend(row({ amount: '40' }), history)).toBe(10);
    expect(unusualSpend(row({ amount: '20' }), history)).toBeNull();
    expect(unusualSpend(row({ amount: '40' }), history.slice(0, 3))).toBeNull();
  });
});

describe('quiet hours', () => {
  const settings = parseSettings({ quietStart: 22, quietEnd: '7' });

  it('wraps midnight', () => {
    expect(isQuiet(23, settings)).toBe(true);
    expect(isQuiet(3, settings)).toBe(true);
    expect(isQuiet(12, settings)).toBe(false);
  });

  it('releases at the end of the window in the user’s zone', () => {
    // 20:00 UTC is 01:45 in Kathmandu (+05:45).
    const at = new Date('2026-12-14T20:00:00Z');
    expect(releaseAt(at, 'Asia/Kathmandu', settings).toISOString()).toBe(
      '2026-12-15T01:15:00.000Z',
    );
    expect(releaseAt(at, 'America/New_York', settings)).toEqual(at);
  });
});
