import { describe, expect, it } from 'vitest';
import { compileMappings } from '@/lib/ingest/mappings';
import { runPipeline, type PipelineContext } from '@/lib/ingest/pipeline';
import { PACKS, readWithTemplates } from '@/lib/ingest/packs';
import {
  DEFAULT_POLICY,
  type Candidate,
  type Directory,
  type Mapping,
  type PipelineOutcome,
} from '@/lib/ingest/types';

/**
 * The pipeline against scrubbed, realistic messages (names and numbers are invented; the shapes
 * are the ones Bangladeshi banks and wallets send). The booking conventions pinned here are the
 * ones the standalone webhook learned the hard way — see lib/ingest/pipeline.ts.
 */

let n = 0;
const row = (
  kind: Mapping['kind'],
  pattern: string,
  value: Record<string, unknown> = {},
): Mapping => ({
  id: `m${(n += 1)}`,
  kind,
  pattern,
  value,
  enabled: true,
});

const directory: Directory = {
  asset: new Set(['Main Account', 'bKash', 'Second Bank', 'Savings Plan', 'Own Transfer Account']),
  liability: new Set(['Visa One (BDT)', 'Visa One (USD)', 'Visa Two (BDT)']),
  expense: new Set(['Foodi', 'Chaldal', 'Fallback', 'Daraz']),
  revenue: new Set(['Black Hole', 'Salary Employer']),
  budget: new Set(['Food & Dining', 'Household & Utilities', 'Miscellaneous']),
  category: new Set<string>(),
  card: new Set<string>(),
};

/** The user's own category names, tied to the concepts packs speak in. */
const categoryRows = (
  [
    ['Food & Dining', 'food'],
    ['Groceries', 'groceries'],
    ['Utilities', 'utilities'],
    ['Transportation', 'transport'],
    ['Shopping', 'shopping'],
    ['Subscription', 'subscription'],
    ['Credit Card Payment', 'card_payment'],
    ['Transfer', 'transfer'],
    ['Savings', 'savings'],
    ['Loan', 'loan'],
    ['Travel', 'travel'],
    ['Mobile Payment', 'wallet'],
  ] as const
).map(([name, concept]) => row('category', name, { concept }));

const mappings = [
  ...categoryRows,
  row('account_ref', '0042', {
    account: 'Visa One (BDT)',
    currencyAccounts: { USD: 'Visa One (USD)' },
  }),
  row('account_ref', '0099', { account: 'Visa Two (BDT)' }),
  row('account_ref', '215', { account: 'Main Account' }),
  row('account_ref', '700001', { account: 'Second Bank' }),
  row('account_ref', 'bkash', { account: 'bKash' }),
  row('category_budget', 'Food & Dining', { budget: 'Food & Dining' }),
  row('category_budget', 'Groceries', { budget: 'Food & Dining' }),
  row('category_budget', 'Utilities', { budget: 'Household & Utilities' }),
  row('category_budget', 'Travel', { budget: 'Miscellaneous' }),
  row('travel', 'Sea View Resort'),
  row('payee_alias', 'sea\\s*view', { name: 'Sea View Resort' }),
  row('ignore', String.raw`820\*+733`),
  row('rule', 'as\\s+Own\\s+Account\\s+Transfer', {
    set: {
      type: 'transfer',
      destination: 'Own Transfer Account',
      category: 'Transfer',
      description: 'Own Account Transfer',
    },
  }),
  row('rule', 'Your A/C XXXXX700001.*Debited by BDT 20,000', {
    when: { amount: '20000.00' },
    set: {
      type: 'transfer',
      destination: 'Savings Plan',
      category: 'Savings',
      description: 'Savings Plan installment',
    },
  }),
];

const base: PipelineContext = {
  mappings: compileMappings(mappings),
  packs: PACKS,
  policy: { ...DEFAULT_POLICY, defaultAccount: 'Main Account', sourceTag: 'AI' },
  directory,
  today: { y: 2026, m: 8, d: 4 },
  primaryCurrency: 'BDT',
};

