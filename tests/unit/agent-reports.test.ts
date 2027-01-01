import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summariseAccounts } from '@/lib/agent/accounts-report';
import { ALERT_DEFAULTS, buildAlerts, nextDueDate, type AlertInput } from '@/lib/agent/alerts';
import {
  filterSplits,
  groupKey,
  matchesSplit,
  toInsightRows,
  totalsOf,
  type SplitRow,
} from '@/lib/agent/ledger-math';
import { previousSpan, resolveAgentRange } from '@/lib/agent/ranges';
import { agentSettingsOf, formatLiabilities, parseLiabilities } from '@/lib/agent/scopes';
import { detectSubscriptions, type Charge } from '@/lib/agent/subscriptions';
import { schemas, TOOLS, TOOL_NAMES } from '@/lib/agent/tools';
import { addDaysYmd, toIso, type Ymd } from '@/lib/ingest/dates';
import { buildRates } from '@/lib/fx';
import { buildBillReport, buildBreakdown, insightTotal } from '@/lib/reports';
import { type Decimal, formatMoney, toDecimal } from '@/lib/money';
import type { Account } from '@/server/firefly/types';

const today: Ymd = { y: 2026, m: 12, d: 9 }; // a Wednesday

// The page presets (this-month…) read the wall clock; pin it to `today` so the suite does not
// change its answer when the calendar turns over.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('ranges', () => {
  const r = (range: string) => resolveAgentRange({ range }, today, 'UTC');

  it('resolves the agent ranges from the owner’s today', () => {
    expect(r('today')).toMatchObject({ start: '2026-12-09', end: '2026-12-09' });
    expect(r('this-week')).toMatchObject({ start: '2026-12-07', end: '2026-12-13' });
    expect(r('last-week')).toMatchObject({ start: '2026-11-30', end: '2026-12-06' });
    expect(r('last-7-days')).toMatchObject({ start: '2026-12-03', end: '2026-12-09' });
    expect(r('last-30-days')).toMatchObject({ start: '2026-11-10', end: '2026-12-09' });
    expect(r('last-90-days')).toMatchObject({ start: '2026-09-11', end: '2026-12-09' });
    expect(r('month:2028-02')).toMatchObject({ start: '2028-02-01', end: '2028-02-29' });
    expect(r('month:2026-02')).toMatchObject({ start: '2026-02-01', end: '2026-02-28' });
    expect(r('year:2025')).toMatchObject({ start: '2025-01-01', end: '2025-12-31' });
  });

  it('leaves the page presets to the pages’ own code, and explicit dates win', () => {
    expect(r('this-month')).toMatchObject({ start: '2026-12-01', end: '2026-12-31' });
    expect(
      resolveAgentRange({ range: 'today', start: '2026-01-05', end: '2026-01-01' }, today, 'UTC'),
    ).toMatchObject({
      start: '2026-01-01',
      end: '2026-01-05',
    });
  });

  it('refuses a name it does not know', () => {
    expect(r('next-decade')).toBeNull();
    expect(r('month:2026-13')).toBeNull();
  });

  it('the period before a month is the whole month before, not 31 days', () => {
    expect(previousSpan(r('this-month')!)).toMatchObject({
      start: '2026-11-01',
      end: '2026-11-30',
    });
    expect(previousSpan(r('month:2026-03')!)).toMatchObject({
      start: '2026-02-01',
      end: '2026-02-28',
    });
    expect(previousSpan(r('year:2026')!)).toMatchObject({ start: '2025-01-01', end: '2025-12-31' });
    expect(previousSpan(r('last-7-days')!)).toMatchObject({
      start: '2026-11-26',
      end: '2026-12-02',
    });
  });
});

const split = (over: Partial<SplitRow> & { amount: string }): SplitRow => ({
  transaction_journal_id: String(Math.random()),
  type: 'withdrawal',
  date: '2026-12-01',
  currency_code: 'BDT',
  description: 'x',
  source_name: 'Main',
  destination_name: 'Shop',
  category_name: null,
  budget_name: null,
  tags: [],
  ...over,
});

