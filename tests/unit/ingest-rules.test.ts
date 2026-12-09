import { describe, expect, it } from 'vitest';
import { extractSmsDate, settleDate, type Ymd } from '@/lib/ingest/dates';
import { classify, hasAmount, isMerchantReceipt, isOtp } from '@/lib/ingest/filters';
import { BD_PACK } from '@/lib/ingest/packs/bd';
import { compileMappings } from '@/lib/ingest/mappings';
import { resolveCategory } from '@/lib/ingest/categories';
import type { Directory, Mapping } from '@/lib/ingest/types';
import { normaliseAmount } from '@/lib/ingest/amount';
import { parseInbound } from '@/lib/ingest/body';
import { budgetFor, normName } from '@/lib/ingest/canon';
import { extractJson, readModelAnswer, redactForModel } from '@/lib/ingest/extract';

/** Ported from the standalone webhook's test_sms_rules.py and test_gate.py. */

const TODAY: Ymd = { y: 2026, m: 10, d: 24 };
const ymd = (y: number, m: number, d: number): Ymd => ({ y, m, d });

describe('setup test message', () => {
  it('is skipped as a test, not left for review', () => {
    const skip = classify(
      'Your card ending 1234 spent USD 12.50 at CORNER CAFE on 08-12-2026. Balance: USD 480.00 - TEST MESSAGE',
    );
    expect(skip?.code).toBe('test');
  });
});

describe('OTP detection', () => {
  it.each([
    'Do NOT share your OTP or PIN with anyone. Your bKash OTP for PAYMENT of Tk.327.00 to MyGP is 527975. Expires in 2 min.',
    '123456 is your OTP for EBL Skybanking. Valid for 3 minutes. Do not share.',
    'Your verification code is 4821',
    'Use OTP: 99231 to confirm your transaction',
    'Your Nagad one-time PIN is 7741. It expires in 2 minutes.',
  ])('catches %s', (sms) => expect(isOtp(sms)).toBe(true));

  it.each([
    'Payment of Tk 327.00 to Grameenphone Ltd-MYGP-RM44473 is successful. Balance Tk 2,084.17. TrxID DJO7GK3L1B at 24/10/2026 10:51',
    'EBL CARDS: Purchase txn BDT 5750 from RYANS COMPUTERS LIMITED 0. Card 412345**0042 on 24-OCT-26',
    'Dear Customer, Your A/C XXXXX700001 has been Debited by BDT 8,500.00 on 20/10/26',
  ])('does not flag a transaction: %s', (sms) => expect(isOtp(sms)).toBe(false));
});

describe('the date comes from the message', () => {
  it.each([
    [
      'Payment of Tk 327.00 to Grameenphone … TrxID DJO7GK3L1B at 24/10/2026 10:51',
      ymd(2026, 10, 24),
    ],
    ['Your A/C XXXXX700001 has been Debited by BDT 8,500.00 on 20/10/26', ymd(2026, 10, 20)],
    [
      'Tk 350.00 has been debited from your account ...1234 on 22-Jul-26 at 21:30.',
      ymd(2026, 7, 22),
    ],
    ['Purchase txn BDT 514 on 22-OCT-26 15:38', ymd(2026, 10, 22)],
    ['Parcel delivered Oct, 17th 2026 12:03 pm', ymd(2026, 10, 17)],
    ['Balance Tk 2,084.17 and Tk 1,00,000.00', null],
    ['Postpaid Bill Payment is successfully done to 8801717229501 with amount 327.00 BDT.', null],
    ['Debited on 23/10/26. Next due date 05/11/26', ymd(2026, 10, 23)],
    ['Txn on 10/08/26', ymd(2026, 8, 10)],
    ['Txn on 31/12/24', null],
  ])('%s', (sms, want) => expect(extractSmsDate(sms, TODAY)).toEqual(want));

  it('never lets the model invent a date', () => {
    expect(settleDate('Postpaid Bill Payment … amount 327.00 BDT.', '2024-10-26', TODAY).date).toBe(
      '2026-10-24',
    );
    expect(settleDate('Postpaid Bill Payment … amount 327.00 BDT.', '2026-10-23', TODAY).date).toBe(
      '2026-10-23',
    );
    expect(settleDate('Debited by BDT 8,500.00 on 20/10/26', '2026-08-10', TODAY).date).toBe(
      '2026-10-20',
    );
    expect(settleDate('no date here', null, TODAY).date).toBe('2026-10-24');
  });
});

