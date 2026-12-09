import { describe, expect, it } from 'vitest';
import { summariseAccounts } from '@/lib/agent/accounts-report';
import { billPaid, buildAlerts, ALERT_DEFAULTS, type AlertInput } from '@/lib/agent/alerts';
import { classifyLiability, cardNames } from '@/lib/agent/liabilities';
import {
  isCardPayment,
  toInsightRows,
  withoutCardPayments,
  type SplitRow,
} from '@/lib/agent/ledger-math';
import {
  composeFlow,
  excludedNote,
  monthsOf,
  unconvertedOf,
  unusedBudgets,
} from '@/lib/agent/report-math';
import { agentSettingsOf, parseLiabilities } from '@/lib/agent/scopes';
import { detectSubscriptions, type Charge } from '@/lib/agent/subscriptions';
import { entrySchema } from '@/lib/agent/structured';
import { buildRates } from '@/lib/fx';
import { formatMoney, toDecimal } from '@/lib/money';
import { buildBreakdown, insightTotal } from '@/lib/reports';
import type { Account } from '@/server/firefly/types';

const today = { y: 2026, m: 12, d: 9 };

const acct = (
  name: string,
  type: 'asset' | 'liabilities',
  balance: string,
  extra: Record<string, unknown> = {},
) =>
  ({
    id: name,
    type: 'accounts',
    attributes: {
      name,
      type,
      current_balance: balance,
      currency_code: 'BDT',
      active: true,
      include_net_worth: true,
      account_role: null,
      liability_type: type === 'liabilities' ? 'loan' : null,
      ...extra,
    },
  }) as unknown as Account;

const row = (over: Partial<SplitRow> = {}): SplitRow => ({
  transaction_journal_id: String(Math.random()),
  type: 'withdrawal',
  date: '2026-11-10',
  amount: '100',
  currency_code: 'BDT',
  description: 'x',
  source_name: 'Main',
  destination_name: 'Shop',
  category_name: null,
  budget_name: null,
  tags: [],
  ...over,
});

const accounts = [
  acct('Gold Card', 'liabilities', '-40000', { liability_type: 'loan' }), // Firefly calls it a loan
  acct('Travel Visa', 'liabilities', '-5000', { liability_type: 'debt' }), // the word "card"? no: "Visa"
  acct('House', 'liabilities', '-900000', { liability_type: 'mortgage' }),
  acct('Bank Loan', 'liabilities', '-250000', { liability_type: 'loan', include_net_worth: false }),
  acct('Main', 'asset', '70000'),
  acct('Rainy Day', 'asset', '30000', { account_role: 'savingAsset' }),
];
const profiles = {
  'Gold Card': { kind: 'card' as const, limit: '100000', dueDay: 15 },
  'Travel Visa': { kind: 'card' as const },
};

describe('1. card payments are not spending', () => {
  const cards = cardNames(accounts, profiles);
  const rows = [
    row({ amount: '1000', destination_name: 'Grocer', category_name: 'Food' }),
    row({ amount: '2000', destination_name: 'Gold Card', category_name: 'Credit Card Payment' }),
    row({ amount: '500', destination_name: 'Travel Visa' }),
    row({ amount: '300', destination_name: 'Someone', category_name: 'Credit Card Payment' }),
    row({ amount: '50', destination_name: 'Grocer', category_name: 'Food' }),
  ];

  it('leaves out withdrawals whose destination is a card, and nothing else by default', () => {
    const { kept, excluded } = withoutCardPayments(rows, cards, new Set());
    expect(excluded.map((r) => r.amount)).toEqual(['2000', '500']);
    expect(kept).toHaveLength(3);
    const spent = insightTotal(toInsightRows(kept, 'category'), 'BDT', null);
    expect(toDecimal(spent).toFixed(2)).toBe('1350.00');
  });

  it('also leaves out a category the owner says is not spending', () => {
    const { kept, excluded } = withoutCardPayments(rows, cards, new Set(['credit card payment']));
    expect(excluded.map((r) => r.amount).sort()).toEqual(['2000', '300', '500']);
    expect(kept.map((r) => r.amount)).toEqual(['1000', '50']);
  });

  it('does not list the owner’s own cards as payees', () => {
    const { kept } = withoutCardPayments(rows, cards, new Set());
    const payees = buildBreakdown(toInsightRows(kept, 'payee'), 'BDT', {}, null).rows.map(
      (r) => r.name,
    );
    expect(payees).not.toContain('Gold Card');
    expect(payees).not.toContain('Travel Visa');
    expect(payees).toContain('Grocer');
  });

  it('a transfer into a card is a payment too, but a deposit never is', () => {
    expect(
      isCardPayment(row({ type: 'transfer', destination_name: 'Gold Card' }), cards, new Set()),
    ).toBe(true);
    expect(
      isCardPayment(row({ type: 'deposit', destination_name: 'Gold Card' }), cards, new Set()),
    ).toBe(false);
  });

  it('says what was left out, by currency', () => {
    const { excluded } = withoutCardPayments(
      [...rows, row({ amount: '10', currency_code: 'USD', destination_name: 'Gold Card' })],
      cards,
      new Set(),
    );
    expect(excludedNote(excluded)).toEqual({
      count: 3,
      by_currency: { BDT: '2500.00', USD: '10.00' },
    });
  });
});