describe('filters and totals', () => {
  const rows: SplitRow[] = [
    split({
      amount: '100',
      destination_name: 'Kimbap',
      category_name: 'Dining',
      budget_name: 'Food',
      description: 'Lunch',
    }),
    split({
      amount: '250.50',
      destination_name: 'Kimbap',
      category_name: 'Dining',
      source_name: 'Card',
    }),
    split({ amount: '40', destination_name: 'Bus', category_name: 'Transport', tags: ['commute'] }),
    split({
      amount: '5000',
      type: 'deposit',
      source_name: 'Acme',
      destination_name: 'Main',
      category_name: 'Salary',
    }),
    split({
      amount: '30',
      currency_code: 'USD',
      destination_name: 'Kimbap',
      category_name: 'Dining',
    }),
    split({ amount: '70', type: 'transfer', source_name: 'Main', destination_name: 'Savings' }),
  ];

  it('combines filters with AND, case-insensitively', () => {
    expect(filterSplits(rows, { payees: ['kimbap'], category: 'dining' })).toHaveLength(3);
    expect(filterSplits(rows, { payees: ['Kimbap'], accounts: ['card'] })).toHaveLength(1);
    expect(filterSplits(rows, { type: 'withdrawal', budget: 'food' })).toHaveLength(1);
    expect(filterSplits(rows, { tag: 'COMMUTE' })).toHaveLength(1);
    expect(filterSplits(rows, { minAmount: '100', maxAmount: '300' })).toHaveLength(2);
    expect(filterSplits(rows, { descriptionContains: 'lunch' })).toHaveLength(1);
    expect(filterSplits(rows, { accounts: ['Savings'] })).toHaveLength(1);
  });

  it('the other side of a deposit is the payer, of a withdrawal the shop', () => {
    expect(matchesSplit(rows[3]!, { payees: ['Acme'] })).toBe(true);
    expect(matchesSplit(rows[3]!, { payees: ['Main'] })).toBe(false);
    expect(matchesSplit(rows[0]!, { payees: ['Main'] })).toBe(false);
  });

  it('totals are per type and currency, and the pages add up to the whole', () => {
    const all = totalsOf(rows);
    expect(all.count).toBe(6);
    expect(all.by_type.withdrawal).toEqual({ BDT: '390.50', USD: '30.00' });
    expect(all.by_type.deposit).toEqual({ BDT: '5000.00' });
    const sum = new Map<string, Decimal>();
    for (let page = 0; page < rows.length; page += 2) {
      const part = totalsOf(rows.slice(page, page + 2));
      for (const [type, byCurrency] of Object.entries(part.by_type)) {
        for (const [code, value] of Object.entries(byCurrency)) {
          sum.set(`${type}/${code}`, (sum.get(`${type}/${code}`) ?? toDecimal(0)).plus(value));
        }
      }
    }
    expect(sum.get('withdrawal/BDT')!.toFixed(2)).toBe(all.by_type.withdrawal!.BDT);
    expect(sum.get('deposit/BDT')!.toFixed(2)).toBe(all.by_type.deposit!.BDT);
  });

  it('a filtered figure goes through the same breakdown code as an unfiltered one', () => {
    const spending = rows.filter((r) => r.type === 'withdrawal' && r.currency_code === 'BDT');
    const insight = toInsightRows(spending, 'category');
    expect(insightTotal(insight, 'BDT')).toBe('390.5');
    const breakdown = buildBreakdown(insight, 'BDT', { limit: 5 });
    expect(breakdown.rows.map((r) => [r.name, r.amount])).toEqual([
      ['Dining', '350.5'],
      ['Transport', '40'],
    ]);
    expect(groupKey(rows[0]!, 'month')).toBe('2026-12');
    expect(groupKey(rows[3]!, 'payee')).toBe('Acme');
    expect(groupKey(rows[0]!, 'account')).toBe('Main');
  });
});

const charges = (
  payee: string,
  dates: string[],
  amounts: string[] | string,
  extra: Partial<Charge> = {},
): Charge[] =>
  dates.map((date, i) => ({
    date,
    payee,
    currency: 'BDT',
    amount: typeof amounts === 'string' ? amounts : amounts[i]!,
    ...extra,
  }));