describe('what is not a transaction', () => {
  it('sees amounts in every shape', () => {
    for (const s of [
      'Tk 350.00 has been debited',
      'USD9.99 from Microsoft',
      'BDT 20,000.00 on 20/10/26',
      '৳500 paid',
      '327.00 BDT',
    ]) {
      expect(hasAmount(s), s).toBe(true);
    }
    expect(hasAmount('ছুটিতে ভ্রমণ হোক ঝামেলাহীন! EBL Skybanking-এ টোল দিন')).toBe(false);
  });

  it("recognises a biller's receipt but not a ledger SMS", () => {
    expect(
      isMerchantReceipt(
        'Postpaid Bill Payment is successfully done to 8801717229501 with amount 327.00 BDT. Transaction ID is BD241026105147062201',
      ),
    ).toBe(true);
    expect(
      isMerchantReceipt(
        'Payment of Tk 327.00 to Grameenphone Ltd-MYGP-RM44473 is successful. Balance Tk 2,084.17. TrxID DJO7GK3L1B at 24/10/2026 10:51',
      ),
    ).toBe(false);
    expect(
      isMerchantReceipt(
        'EBL CARDS: Purchase txn BDT 5750 from RYANS COMPUTERS LIMITED 0. Card 412345**0042 on 24-OCT-26',
      ),
    ).toBe(false);
  });

  it("the Bangladesh pack skips bKash's own add-money credit, not a bKash payment", () => {
    const code = (text: string) => classify(text, [], [BD_PACK])?.code;
    expect(
      code('Add Money Successful. You have received Tk 10,000.00 in your bKash account. TrxID ABC'),
    ).toBe('topup_credit');
    expect(
      code('Payment of Tk 774.00 to Daraz is successful. Your bKash balance Tk 20. TrxID X'),
    ).not.toBe('topup_credit');
    expect(code('Add money successful from card 4000 51** **** 0099.')).not.toBe('topup_credit');
  });

  it('without the pack, region-specific notices are not guessed at', () => {
    expect(
      classify('Add Money Successful. You have received Tk 10,000.00 in your bKash account.')?.code,
    ).not.toBe('topup_credit');
  });

  it('names the reason', () => {
    expect(classify('123456 is your OTP for EBL Skybanking. Valid for 3 minutes.')?.code).toBe(
      'otp',
    );
    expect(
      classify(
        'Monthly bill Jul-2026 for your Credit Card# *5530 Total due: BDT 2,67,105.25 Minimum due: BDT 13,355.26. Last date of payment 27/07/2026.',
      )?.code,
    ).toBe('bill_notice');
    expect(
      classify('Welcome to VIBRANT VIP CLUB!! Your card has been successfully activated.')?.code,
    ).toBe('non_transaction');
    expect(
      classify(
        'Payment of Tk 1,015.00 is being reserved for Jamuna Future Park Limited-1-RM15480. Balance Tk 5,072.35.',
      )?.code,
    ).toBe('reserved');
    expect(
      classify('EBL CARDS: Purchase txn BDT 1660 from CRIMSON CUP. Card 412345**0042 on 23-Jul-26'),
    ).toBeNull();
  });

  it('honours a user ignore rule, and survives a broken one', () => {
    const sms = 'AC 820***733 is debited with BDT 5000 as CHEQUE DEPOSIT on 23-JUL-26';
    expect(classify(sms, [String.raw`820\*+733`])?.code).toBe('ignore_rule');
    expect(classify(sms, ['(unclosed'])).toBeNull();
  });
});

describe('amounts', () => {
  it.each([
    ['1,234.50', '1234.50'],
    ['9,99,999.99', '999999.99'],
    ['BDT 5000', '5000.00'],
    ['Tk. 350', '350.00'],
    ['17 000.00', '17000.00'],
    ['USD20', '20.00'],
    ['12.5', '12.50'],
  ])('%s → %s', (raw, want) => expect(normaliseAmount(raw)).toBe(want));
  it.each(['', 'abc', '0', '0.00', '-5', null])('rejects %s', (raw) =>
    expect(normaliseAmount(raw as string)).toBeNull(),
  );
});

const row = (
  kind: Mapping['kind'],
  pattern: string,
  value: Record<string, unknown> = {},
): Mapping => ({
  id: `${kind}:${pattern}`,
  kind,
  pattern,
  value,
  enabled: true,
});

const emptyDirectory = (categories: string[] = []): Directory => ({
  asset: new Set(),
  expense: new Set(),
  revenue: new Set(),
  liability: new Set(),
  budget: new Set(),
  category: new Set(categories),
  card: new Set(),
});