const run = (sms: string, ctx: Partial<PipelineContext> = {}) =>
  runPipeline(sms, { ...base, ...ctx });

function candidate(outcome: PipelineOutcome): Candidate {
  if (outcome.kind !== 'candidate')
    throw new Error(`expected a candidate, got ${outcome.kind}: ${JSON.stringify(outcome)}`);
  return outcome.candidate;
}

describe('purchases', () => {
  it('a known payee, spelled differently, lands on the existing account', async () => {
    const c = candidate(
      await run(
        'EBL CARDS: Purchase txn BDT 1660 from FOODI EXPRESS LIMITED +8801700000000. Card 412345**0042 on 03-Aug-26 06:48:50 PM BST. Balance: BDT 22329.01.',
      ),
    );
    expect(c).toMatchObject({
      type: 'withdrawal',
      amount: '1660.00',
      date: '2026-08-03',
      source: 'Visa One (BDT)',
      destination: 'Foodi',
      category: 'Food & Dining',
      budget: 'Food & Dining',
      balanceAfter: '22329.01',
    });
    expect(c.tags).toEqual(['AI']);
  });

  it('an unknown payee never becomes an account: Fallback, flagged, name kept in the description', async () => {
    const c = candidate(
      await run(
        'EBL CARDS: Purchase txn BDT 740 from BRAND NEW CAFE >DH. Card 412345**0042 on 03-Aug-26 06:48:50 PM BST.',
      ),
    );
    expect(c.destination).toBe('Fallback');
    expect(c.tags).toContain('needs-review');
    expect(c.description).toContain('BRAND NEW CAFE');
  });

  it('with the policy set to create, the payee is left as written', async () => {
    const c = candidate(
      await run(
        'EBL CARDS: Purchase txn BDT 740 from BRAND NEW CAFE >DH. Card 412345**0042 on 03-Aug-26',
        { policy: { ...base.policy, unknownPayee: 'create' } },
      ),
    );
    expect(c.destination).toBe('BRAND NEW CAFE');
    expect(c.tags).not.toContain('needs-review');
  });

  it('a foreign-currency purchase goes to the card’s own currency account', async () => {
    const c = candidate(
      await run(
        'EBL CARDS: Purchase txn USD20 from OLLAMA +16509999698 CA. Card 412345**0042 on 03-Aug-26 02:09:01 AM BST.',
      ),
    );
    expect(c).toMatchObject({ currency: 'USD', amount: '20.00', source: 'Visa One (USD)' });
  });

  it('the payee decides the category and the category decides the budget — never the other way', async () => {
    const c = candidate(
      await run(
        'Payment of Tk 263.00 to Grameenphone Ltd-MYGP-RM44473 is successful. Balance Tk 2,553.54. TrxID DGP7OY6V75 at 03/08/2026 01:13',
      ),
    );
    // the built-in merchant list folds every telco payee into one "Mobile Recharge" account
    expect(c).toMatchObject({
      source: 'bKash',
      destination: 'Mobile Recharge',
      category: 'Utilities',
      budget: 'Household & Utilities',
    });
    expect(c.externalRef).toBe('DGP7OY6V75');
    expect(c.tags).toContain('bkash');
  });

  it('leaves a budget out when Firefly does not have it, instead of letting Firefly drop it silently', async () => {
    const thin: Directory = { ...directory, budget: new Set() };
    const c = candidate(
      await run(
        'Payment of Tk 263.00 to Grameenphone Ltd-MYGP-RM44473 is successful. Balance Tk 2,553.54. TrxID DGP7OY6V75 at 03/08/2026 01:13',
        { directory: thin },
      ),
    );
    expect(c.budget).toBeNull();
  });

  it('a trip payee gets its own tag', async () => {
    const c = candidate(
      await run(
        'EBL CARDS: Purchase txn BDT 18000 from SEA VIEW BEACH RESORT. Card 412345**0042 on 03-Aug-26 02:09:01 AM BST.',
      ),
    );
    expect(c.destination).toBe('Sea View Resort');
    expect(c.category).toBe('Travel');
    expect(c.tags).toContain('Sea View Resort');
  });
});