describe('2. cashflow agrees with income and spending', () => {
  const rates = buildRates([{ from: 'USD', to: 'BDT', rate: '110', date: '2026-12-01' }]);
  const incomeAll = [
    { difference: '1000000', currency_code: 'BDT' },
    { difference: '100', currency_code: 'USD' },
    { difference: '5', currency_code: 'EUR' }, // no stored rate
  ];
  const spending = [
    row({ amount: '400000', date: '2026-11-05' }),
    row({ amount: '50', currency_code: 'USD', date: '2026-12-02' }),
  ];
  const months = monthsOf({ start: '2026-11-01', end: '2026-12-31' });
  const flow = composeFlow({
    months,
    incomeAll,
    incomeByMonth: [
      [{ difference: '1000000', currency_code: 'BDT' }],
      [
        { difference: '100', currency_code: 'USD' },
        { difference: '5', currency_code: 'EUR' },
      ],
    ],
    spending,
    currency: 'BDT',
    rates,
  });

  it('income is exactly what the income report totals', () => {
    expect(flow.income).toBe(toDecimal(insightTotal(incomeAll as never, 'BDT', rates)).toFixed(2));
    expect(flow.income).toBe('1011000.00'); // 1,000,000 + 100 USD × 110
  });

  it('spending is exactly what the spending report totals, and net is the difference', () => {
    expect(flow.spending).toBe('405500.00'); // 400,000 + 50 USD × 110
    expect(flow.net).toBe('605500.00');
    expect(flow.months.map((m) => [m.month, m.income, m.spending])).toEqual([
      ['2026-11-01', '1000000.00', '400000.00'],
      ['2026-12-01', '11000.00', '5500.00'],
    ]);
  });

  it('lists what could not be converted, with the amount, instead of dropping it', () => {
    expect(flow.notConverted).toEqual([{ currency: 'EUR', amount: '5.00' }]);
    expect(flow.convertedFrom).toEqual(['USD']);
    expect(unconvertedOf([{ difference: '7', currency_code: 'EUR' }], 'BDT', null)).toEqual([
      { currency: 'EUR', amount: '7.00' },
    ]);
  });
});

describe('3. cards and loans', () => {
  it('an owner’s profile decides what a liability is; Firefly’s type and the name are the fallback', () => {
    const by = (name: string, p = {}) =>
      classifyLiability(
        accounts.find((a) => a.attributes.name === name)!,
        p,
      );
    expect(by('Gold Card', profiles)).toMatchObject({
      kind: 'card',
      from: 'owner',
      limit: '100000',
      dueDay: 15,
    });
    expect(by('Gold Card')).toMatchObject({ kind: 'card', from: 'name' }); // "card" in the name
    expect(by('House')).toMatchObject({ kind: 'mortgage', from: 'firefly' });
    expect(by('Bank Loan')).toMatchObject({ kind: 'loan' });
    expect(by('Travel Visa')).toMatchObject({ kind: 'card', from: 'name' });
    expect(
      classifyLiability(acct('Family Debt', 'liabilities', '-1', { liability_type: 'debt' }), {}),
    ).toMatchObject({ kind: 'other' });
  });

  const sum = summariseAccounts(accounts, 'BDT', buildRates([]), profiles, today, {
    allActive: true,
  });

  it('returns cards with owed, limit, available and due day, and loans separately', () => {
    const gold = sum.lines.find((l) => l.name === 'Gold Card')!;
    expect(gold).toMatchObject({
      type: 'card',
      owed: '40000.00',
      limit: '100000.00',
      available: '60000.00',
      due_day: 15,
      next_due: '2026-12-15',
    });
    expect(sum.lines.find((l) => l.name === 'House')).toMatchObject({
      type: 'mortgage',
      limit: null,
    });
    expect(sum.cardsOwed.toFixed(2)).toBe('45000.00');
    expect(sum.loansOwed.toFixed(2)).toBe('1150000.00');
  });

  it('includes every active liability in what is owed, even one Firefly leaves out of net worth', () => {
    expect(sum.lines.map((l) => l.name)).toContain('Bank Loan');
    expect(sum.owed.toFixed(2)).toBe('1195000.00');
    const networth = summariseAccounts(accounts, 'BDT', buildRates([]), profiles, today);
    expect(networth.lines.map((l) => l.name)).not.toContain('Bank Loan');
  });

  it('settings: a line is a kind, a limit and a due day; the old form still reads', () => {
    expect(parseLiabilities('Gold Card: card, limit 500,000, due 15\nHouse: mortgage')).toEqual({
      ok: true,
      profiles: {
        'Gold Card': { kind: 'card', limit: '500000', dueDay: 15 },
        House: { kind: 'mortgage' },
      },
    });
    expect(parseLiabilities('Gold Card: 15')).toEqual({
      ok: true,
      profiles: { 'Gold Card': { kind: 'card', dueDay: 15 } },
    });
    expect(parseLiabilities('Gold Card: nonsense')).toMatchObject({ ok: false });
    expect(agentSettingsOf({ cardDueDays: { Old: 3 } }).liabilities).toEqual({
      Old: { kind: 'card', dueDay: 3 },
    });
  });
});