describe('categories and budgets', () => {
  const none = compileMappings([]);

  it('never invents a category: a concept with no category of yours resolves to nothing', () => {
    const choice = resolveCategory('food', false, none, emptyDirectory());
    expect(choice.name).toBeNull();
    expect(choice.why).toMatch(/add a category rule|starter categories/);
  });

  it('a category of yours bound to the concept wins', () => {
    const mine = compileMappings([row('category', 'Eating out', { concept: 'food' })]);
    expect(resolveCategory('food', false, mine, emptyDirectory(['Food'])).name).toBe('Eating out');
  });

  it('otherwise a category you already keep in Firefly is recognised by its usual names', () => {
    const choice = resolveCategory('groceries', false, none, emptyDirectory(['Supermarket']));
    expect(choice.name).toBe('Supermarket');
    expect(resolveCategory('card_payment', false, none, emptyDirectory(['Credit Card'])).name).toBe(
      'Credit Card',
    );
  });

  it('aliases of your own category land on it', () => {
    const mine = compileMappings([row('category', 'Bills', { aliases: ['utility', 'utilities'] })]);
    expect(resolveCategory('Utility', false, mine, emptyDirectory()).name).toBe('Bills');
  });

  it('text you typed is kept as written, text from a pack or model is not', () => {
    expect(resolveCategory('Interior Decoration', true, none, emptyDirectory()).name).toBe(
      'Interior Decoration',
    );
    expect(resolveCategory('Interior Decoration', false, none, emptyDirectory()).name).toBeNull();
    expect(
      resolveCategory('_Note: Category not found', false, none, emptyDirectory()).name,
    ).toBeNull();
  });

  it('lets only withdrawals have a budget, and only if the table says so', () => {
    const table = { utilities: 'Household & Utilities', 'food & dining': 'Food & Dining' };
    expect(budgetFor('Utilities', 'withdrawal', table)).toBe('Household & Utilities');
    expect(budgetFor('Food & Dining', 'deposit', table)).toBeNull();
    expect(budgetFor('Travel', 'withdrawal', table)).toBeNull();
    expect(budgetFor(null, 'withdrawal', table)).toBeNull();
  });
  it('treats spellings of one payee as one, and different payees as different', () => {
    expect(normName('FOODI EXPRESS LIMITED')).toBe('foodi');
    expect(normName('firsttrip.com')).toBe(normName('FIRSTTRIP LIMITED'));
    expect(normName('Coffee Express') === normName('Coffee World')).toBe(false);
  });
});

describe('what a phone sends', () => {
  it('reads the iPhone Shortcut shapes', () => {
    expect(parseInbound('application/json', '{"sms":"Tk 5 spent","sender":"EBL"}')).toEqual({
      text: 'Tk 5 spent',
      sender: 'EBL',
    });
    expect(parseInbound('application/json', '"Tk 5 spent"')?.text).toBe('Tk 5 spent');
    expect(parseInbound('text/plain', '  Tk 5 spent \r\n')?.text).toBe('Tk 5 spent');
  });
  it('reads the usual Android forwarder spellings', () => {
    expect(parseInbound('application/json', '{"message":"hi 5","from":"+8801"}')).toEqual({
      text: 'hi 5',
      sender: '+8801',
    });
    expect(
      parseInbound('application/x-www-form-urlencoded', 'body=Tk+5+spent&address=EBL'),
    ).toEqual({ text: 'Tk 5 spent', sender: 'EBL' });
  });
  it('refuses nothing it can use, and nothing it cannot', () => {
    expect(parseInbound('application/json', '{not json')).toBeNull();
    expect(parseInbound('application/json', '{"other":1}')).toBeNull();
    expect(parseInbound('text/plain', '   ')).toBeNull();
    expect(parseInbound('text/plain', 'x'.repeat(9000))?.text.length).toBe(4000);
  });
});

describe('talking to a model', () => {
  it('finds the JSON in a chatty reply', () => {
    expect(extractJson('Sure! ```json\n{"amount":"5"}\n```')).toEqual({ amount: '5' });
    expect(extractJson('nothing here')).toBeNull();
  });
  it('turns an answer into a reading, and a non-answer into null', () => {
    const read = readModelAnswer({
      type: 'withdrawal',
      amount: '1,250.00',
      currency: 'bdt',
      counterparty: 'AGORA',
      account_ref: '412345**0042',
    });
    expect(read).toMatchObject({
      type: 'withdrawal',
      amount: '1250.00',
      currency: 'BDT',
      counterparty: 'AGORA',
      accountRef: '412345**0042',
    });
    expect(readModelAnswer({ amount: null })).toBeNull();
    expect(readModelAnswer({ type: 'weird', amount: '5' })?.type).toBeNull();
  });
  it('sends no full card numbers, and optionally no balance', () => {
    const sms = 'Card 4123450042 spent Tk 1,250.00. Balance: Tk 8,000.00';
    const withBalance = redactForModel(sms, { keepBalance: true });
    expect(withBalance).not.toContain('4123450042');
    expect(withBalance).toContain('0042');
    expect(withBalance).toContain('8,000.00');
    expect(redactForModel(sms, { keepBalance: false })).not.toContain('8,000.00');
  });
});