describe('subscriptions', () => {
  const months = (n: number, day = 5, from = { y: 2026, m: 12 }) =>
    Array.from({ length: n }, (_, i) => {
      const idx = from.y * 12 + from.m - 1 - (n - 1 - i);
      return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    });

  it('finds weekly, monthly and yearly series and ignores one-offs', () => {
    const weekly = Array.from({ length: 8 }, (_, i) => toIso(addDaysYmd(today, -3 - 7 * (7 - i))));
    const found = detectSubscriptions(
      [
        ...charges('Gym', weekly, '300'),
        ...charges('Streaming', months(6), '799'),
        ...charges('Domain', ['2024-12-02', '2025-12-02'], '1500'),
        ...charges('Coffee Shop', ['2026-11-03', '2026-11-19', '2026-12-02'], ['210', '340', '95']),
        ...charges('One Off', ['2026-10-10'], '9000'),
      ],
      [],
      { today },
    );
    const by = Object.fromEntries(found.series.map((s) => [s.payee, s]));
    expect(by.Gym).toMatchObject({ cadence: 'weekly', typical_amount: '300.00', occurrences: 8 });
    expect(by.Streaming).toMatchObject({
      cadence: 'monthly',
      yearly_cost: '9588.00',
      monthly_cost: '799.00',
    });
    expect(by.Domain).toMatchObject({ cadence: 'yearly', next_expected: '2026-12-02' });
    expect(by['Coffee Shop']).toBeUndefined();
    expect(by['One Off']).toBeUndefined();
  });

  it('a shop with a different amount every time is not a subscription', () => {
    const found = detectSubscriptions(
      charges('Grocer', months(6), ['120', '860', '45', '300', '1500', '90']),
      [],
      { today },
    );
    expect(found.series).toEqual([]);
  });

  it('reports a price change with the old and new amount and since when', () => {
    const found = detectSubscriptions(
      charges('Streaming', months(6), ['799', '799', '799', '999', '999', '999']),
      [],
      { today },
    );
    expect(found.changes).toEqual([
      expect.objectContaining({
        payee: 'Streaming',
        old_amount: '799.00',
        new_amount: '999.00',
        percent: 25,
      }),
    ]);
    expect(found.changes[0]!.since).toBe(months(6)[3]);
    // What it costs now is the new price, not an average across the change.
    expect(found.series[0]).toMatchObject({ typical_amount: '999.00', yearly_cost: '11988.00' });
  });

  it('reports a missed month: the late one at the end and the skipped one inside', () => {
    const late = detectSubscriptions(
      charges('Streaming', months(5, 5, { y: 2026, m: 10 }), '799'),
      [],
      {
        today: { y: 2026, m: 12, d: 20 },
      },
    );
    expect(late.series[0]).toMatchObject({ status: 'overdue', next_expected: '2026-11-05' });
    expect(late.missed).toEqual([
      expect.objectContaining({ kind: 'overdue', expected_on: '2026-11-05', days_late: 45 }),
    ]);

    const dates = months(7).filter((d) => !d.startsWith('2026-09'));
    const gap = detectSubscriptions(charges('Streaming', dates, '799'), [], { today });
    expect(gap.missed).toEqual([
      expect.objectContaining({ kind: 'gap', expected_on: '2026-09-05' }),
    ]);
    expect(gap.series[0]!.status).toBe('active');
  });

  it('tells tracked from untracked by the bill’s name, and flags what has stopped', () => {
    const found = detectSubscriptions(
      [
        ...charges('Streaming Plus', months(5), '799'),
        ...charges('Cloud Backup', months(5), '300'),
        ...charges('Old Magazine', months(4, 5, { y: 2026, m: 5 }), '150'),
      ],
      [{ id: '1', name: 'Streaming Plus', active: true }],
      { today },
    );
    const by = Object.fromEntries(found.series.map((s) => [s.payee, s]));
    expect(by['Streaming Plus']).toMatchObject({ tracked: true, bill: 'Streaming Plus' });
    expect(by['Cloud Backup']!.tracked).toBe(false);
    expect(by['Old Magazine']!.status).toBe('stopped');
    expect(found.untracked.map((s) => s.payee)).toEqual(['Cloud Backup']);
  });

  it('honours the tuning: a stricter minimum drops a short series', () => {
    const three = charges('Streaming', months(3), '799');
    expect(detectSubscriptions(three, [], { today }).series).toHaveLength(1);
    expect(detectSubscriptions(three, [], { today, minOccurrences: 4 }).series).toHaveLength(0);
  });
});