describe('4. budgets with a limit but no spending', () => {
  const rates = buildRates([{ from: 'USD', to: 'BDT', rate: '100', date: '2026-12-01' }]);
  const budgets = [1, 2, 3, 4, 5, 6].map((n) => ({ id: String(n), name: `Budget ${n}` }));

  it('adds the budgets Firefly’s overview left out, and their limits', () => {
    const extra = unusedBudgets(
      ['Budget 1', 'Budget 2', 'Budget 3', 'Budget 4', 'Budget 5'],
      budgets,
      [
        { budgetId: '1', amount: '100000', currency: 'BDT' },
        { budgetId: '6', amount: '150000', currency: 'BDT' },
      ],
      'BDT',
      rates,
    );
    expect(extra).toEqual([
      expect.objectContaining({
        name: 'Budget 6',
        budgeted: '150000',
        spent: '0',
        left: '150000',
        usage: 0,
      }),
    ]);
  });

  it('converts a limit in another currency, skips a zero limit, and sums several limits', () => {
    const extra = unusedBudgets(
      [],
      budgets,
      [
        { budgetId: '1', amount: '10', currency: 'USD' },
        { budgetId: '1', amount: '500', currency: 'BDT' },
        { budgetId: '2', amount: '0', currency: 'BDT' },
      ],
      'BDT',
      rates,
    );
    expect(extra.map((e) => [e.name, e.budgeted])).toEqual([['Budget 1', '1500']]);
  });
});

describe('5. subscriptions', () => {
  const monthly = (
    payee: string,
    amount: (i: number) => string,
    n: number,
    currency = 'BDT',
  ): Charge[] =>
    Array.from({ length: n }, (_, i) => ({
      date: `2026-${String(12 - n + 1 + i).padStart(2, '0')}-05`,
      amount: amount(i),
      currency,
      payee,
    }));

  it('three payments about a fortnight apart are not a fortnightly subscription', () => {
    const charges: Charge[] = ['2026-10-01', '2026-10-15', '2026-10-30'].map((date) => ({
      date,
      amount: '300000',
      currency: 'INR',
      payee: 'Contractor',
    }));
    expect(detectSubscriptions(charges, [], { today }).series).toEqual([]);
  });

  it('a monthly loan payment is found', () => {
    const found = detectSubscriptions(
      monthly('Bank Loan', () => '25000', 6),
      [],
      { today },
    );
    expect(found.series[0]).toMatchObject({
      payee: 'Bank Loan',
      cadence: 'monthly',
      typical_amount: '25000.00',
    });
  });

  it('interest that drifts down a little each month is found, and is not reported as a price change', () => {
    const found = detectSubscriptions(
      monthly('Loan Interest', (i) => String(5000 - i * 150), 6),
      [],
      { today },
    );
    expect(found.series[0]).toMatchObject({ payee: 'Loan Interest', amount_pattern: 'drifting' });
    expect(found.changes).toEqual([]);
  });

  it('wild amounts are still not a subscription', () => {
    const found = detectSubscriptions(
      monthly('Shop', (i) => String([100, 900, 200, 1500, 80, 700][i]), 6),
      [],
      { today },
    );
    expect(found.series).toEqual([]);
  });

  it('a charge that stopped is reported as stopped', () => {
    const charges = ['2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05'].map((date) => ({
      date,
      amount: '500',
      currency: 'BDT',
      payee: 'Old Gym',
    }));
    expect(detectSubscriptions(charges, [], { today }).series[0]).toMatchObject({
      status: 'stopped',
    });
  });

  it('a price rise on a foreign-currency charge shows when it is read in that currency', () => {
    const usd = monthly('Streaming Plus', (i) => (i < 3 ? '10.00' : '12.00'), 6, 'USD');
    const found = detectSubscriptions(usd, [], { today });
    expect(found.changes[0]).toMatchObject({
      currency: 'USD',
      old_amount: '10.00',
      new_amount: '12.00',
      percent: 20,
    });
  });

  it('an ignored payee is never reported', () => {
    const found = detectSubscriptions(
      monthly('Contractor', () => '300000', 6),
      [],
      {
        today,
        ignore: ['contractor'],
      },
    );
    expect(found.series).toEqual([]);
  });
});