describe('card payments and wallet top-ups', () => {
  it('paying a card is a withdrawal from the bank to the card, category Credit Card Payment', async () => {
    const c = candidate(
      await run(
        'Payment of BDT 14,792.83 received on MTB Card-4000***0099 on 03-Aug-26 at 06:53 pm. Thank You. Helpline 16219',
      ),
    );
    expect(c).toMatchObject({
      type: 'withdrawal',
      source: 'Main Account',
      destination: 'Visa Two (BDT)',
      category: 'Credit Card Payment',
      amount: '14792.83',
    });
  });

  it('card → bKash "add money" is a deposit from the card, not a purchase at BKASH.COM', async () => {
    const c = candidate(
      await run(
        'EBL CARDS: Purchase txn BDT 10000 from BKASH.COM. Card 412345**0042 on 03-Aug-26 02:09:01 AM BST.',
      ),
    );
    expect(c).toMatchObject({
      type: 'deposit',
      source: 'Visa One (BDT)',
      destination: 'bKash',
      category: 'Mobile Payment',
      budget: null,
    });
    expect(c.tags).toContain('wallet-topup');
  });

  it('skips the wallet’s own side of the same top-up', async () => {
    const o = await run(
      'Add Money Successful. You have received Tk 10,000.00 in your bKash account. TrxID ABC123',
    );
    expect(o.kind).toBe('skip');
  });
});

describe('bank accounts', () => {
  it('a salary credit lands in the right bank, from the named sender', async () => {
    const c = candidate(
      await run(
        'MTB has been Credited by BDT 3,06,758.00 on 01/08/26 from Salary Employer. Available Balance BDT 3,95,897.24. MTB Hotline 16219',
        {
          today: { y: 2026, m: 8, d: 4 },
          mappings: compileMappings([
            ...mappings,
            row('account_ref', 'mtb', { account: 'Second Bank' }),
          ]),
        },
      ),
    );
    expect(c).toMatchObject({
      type: 'deposit',
      destination: 'Second Bank',
      source: 'Salary Employer',
      amount: '306758.00',
      date: '2026-08-01',
    });
  });

  it('a deposit from nobody in particular is from the Black Hole', async () => {
    const c = candidate(
      await run(
        'AC 101***215 is credited with BDT 1341.97 as IC INTEREST LIQUIDATION on 31-JUL-26 12:44:37 AM Balance is BDT 999697 Thanks.',
      ),
    );
    expect(c).toMatchObject({
      type: 'deposit',
      source: 'Black Hole',
      destination: 'Main Account',
    });
  });

  it('a deposit is never defaulted to a cash account, and a missing destination is flagged', async () => {
    const c = candidate(
      await run(
        'AC 999***999 is credited with BDT 500 as NPSB FUND TRANSFER on 31-JUL-26 12:44:37 AM Balance is BDT 999697 Thanks.',
      ),
    );
    expect(c.destination).toBe('Main Account');
    expect(c.tags).toContain('needs-review');
    expect(c.destination).not.toMatch(/cash/i);
  });

  it('own-account transfers and instalments come from the user’s own rules', async () => {
    const own = candidate(
      await run(
        'AC 101***215 is debited with BDT 5000 as Own Account Transfer on 23-JUL-26 11:10:25 PM Balance is BDT 401.54 Thanks.',
      ),
    );
    expect(own).toMatchObject({
      type: 'transfer',
      source: 'Main Account',
      destination: 'Own Transfer Account',
      category: 'Transfer',
      budget: null,
    });
    const dps = candidate(
      await run(
        'Dear Customer, Your A/C XXXXX700001 has been Debited by BDT 20,000.00 on 03/08/26. Available balance BDT 158.01. MTB Hotline 16219',
      ),
    );
    expect(dps).toMatchObject({
      type: 'transfer',
      source: 'Second Bank',
      destination: 'Savings Plan',
      category: 'Savings',
    });
    const other = candidate(
      await run(
        'Dear Customer, Your A/C XXXXX700001 has been Debited by BDT 8,670.00 on 03/08/26. Available balance BDT 158.01.',
      ),
    );
    expect(other.destination).toBe('Fallback');
  });

  it('an account nobody mapped is booked to the default and flagged, not guessed', async () => {
    const c = candidate(
      await run('EBL CARDS: Purchase txn BDT 740 from Chaldal. Card 555555**9999 on 03-Aug-26'),
    );
    expect(c.source).toBe('Main Account');
    expect(c.tags).toContain('needs-review');
  });

  it('with no default account, an unmapped card asks a person', async () => {
    const o = await run(
      'EBL CARDS: Purchase txn BDT 740 from Chaldal. Card 555555**9999 on 03-Aug-26',
      { policy: { ...base.policy, defaultAccount: null } },
    );
    expect(o.kind).toBe('needs_input');
    expect(o.kind === 'needs_input' && o.reason).toContain('555555**9999');
  });
});