describe('alerts', () => {
  const quiet: AlertInput = {
    today,
    thresholds: ALERT_DEFAULTS,
    primaryCurrency: 'BDT',
    bills: [],
    cards: [],
    budgets: [],
    spendToday: [],
    history: [],
    toPrimary: (amount, code) => (code === 'BDT' ? toDecimal(amount) : null),
  };

  it('is silent when nothing is near a threshold', () => {
    expect(
      buildAlerts({
        ...quiet,
        bills: [{ name: 'Rent', nextExpected: '2026-12-20', amount: '9000', currency: 'BDT' }],
        cards: [{ name: 'Gold', owed: '500', currency: 'BDT', dueDay: 25 }],
        budgets: [{ name: 'Food', limit: '1000', spent: '300', currency: 'BDT' }],
        spendToday: [split({ amount: '400', destination_name: 'Kimbap', date: '2026-12-09' })],
        history: [200, 250, 300].map((a) =>
          split({ amount: String(a), destination_name: 'Kimbap' }),
        ),
      }),
    ).toEqual([]);
  });

  it('bill_due: inside the window or overdue, not outside it', () => {
    const f = buildAlerts({
      ...quiet,
      bills: [
        { name: 'Rent', nextExpected: '2026-12-11', amount: '9000', currency: 'BDT' },
        { name: 'Water', nextExpected: '2026-12-13', amount: '100', currency: 'BDT' },
        { name: 'Net', nextExpected: '2026-12-07', amount: '800', currency: 'BDT' },
      ],
    });
    expect(f.map((x) => [x.kind, x.title, x.severity])).toEqual([
      ['bill_due', 'Net was due 2 days ago', 'high'],
      ['bill_due', 'Rent is due in 2 days', 'warn'],
    ]);
  });

  it('card_due: only with a due day, owing, and inside the window; wraps to next month', () => {
    const f = buildAlerts({
      ...quiet,
      cards: [
        { name: 'Gold', owed: '12000', currency: 'BDT', dueDay: 12 },
        { name: 'Travel', owed: '0', currency: 'BDT', dueDay: 10 },
        { name: 'Blue', owed: '300', currency: 'BDT', dueDay: null },
        { name: 'Late', owed: '300', currency: 'BDT', dueDay: 20 },
      ],
    });
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ kind: 'card_due', amount: '12000.00' });
    expect(nextDueDate({ y: 2026, m: 12, d: 30 }, 5)).toEqual({ y: 2027, m: 1, d: 5 });
    expect(nextDueDate({ y: 2026, m: 2, d: 10 }, 31)).toEqual({ y: 2026, m: 2, d: 28 });
  });

  it('budget_pace: at least 80% spent and 15 points ahead of the month, or over', () => {
    // 9 of 31 days gone = 29%.
    const f = buildAlerts({
      ...quiet,
      budgets: [
        { name: 'Ahead', limit: '1000', spent: '850', currency: 'BDT' },
        { name: 'Fine', limit: '1000', spent: '700', currency: 'BDT' },
        { name: 'Over', limit: '1000', spent: '1200', currency: 'BDT' },
        { name: 'Zero', limit: '0', spent: '50', currency: 'BDT' },
      ],
    });
    expect(f.map((x) => [x.title, x.severity])).toEqual([
      ['Over is over budget', 'high'],
      ['Ahead is 85% spent', 'warn'],
    ]);
    const late = buildAlerts({
      ...quiet,
      today: { y: 2026, m: 12, d: 28 },
      budgets: [{ name: 'Ahead', limit: '1000', spent: '850', currency: 'BDT' }],
    });
    expect(late).toEqual([]); // 85% spent with 90% of the month gone is on pace
  });

  it('unusual_spend: 3× the median and over the floor, or any big single spend', () => {
    const history = [800, 900, 1000, 1100, 50000].map((a) =>
      split({ amount: String(a), destination_name: 'Gadget Shop' }),
    );
    const f = buildAlerts({
      ...quiet,
      history,
      spendToday: [
        split({ amount: '3500', destination_name: 'Gadget Shop', date: '2026-12-09' }),
        split({ amount: '2500', destination_name: 'Gadget Shop', date: '2026-12-09' }),
        split({ amount: '12000', destination_name: 'Somewhere New', date: '2026-12-09' }),
        split({ amount: '90', destination_name: 'Cheap', date: '2026-12-09' }),
      ],
    });
    expect(f.map((x) => [x.title, x.severity])).toEqual([
      [`${formatMoney('12000.00', { currency: 'BDT' })} at Somewhere New`, 'high'],
      [`${formatMoney('3500.00', { currency: 'BDT' })} at Gadget Shop`, 'warn'],
    ]);
    // Below the floor, even though 3× the usual.
    const cheap = buildAlerts({
      ...quiet,
      history: [10, 12, 11].map((a) => split({ amount: String(a), destination_name: 'Cheap' })),
      spendToday: [split({ amount: '60', destination_name: 'Cheap' })],
    });
    expect(cheap).toEqual([]);
  });

  it('thresholds are settings, clamped, with defaults', () => {
    expect(agentSettingsOf({}).billsDays).toBe(3);
    expect(
      agentSettingsOf({ billsDays: 999, bigAmount: 'x', cardDueDays: { Gold: 15, Bad: 40 } }),
    ).toMatchObject({
      billsDays: 60,
      bigAmount: '10000',
      liabilities: { Gold: { kind: 'card', dueDay: 15 } },
    });
    // The older "Gold Card: 15" form still reads, as a card due on the 15th.
    const parsed = parseLiabilities('Gold Card: 15\nTravel 3\n');
    expect(parsed).toEqual({
      ok: true,
      profiles: { 'Gold Card': { kind: 'card', dueDay: 15 }, Travel: { kind: 'card', dueDay: 3 } },
    });
    expect(parseLiabilities('Gold: 40')).toEqual({ ok: false, line: 'Gold: 40' });
    expect(formatLiabilities({ Gold: { kind: 'card', dueDay: 15 } })).toBe('Gold: card, due 15');
  });
});