describe('6. alerts', () => {
  const quiet: AlertInput = {
    today,
    thresholds: ALERT_DEFAULTS,
    primaryCurrency: 'BDT',
    bills: [],
    cards: [],
    budgets: [],
    spendToday: [],
    history: [],
    toPrimary: (a) => toDecimal(a),
  };
  const bill = {
    id: '7',
    name: 'Internet',
    nextExpected: '2026-12-03', // due 6 days ago
    amount: '1200',
    min: '1100',
    max: '1300',
    currency: 'BDT',
  };

  it('reports an unpaid overdue bill', () => {
    const f = buildAlerts({ ...quiet, bills: [bill] });
    expect(f).toHaveLength(1);
    expect(f[0]!.title).toBe('Internet was due 6 days ago');
    expect(f[0]!.detail).toContain(formatMoney('1200.00', { currency: 'BDT' }));
  });

  it('does not report a bill that was paid but never linked to it: payee, amount and date match', () => {
    const paid = row({
      destination_name: 'Internet Provider Ltd',
      amount: '1190',
      date: '2026-12-04',
    });
    expect(billPaid(bill, { y: 2026, m: 12, d: 3 }, today, [paid])).toBe(true);
    expect(buildAlerts({ ...quiet, bills: [bill], payments: [paid] })).toEqual([]);
  });

  it('a payment to the right payee for the wrong amount, or a long time ago, does not count', () => {
    const wrongAmount = row({ destination_name: 'Internet', amount: '5000', date: '2026-12-04' });
    const tooOld = row({ destination_name: 'Internet', amount: '1200', date: '2026-10-01' });
    expect(buildAlerts({ ...quiet, bills: [bill], payments: [wrongAmount, tooOld] })).toHaveLength(
      1,
    );
  });

  it('a withdrawal linked to the bill counts whatever it is called', () => {
    const linked = {
      ...row({ destination_name: 'Unrelated', amount: '999', date: '2026-12-05' }),
      bill_id: '7',
    };
    expect(buildAlerts({ ...quiet, bills: [bill], payments: [linked] })).toEqual([]);
  });

  const history = [1000, 1000, 1000].map((a) =>
    row({ amount: String(a), destination_name: 'Gadgets' }),
  );

  it('unusual spend reports the largest ratio per payee, biggest first', () => {
    const f = buildAlerts({
      ...quiet,
      history: [
        ...history,
        ...[100, 100, 100].map((a) => row({ amount: String(a), destination_name: 'Snacks' })),
      ],
      spendToday: [
        row({ amount: '4000', destination_name: 'Gadgets', date: '2026-12-09' }),
        row({ amount: '9000', destination_name: 'Gadgets', date: '2026-12-09' }),
        row({ amount: '5000', destination_name: 'Snacks', date: '2026-12-09' }),
      ],
    });
    expect(f.map((x) => x.title)).toEqual([
      `${formatMoney('5000.00', { currency: 'BDT' })} at Snacks`, // 50×
      `${formatMoney('9000.00', { currency: 'BDT' })} at Gadgets`, // 9×, not the 4×
    ]);
  });

  it('a catch-all payee can be excluded, and included again', () => {
    const input = {
      ...quiet,
      spendToday: [row({ amount: '20000', destination_name: 'Fallback', date: '2026-12-09' })],
    };
    expect(buildAlerts({ ...input, excludePayees: ['fallback'] })).toEqual([]);
    expect(buildAlerts({ ...input, excludePayees: [] })).toHaveLength(1);
  });

  it('formats amounts with the currency symbol and thousands separators', () => {
    const f = buildAlerts({
      ...quiet,
      spendToday: [row({ amount: '12000', destination_name: 'Somewhere', date: '2026-12-09' })],
    });
    expect(f[0]!.title).toContain('12,000.00');
    expect(f[0]!.title).not.toContain('12000.00');
  });
});

describe('7. external_id', () => {
  it('an entry may carry the id it came with', () => {
    expect(entrySchema.parse({ amount: '5', external_id: ' TXN-123 ' }).external_id).toBe(
      'TXN-123',
    );
    expect(entrySchema.safeParse({ amount: '5', external_id: '' }).success).toBe(false);
    expect(entrySchema.safeParse({ amount: '5', external_id: 'x'.repeat(201) }).success).toBe(
      false,
    );
  });
});
