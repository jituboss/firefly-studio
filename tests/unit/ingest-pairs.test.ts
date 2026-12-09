import { describe, expect, it } from 'vitest';
import { compileMappings } from '@/lib/ingest/mappings';
import { runPipeline, type PipelineContext } from '@/lib/ingest/pipeline';
import { PACKS, classifyPair, findPair } from '@/lib/ingest/packs';
import { combineLegs, otherRole, type Leg } from '@/lib/ingest/pairs';
import {
  DEFAULT_POLICY,
  type Candidate,
  type Directory,
  type Mapping,
  type Policy,
} from '@/lib/ingest/types';

/**
 * Pairs: two messages that are one event. Names and numbers are invented; the message shapes are
 * the ones the Bangladesh pack reads.
 */

const row = (kind: Mapping['kind'], pattern: string, value: Record<string, unknown> = {}) =>
  ({ id: `${kind}-${pattern}`, kind, pattern, value, enabled: true }) as Mapping;

const directory: Directory = {
  asset: new Set(['Main Account', 'Loan Account', 'Dollar Exchange']),
  liability: new Set(['Visa (USD)']),
  expense: new Set(['Fallback', 'Loan Interest', 'Loan Principal']),
  revenue: new Set(['Black Hole']),
  budget: new Set<string>(),
  category: new Set<string>(),
  card: new Set<string>(),
};

const ctx = (policy: Partial<Policy> = {}): PipelineContext => ({
  mappings: compileMappings([
    row('account_ref', '907', { account: 'Loan Account' }),
    row('account_ref', '277', { account: 'Main Account' }),
    row('account_ref', '1167', { account: 'Visa (USD)' }),
    // a bank debit names no payee, so the user's rule names it
    row('rule', String.raw`Interest\s+on\s+Retail\s+Loan`, {
      set: { destination: 'Loan Interest' },
    }),
    row('rule', String.raw`Retail\s+Principal`, { set: { destination: 'Loan Principal' } }),
  ]),
  packs: PACKS,
  policy: { ...DEFAULT_POLICY, defaultAccount: 'Main Account', ...policy },
  directory,
  today: { y: 2026, m: 7, d: 27 },
  primaryCurrency: 'BDT',
});

const INTEREST =
  'AC 115***907 is debited with BDT 31952.76 as Interest on Retail Loan on 23-JUL-26 11:10:25 PM Balance is BDT 401.54 Thanks. EBL Helpline 16230';
const PRINCIPAL =
  'AC 115***907 is debited with BDT 18047.24 as Retail Principal on 23-JUL-26 11:10:26 PM Balance is BDT 401.54 Thanks. EBL Helpline 16230';
const USD_DEBIT =
  'AC 101***277 is debited with BDT 13894.25 as EBL Credit Card USD Payment on 26-JUL-26 01:08:25 PM Balance is BDT 1005489.23 Thanks. EBL Helpline 16230';
const USD_CREDIT =
  'EBL CARDS: Payment of USD111.78 credited to Card 423800**1167 on 26-Jul-26 01:14:38 PM. Thank You. EBL Helpline 16230';
const BDT_CREDIT =
  'EBL CARDS: Payment of BDT 10631.30 credited to Card 423800**1167 on 26-Jul-26 01:14:38 PM. Thank You.';

async function leg(text: string, id: string, policy: Partial<Policy> = {}) {
  const out = await runPipeline(text, ctx(policy));
  if (out.kind !== 'candidate') throw new Error(`${out.kind}: ${JSON.stringify(out)}`);
  return { out, candidate: out.candidate };
}

describe('which half is this message', () => {
  it('tags the two loan messages, tied by the account', async () => {
    const a = await leg(INTEREST, 'a');
    const b = await leg(PRINCIPAL, 'b');
    expect(a.out.pair).toEqual({ id: 'bd-loan-installment', role: 'interest', key: '907' });
    expect(b.out.pair).toEqual({ id: 'bd-loan-installment', role: 'principal', key: '907' });
    expect(a.out.trace.some((t) => t.stage === 'pair')).toBe(true);
  });

  it('tags the foreign-currency card payment halves with the currency as the key', async () => {
    const d = await leg(USD_DEBIT, 'd');
    const c = await leg(USD_CREDIT, 'c');
    expect(d.out.pair).toEqual({ id: 'bd-card-payment-foreign', role: 'debit', key: 'USD' });
    expect(c.out.pair).toEqual({ id: 'bd-card-payment-foreign', role: 'credit', key: 'USD' });
  });

  it('leaves an ordinary local-currency card payment alone', async () => {
    const out = await runPipeline(BDT_CREDIT, ctx());
    expect(out.kind).toBe('candidate');
    expect(out.kind === 'candidate' && out.pair).toBeFalsy();
  });

  it('knows nothing of pairs when the pack is switched off', async () => {
    const out = await runPipeline(INTEREST, { ...ctx(), packs: [] });
    expect(out.kind === 'candidate' && out.pair).toBeFalsy();
  });

  it('finds a pair by id and by role', () => {
    const pair = findPair(PACKS, 'bd-loan-installment')!;
    expect(pair.mode).toBe('split');
    expect(otherRole(pair, 'interest')).toBe('principal');
    expect(classifyPair('hello', { kind: 'purchase' }, PACKS)).toBeNull();
  });
});