const account = (
  name: string,
  type: 'asset' | 'liabilities',
  balance: string,
  extra: Partial<Account['attributes']> = {},
): Account =>
  ({
    id: name,
    type: 'accounts',
    attributes: {
      name,
      type,
      account_role: type === 'asset' ? 'defaultAsset' : null,
      currency_code: 'BDT',
      current_balance: balance,
      active: true,
      include_net_worth: true,
      liability_type: type === 'liabilities' ? 'loan' : null,
      ...extra,
    },
  }) as unknown as Account;

describe('net worth and liabilities', () => {
  const rates = buildRates([{ from: 'USD', to: 'BDT', rate: '110', date: '2026-12-01' }]);
  const accounts = [
    account('Main', 'asset', '50000.50'),
    account('Savings', 'asset', '20000', { account_role: 'savingAsset' }),
    account('Dollar Account', 'asset', '100', { currency_code: 'USD' }),
    account('Card', 'asset', '-8000.25', { account_role: 'ccAsset' }),
    account('Home Loan', 'liabilities', '-300000'),
    account('Visa', 'liabilities', '-1500', { liability_type: 'creditcard' }),
    account('Old', 'asset', '999', { include_net_worth: false }),
    account('Closed', 'asset', '999', { active: false }),
  ];
  const sum = summariseAccounts(
    accounts,
    'BDT',
    rates,
    { visa: { kind: 'card', dueDay: 12 } },
    today,
  );

  it('net worth is assets minus what is owed, exactly', () => {
    expect(sum.assets.toFixed(2)).toBe('81000.50'); // 50000.50 + 20000 + 100 USD × 110 − 8000.25 is owed, not an asset
    expect(sum.owed.toFixed(2)).toBe('309500.25'); // loan + card account + credit card
    expect(sum.net.toFixed(2)).toBe(sum.assets.minus(sum.owed).toFixed(2));
    const signed = sum.lines.reduce((t, _line, i) => t.plus(sum.converted[i] ?? 0), toDecimal(0));
    expect(sum.net.toFixed(2)).toBe(signed.toFixed(2));
    expect(sum.excluded.sort()).toEqual(['Closed', 'Old']);
    expect(sum.convertedFrom).toEqual(['USD']);
  });

  it('splits what is owed into cards and loans and reads the due day from settings', () => {
    expect(sum.cardsOwed.toFixed(2)).toBe('9500.25');
    expect(sum.loansOwed.toFixed(2)).toBe('300000.00');
    const visa = sum.lines.find((l) => l.name === 'Visa')!;
    expect(visa).toMatchObject({
      type: 'card',
      owed: '1500.00',
      due_day: 12,
      next_due: '2026-12-12',
    });
    expect(sum.lines.find((l) => l.name === 'Home Loan')).toMatchObject({
      type: 'loan',
      due_day: null,
    });
  });

  it('a balance in a currency with no rate is listed, not guessed', () => {
    const odd = summariseAccounts(
      [account('Yen', 'asset', '5000', { currency_code: 'JPY' })],
      'BDT',
      rates,
      {},
      today,
    );
    expect(odd.assets.toFixed(2)).toBe('0.00');
    expect(odd.notConverted).toEqual([{ name: 'Yen', currency: 'JPY', balance: '5000.00' }]);
  });
});