describe('what it will not book', () => {
  it('skips what the user told it to ignore', async () => {
    const o = await run(
      'AC 820***733 is debited with BDT 5000 as CHEQUE DEPOSIT - MICR on 23-JUL-26 11:10:25 PM Balance is BDT 1.',
    );
    expect(o).toMatchObject({ kind: 'skip', code: 'ignore_rule' });
  });

  it('asks for help instead of guessing when nothing can read the message', async () => {
    const o = await run(
      'Tk 350.00 has been debited from your account ...1234 on 22-Jul-26 at 21:30. Avail Bal: Tk 5,000.00 - CITYBANK',
    );
    expect(o.kind).toBe('needs_input');
  });

  it('reads it with the model when there is one, and still applies the user’s policy', async () => {
    const o = await run(
      'Tk 350.00 has been debited from your account ...1234 on 22-Jul-26 at 21:30. Avail Bal: Tk 5,000.00 - CITYBANK',
      {
        extract: async () => ({
          type: 'withdrawal',
          amount: '350.00',
          currency: 'BDT',
          counterparty: 'Mystery Shop',
          accountRef: '...1234',
          date: '2024-05-23',
        }),
      },
    );
    const c = candidate(o);
    expect(o.kind === 'candidate' && o.parser).toBe('model');
    expect(c.date).toBe('2026-07-22'); // the message's own date, not the model's invented one
    expect(c.destination).toBe('Fallback');
    expect(c.tags).toContain('needs-review');
  });

  it('a model that is down is a failure to retry, not a lost message', async () => {
    const o = await run('Tk 350.00 has been debited from your account ...1234 on 22-Jul-26', {
      extract: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });
    expect(o.kind).toBe('failed');
  });
});