describe('a loan installment becomes one transaction with two splits', () => {
  it('keeps each half as the pipeline resolved it', async () => {
    const pair = findPair(PACKS, 'bd-loan-installment')!;
    const a = await leg(INTEREST, 'a');
    const b = await leg(PRINCIPAL, 'b');
    const first: Leg = { messageId: 'a', role: 'interest', candidate: a.candidate };
    const second: Leg = { messageId: 'b', role: 'principal', candidate: b.candidate };
    const result = combineLegs(pair, first, second, { policy: ctx().policy, directory });
    if (!result.ok) throw new Error(result.reason);
    expect(result.bookings).toHaveLength(1);
    const [booking] = result.bookings;
    expect(booking!.title).toBe('Loan installment — 2026-07-23');
    expect(booking!.owners).toEqual(['a', 'b']);
    expect(booking!.splits.map((s) => [s.candidate.destination, s.candidate.amount])).toEqual([
      ['Loan Interest', '31952.76'],
      ['Loan Principal', '18047.24'],
    ]);
    expect(booking!.splits.map((s) => s.externalId)).toEqual(['capture:a', 'capture:b']);
    expect(booking!.splits.every((s) => s.candidate.source === 'Loan Account')).toBe(true);
  });

  it('refuses halves paid from different accounts', async () => {
    const pair = findPair(PACKS, 'bd-loan-installment')!;
    const a = await leg(INTEREST, 'a');
    const b = await leg(PRINCIPAL, 'b');
    const other: Candidate = { ...b.candidate, source: 'Main Account' };
    const result = combineLegs(
      pair,
      { messageId: 'a', role: 'interest', candidate: a.candidate },
      { messageId: 'b', role: 'principal', candidate: other },
      { policy: ctx().policy, directory },
    );
    expect(result.ok).toBe(false);
  });

  it('refuses halves handed over in the wrong order', async () => {
    const pair = findPair(PACKS, 'bd-loan-installment')!;
    const a = await leg(INTEREST, 'a');
    const b = await leg(PRINCIPAL, 'b');
    const result = combineLegs(
      pair,
      { messageId: 'b', role: 'principal', candidate: b.candidate },
      { messageId: 'a', role: 'interest', candidate: a.candidate },
      { policy: ctx().policy, directory },
    );
    expect(result.ok).toBe(false);
  });
});

describe('a card bill paid in another currency', () => {
  const pair = findPair(PACKS, 'bd-card-payment-foreign')!;

  async function legs(policy: Partial<Policy>) {
    const d = await leg(USD_DEBIT, 'd', policy);
    const c = await leg(USD_CREDIT, 'c', policy);
    return combineLegs(
      pair,
      { messageId: 'd', role: 'debit', candidate: d.candidate },
      { messageId: 'c', role: 'credit', candidate: c.candidate },
      { policy: ctx(policy).policy, directory },
    );
  }

  it('is one payment with a foreign amount when no exchange account is set', async () => {
    const result = await legs({});
    if (!result.ok) throw new Error(result.reason);
    expect(result.bookings).toHaveLength(1);
    const [booking] = result.bookings;
    expect(booking!.owners).toEqual(['d', 'c']);
    const c = booking!.splits[0]!.candidate;
    expect(c).toMatchObject({
      // the card is a liability, so paying it is a withdrawal
      type: 'withdrawal',
      source: 'Main Account',
      destination: 'Visa (USD)',
      amount: '13894.25',
      currency: 'BDT',
      foreignAmount: '111.78',
      foreignCurrency: 'USD',
      date: '2026-07-26',
    });
    // the payee-less debit line was flagged for review; both ends are real accounts now
    expect(c.tags).not.toContain('needs-review');
  });

  it('goes through the exchange account when one is set', async () => {
    const result = await legs({ bridgeAccount: 'Dollar Exchange' });
    if (!result.ok) throw new Error(result.reason);
    expect(result.bookings).toHaveLength(2);
    const [convert, pay] = result.bookings;
    expect(convert!.owners).toEqual(['d']);
    expect(convert!.splits[0]!.candidate).toMatchObject({
      type: 'transfer',
      source: 'Main Account',
      destination: 'Dollar Exchange',
      amount: '13894.25',
      currency: 'BDT',
      foreignAmount: '111.78',
      foreignCurrency: 'USD',
    });
    expect(pay!.owners).toEqual(['c']);
    expect(pay!.splits[0]!.candidate).toMatchObject({
      type: 'withdrawal',
      source: 'Dollar Exchange',
      destination: 'Visa (USD)',
      amount: '111.78',
      currency: 'USD',
    });
    expect(pay!.splits[0]!.externalId).toBe('capture:c');
  });

  it('ignores an exchange account that is not one of the user’s', async () => {
    const result = await legs({ bridgeAccount: 'Made Up' });
    if (!result.ok) throw new Error(result.reason);
    expect(result.bookings).toHaveLength(1);
    expect(result.trace.some((t) => /not one of your accounts/.test(t.label))).toBe(true);
  });

  it('keeps the review flag when an account is not recognised', async () => {
    const d = await leg(USD_DEBIT, 'd');
    const c = await leg(USD_CREDIT, 'c');
    const result = combineLegs(
      pair,
      { messageId: 'd', role: 'debit', candidate: d.candidate },
      { messageId: 'c', role: 'credit', candidate: c.candidate },
      { policy: ctx().policy, directory: { ...directory, liability: new Set<string>() } },
    );
    if (!result.ok) throw new Error(result.reason);
    expect(result.bookings[0]!.splits[0]!.candidate.tags).toContain('needs-review');
  });

  it('is not a currency exchange when both halves are in the same currency', async () => {
    const d = await leg(USD_DEBIT, 'd');
    const c = await leg(USD_CREDIT, 'c');
    const result = combineLegs(
      pair,
      { messageId: 'd', role: 'debit', candidate: d.candidate },
      { messageId: 'c', role: 'credit', candidate: { ...c.candidate, currency: 'BDT' } },
      { policy: ctx().policy, directory },
    );
    expect(result.ok).toBe(false);
  });
});
