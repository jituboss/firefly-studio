import { describe, expect, it } from 'vitest';
import { compileMappings } from '@/lib/ingest/mappings';
import { PACKS } from '@/lib/ingest/packs';
import { resolveAccount, runPipeline } from '@/lib/ingest/pipeline';
import { interestOf, readStatement } from '@/lib/ingest/statement';
import { DEFAULT_POLICY, type Directory } from '@/lib/ingest/types';

const PRIME =
  'Dear Valued Cardholder, your Prime Bank Credit Card **5524 monthly bill for Dec-2026 has been generated. Total due: BDT 2,08,083.25, Min Due: BDT 10,404.16. Due Date: 27/12/2026. Client ID: 2752650. For assistance, dial 16218. Thank you.';

describe('reading a card statement', () => {
  it('reads the Prime Bank notice', () => {
    expect(readStatement(PRIME)).toEqual({
      total: '208083.25',
      currency: 'BDT',
      month: 'Dec-2026',
      ref: '**5524',
    });
  });

  it.each([
    [
      "AMEX Bill Jul'26 generated. Total Due Tk 493615.02 Min Due Tk 100 CARD: 376***125",
      '493615.02',
      'BDT',
      '376***125',
    ],
    [
      'Bill for UCB Card#4291: Total Due is BDT 193391.27 Dr & USD 0.00. Min Due BDT 9000',
      '193391.27',
      'BDT',
      'Card#4291',
    ],
    [
      'Monthly bill 423800******1167 MAY2026. Total Due: USD 111.78 Min Due: USD 10',
      '111.78',
      'USD',
      '423800******1167',
    ],
    [
      'Your bill for card 498851******5707 for JUN 2026 BDT 507734.21 Min due BDT 25000',
      '507734.21',
      'BDT',
      '498851******5707',
    ],
  ])('reads %s', (text, total, currency, ref) => {
    expect(readStatement(text)).toMatchObject({ total, currency, ref });
  });

  it('reads nothing for a card in credit, or a message with no total', () => {
    expect(readStatement('Card **5524 Total Due: BDT 500.00 Cr Min Due: BDT 0')).toBeNull();
    expect(readStatement('Your eStatement is ready')).toBeNull();
  });

  it('matches the card by the number mapped under Rules', () => {
    const mappings = compileMappings([
      {
        id: '1',
        kind: 'account_ref',
        pattern: '5524',
        value: { account: 'PBL Visa (BDT)' },
        enabled: true,
      },
    ]);
    expect(resolveAccount('**5524', null, 'BDT', mappings, null)?.name).toBe('PBL Visa (BDT)');
  });
});

describe('interest on a statement', () => {
  it('is what is due beyond what is owed', () => {
    expect(interestOf('208083.25', '-205000')).toBe('3083.25');
    expect(interestOf('208083.25', '-205000.000000000000')).toBe('3083.25');
  });

  it('is nothing when Firefly already has that much or more', () => {
    expect(interestOf('208083.25', '-208083.25')).toBeNull();
    expect(interestOf('208083.25', '-250000')).toBeNull();
  });

  it('counts an overpaid card as credit, not as money owed', () => {
    expect(interestOf('100.00', '40')).toBe('140.00');
  });
});

describe('the pipeline', () => {
  const directory: Directory = {
    asset: new Set(),
    liability: new Set(['PBL Visa (BDT)']),
    expense: new Set(),
    revenue: new Set(),
    budget: new Set(),
    category: new Set(),
    card: new Set(),
  };
  const run = (cardInterest: boolean) =>
    runPipeline(PRIME, {
      mappings: compileMappings([]),
      packs: PACKS,
      policy: { ...DEFAULT_POLICY, cardInterest },
      directory,
      today: { y: 2026, m: 12, d: 13 },
      primaryCurrency: 'BDT',
    });

  it('still skips a statement, and carries it along only when the source asks', async () => {
    const off = await run(false);
    const on = await run(true);
    expect(off).toMatchObject({ kind: 'skip', code: 'bill_notice' });
    expect(off).not.toHaveProperty('statement');
    expect(on).toMatchObject({ kind: 'skip', statement: { total: '208083.25' } });
  });
});