describe('templates', () => {
  const cases: [string, string, string][] = [
    [
      'ebl-card-purchase',
      'EBL CARDS: Purchase txn BDT 1660 from CAFE NORTH - GULSHAN >DH. Card 412345**0042 on 23-Jul-26 06:48:50 PM BST.',
      'CAFE NORTH - GULSHAN',
    ],
    [
      'ebl-card-payment',
      'EBL CARDS: Payment of BDT 10631.30 credited to Card 412345**0042 on 03-Aug-26 05:56:36 PM.',
      '',
    ],
    [
      'ebl-npsb',
      'EBL CARDS: NPSB Fund Transfer BDT 25000 using Card 452017**1234 on 03-Aug-26 06:36:07 PM.Your A/C 101**7215 Balance BDT 1159055.71.',
      '',
    ],
    [
      'ebl-account',
      'AC 115***611 is debited with BDT 31952.76 as Interest on Retail Loan on 23-JUL-26 11:10:25 PM Balance is BDT 401.54 Thanks.',
      '',
    ],
    [
      'mtb-account',
      'Dear Customer, Your A/C XXXXX700001 has been Debited by BDT 8,670.00 on 23/07/26. Available balance BDT 158.01.',
      '',
    ],
    [
      'mtb-card-purchase',
      'Successful MOTO transaction of BDT 543.80 from Foodpanda Bangladesh Limi by card- 4000***0099 on 24-Jul-26 at 06:41 pm.',
      'Foodpanda Bangladesh Limi',
    ],
    [
      'mtb-card-reversal',
      'Reversal transaction of BDT 17,019.52 from  DESCO by MTB card- 4000***0099 on 07-Sep-26 at 05:23 pm.',
      'DESCO',
    ],
    [
      'lankabangla-purchase',
      'You have Purchased 1,866.00 BDT from Foodpanda Bangladesh L, 128 Gulshan Avenue using LankaBangla Card 5305xxx411 on 25-07-2026 02:01 pm.',
      'Foodpanda Bangladesh L',
    ],
    [
      'lankabangla-payment',
      'Dear Cardholder BDT 11000.00 has been credited to your card# 447780*318 on 04-08-2026. Thanks for your payment.',
      '',
    ],
    [
      'prime-card-purchase',
      'You have transacted BDT 17260.08 at DESCO 8 on 29/07/2026 07:25:52 using Card# *5530. Balance: 122344.67.',
      'DESCO',
    ],
    [
      'city-card-purchase',
      'Your CARD NO: 376***402 is debited for BDT 612.00 purchased at FOODPANDA. Bal Tk. 5,772.98.',
      'FOODPANDA',
    ],
    [
      'city-card-payment',
      'Tk. 14,808.45 payment received CARD NO: 376***402 Client ID: 2300001',
      '',
    ],
    [
      'ucb-card-payment',
      'Thank you for payment BDT 20,000.00 through UCB One against your UCB Card# 4180 (Client ID # 1700001) on 10/08/26 08:40 PM',
      '',
    ],
    [
      'ucb-card-purchase',
      'UCB Card# 4180(ID#1700839) charged at FOODI EXPRESS LIMITED for BDT 8,047.00 on 16:15 28.10.26. Avl limit BDT 62900.83',
      'FOODI EXPRESS LIMITED',
    ],
    [
      'ucb-account-debit',
      'Your A/C (***2290) has been debited BDT 20,000.00. Avl Bal: BDT 507.15 @ 08:40 PM. For query: 16419',
      '',
    ],
    [
      'ucb-account-credit',
      'BDT 10,000.00 has been added to your UCB A/C ***2290 for ATM Bill Payment / FT. Avl Bal BDT 10,116.29 at 02:34 PM. For query 16419',
      '',
    ],
    [
      'card-spent-at',
      'Your EBL Visa card 412345**0042 spent Tk 1,234.50 at AGORA SUPERMARKET on 22-Jul-26 18:45. Balance: Tk 8,000.00',
      'AGORA SUPERMARKET',
    ],
    [
      'bkash-payment',
      'Payment of Tk 1,083.00 to FOODPANDA BANGLADESH LIMITED is successful. Balance Tk 4,172.12. TrxID DGU7W1012L at 30/07/2026 22:38',
      'FOODPANDA BANGLADESH LIMITED',
    ],
    [
      'bkash-recharge',
      'Recharge of Tk 50.00 to 01711000000 is successful. Balance Tk 1,200.00. TrxID ABC123 at 24/10/2026 10:00',
      'Mobile Recharge',
    ],
    [
      'bkash-refund',
      'Tk 15.00 for Payment to Acme is refunded. TrxID CGWNHE3TYPXIE49 at 26/10/2026 12:31:52pm. Balance: Tk 146.00',
      'Acme',
    ],
  ];
  it.each(cases)('%s', (id, sms, counterparty) => {
    const hit = readWithTemplates(sms);
    expect(hit?.id).toBe(id);
    expect(hit?.data.amount).toMatch(/^\d+\.\d{2}$/);
    if (counterparty) expect(hit?.data.counterparty).toBe(counterparty);
  });
  it('reads nothing from a message it does not know', () => {
    expect(
      readWithTemplates('Dear customer, your parcel has been shipped. Order total Tk 500'),
    ).toBeNull();
  });
});