describe('annualised bills', () => {
  it('a monthly charge costs 12 × its monthly cost a year', () => {
    const r = buildBillReport(
      [
        {
          id: '1',
          attributes: {
            name: 'Net',
            amount_min: '800',
            amount_max: '1000',
            repeat_freq: 'monthly',
            active: true,
            currency_code: 'BDT',
          },
        },
        {
          id: '2',
          attributes: {
            name: 'Domain',
            amount_min: '1500',
            amount_max: '1500',
            repeat_freq: 'yearly',
            active: true,
            currency_code: 'BDT',
          },
        },
      ],
      [],
      'BDT',
    );
    const net = r.rows.find((x) => x.name === 'Net')!;
    expect(toDecimal(net.annualised).div(12).toFixed(2)).toBe('900.00');
    expect(toDecimal(net.annualised).toFixed(2)).toBe(toDecimal(net.expected).times(12).toFixed(2));
    expect(toDecimal(r.totalAnnualised).toFixed(2)).toBe('12300.00');
  });
});

describe('the registry carries the new tools', () => {
  it('lists subscriptions and alerts as read tools, and the new report kinds', () => {
    expect(TOOL_NAMES).toEqual(expect.arrayContaining(['subscriptions', 'alerts']));
    for (const name of ['subscriptions', 'alerts', 'report', 'list'] as const) {
      expect(TOOLS.find((t) => t.name === name)).toMatchObject({ scope: 'read', mutates: false });
    }
    for (const kind of ['liabilities', 'networth', 'compare', 'monthly', 'annual', 'inactive']) {
      expect(schemas.report.safeParse({ report: kind }).success).toBe(true);
    }
  });

  it('accepts the new periods and filters, and rejects nonsense', () => {
    expect(
      schemas.report.safeParse({
        report: 'spending',
        range: 'month:2026-03',
        group_by: 'payee',
        category: 'Dining',
      }).success,
    ).toBe(true);
    expect(schemas.report.safeParse({ report: 'spending', range: 'last-30-days' }).success).toBe(
      true,
    );
    expect(schemas.report.safeParse({ report: 'spending', range: 'whenever' }).success).toBe(false);
    expect(
      schemas.list.safeParse({ account: 'Main', sort: 'amount_desc', min_amount: '10', tag: 'x' })
        .success,
    ).toBe(true);
    expect(schemas.list.safeParse({ sort: 'random' }).success).toBe(false);
    expect(schemas.subscriptions.parse({})).toMatchObject({
      what: 'all',
      months: 24,
      min_occurrences: 3,
    });
    expect(schemas.alerts.parse({ big_amount: '5000' }).big_amount).toBe('5000');
  });
});
