import { describe, expect, it } from 'vitest';
import { bindNoteAccount, parseNote } from '@/lib/agent/notes';
import { entrySchema, toRead } from '@/lib/agent/structured';
import { compileMappings } from '@/lib/ingest/mappings';
import { resolveAccount, runPipeline, settleTransfer } from '@/lib/ingest/pipeline';
import {
  DEFAULT_POLICY,
  type Candidate,
  type Directory,
  type Mapping,
  type TraceStep,
} from '@/lib/ingest/types';
import { PACKS } from '@/lib/ingest/packs';

/**
 * Account nicknames, transfers and the card → wallet rule. Names are made up; nothing here is
 * specific to a bank, a wallet or a person.
 */

const today = { y: 2026, m: 12, d: 9 };

const row = (pattern: string, value: Record<string, unknown>, id = pattern): Mapping => ({
  id,
  kind: 'account_ref',
  pattern,
  value,
  enabled: true,
});

const RULES: Mapping[] = [
  row('gold', { account: 'Gold Card (BDT)' }),
  row('nb', { account: 'Northbank Account' }),
  row('nb visa', {
    account: 'NB Visa (BDT)',
    currencyAccounts: { USD: 'NB Visa (USD)' },
  }),
  row('nb home loan', { account: 'NB Home Loan' }),
  row('mywallet', { account: 'MyWallet' }),
];

const directory: Directory = {
  asset: new Set(['Northbank Account', 'MyWallet', 'Cash wallet', 'Main']),
  liability: new Set(['Gold Card (BDT)', 'NB Visa (BDT)', 'NB Visa (USD)', 'NB Home Loan']),
  expense: new Set(['Fallback', 'Shwapno']),
  revenue: new Set(['Black Hole']),
  budget: new Set(),
  category: new Set(),
  card: new Set(),
};

const run = (entry: object, rules: Mapping[] = RULES) =>
  runPipeline('x', {
    mappings: compileMappings(rules),
    packs: PACKS,
    policy: { ...DEFAULT_POLICY, defaultAccount: 'Main' },
    directory,
    today,
    primaryCurrency: 'BDT',
    preRead: { ...toRead(entrySchema.parse(entry)), parser: 'agent:entry' },
  });

const book = async (entry: object, rules?: Mapping[]) => {
  const out = await run(entry, rules);
  if (out.kind !== 'candidate') throw new Error(`expected a candidate, got ${out.kind}`);
  return out;
};

describe('transfers resolve both ends', () => {
  it('a nickname on the receiving side', async () => {
    const { candidate } = await book({
      type: 'transfer',
      amount: 100,
      account: 'nb',
      payee: 'gold',
    });
    expect(candidate).toMatchObject({
      type: 'transfer',
      source: 'Northbank Account',
      destination: 'Gold Card (BDT)',
    });
  });

  it('the receiving account comes back in the directory’s own spelling', async () => {
    const { candidate } = await book({
      type: 'transfer',
      amount: 100,
      account: 'nb',
      payee: 'mywallet',
    });
    expect(candidate.destination).toBe('MyWallet');
    const plain = await book(
      { type: 'transfer', amount: 100, account: 'nb', payee: 'CASH WALLET' },
      [],
    );
    expect(plain.candidate.destination).toBe('Cash wallet');
  });

  it('never falls back to the source or a default when the receiving account is unknown', async () => {
    const out = await run({ type: 'transfer', amount: 100, account: 'nb', payee: 'nonsense' });
    expect(out.kind).toBe('needs_input');
    if (out.kind === 'needs_input') {
      expect(out.reason).toContain('nonsense');
      expect(out.partial.source).not.toBe(out.partial.destination);
    }
  });

  it('refuses a transfer from an account to itself', async () => {
    const out = await run({
      type: 'transfer',
      amount: 100,
      account: 'nb',
      payee: 'Northbank Account',
    });
    expect(out.kind).toBe('needs_input');
  });

  it('a transfer without a receiving account is not booked', async () => {
    const out = await run({ type: 'transfer', amount: 100, account: 'nb' });
    expect(out.kind).toBe('needs_input');
  });

  it('an exact account name beats a shorter nickname inside it', async () => {
    const { candidate } = await book({
      type: 'transfer',
      amount: 100,
      account: 'nb',
      payee: 'nb home loan',
    });
    expect(candidate.destination).toBe('NB Home Loan');
    expect(candidate.type).toBe('transfer');
  });
});

describe('a card moving money into an asset is a deposit', () => {
  it('card → wallet: a deposit into the wallet, with the card as the source', async () => {
    const out = await book({
      type: 'transfer',
      amount: 100,
      account: 'nb visa',
      payee: 'mywallet',
    });
    expect(out.candidate).toMatchObject({
      type: 'deposit',
      source: 'NB Visa (BDT)',
      destination: 'MyWallet',
    });
    const step = out.trace.find((t) => /booked as a deposit/.test(t.label));
    expect(step?.outcome).toBe('change');
    expect(step?.detail).toMatch(/cash advance/);
  });

  it('asset → card stays a transfer (how a card payment is recorded)', async () => {
    const { candidate } = await book({
      type: 'transfer',
      amount: 100,
      account: 'nb',
      payee: 'gold',
    });
    expect(candidate.type).toBe('transfer');
  });

  it('settleTransfer is the one rule: asset → asset and card → card are left alone', () => {
    const base: Candidate = {
      type: 'transfer',
      amount: '1',
      currency: 'BDT',
      date: '2026-12-09',
      description: 'x',
      source: 'Main',
      destination: 'MyWallet',
      category: null,
      budget: null,
      tags: [],
      accountRef: null,
      balanceAfter: null,
      externalRef: null,
    };
    const trace: TraceStep[] = [];
    expect(settleTransfer({ ...base }, directory, trace)).toBe(false);
    expect(
      settleTransfer(
        { ...base, source: 'NB Visa (BDT)', destination: 'Gold Card (BDT)' },
        directory,
        trace,
      ),
    ).toBe(false);
    const card = { ...base, source: 'NB Visa (BDT)' };
    expect(settleTransfer(card, directory, trace)).toBe(true);
    expect(card.type).toBe('deposit');
    expect(trace).toHaveLength(1);
  });
});

describe('the most specific nickname wins', () => {
  const resolve = (hint: string, currency: string, rules: Mapping[]) =>
    resolveAccount(null, hint, currency, compileMappings(rules), directory)?.name;

  it('does not depend on the order the rows were added in', () => {
    const forward = RULES;
    const backward = [...RULES].reverse();
    for (const rules of [forward, backward]) {
      expect(resolve('nb visa usd', 'USD', rules)).toBe('NB Visa (USD)');
      expect(resolve('nb visa usd', 'BDT', rules)).toBe('NB Visa (BDT)');
      expect(resolve('my nb visa card', 'BDT', rules)).toBe('NB Visa (BDT)');
      expect(resolve('nb', 'BDT', rules)).toBe('Northbank Account');
      expect(resolve('NB Home Loan', 'BDT', rules)).toBe('NB Home Loan');
    }
  });

  it('digit keys still match the tail of a masked reference', () => {
    const rules = [row('1167', { account: 'Main' }), row('nb', { account: 'Northbank Account' })];
    expect(
      resolveAccount('423800**1167', null, 'BDT', compileMappings(rules), directory)?.name,
    ).toBe('Main');
  });

  it('with no nicknames, behaviour is unchanged', () => {
    expect(resolve('cash wallet', 'BDT', [])).toBe('Cash wallet');
    expect(resolve('nonsense', 'BDT', [])).toBeUndefined();
  });
});

describe('plain notes do not drop an account', () => {
  const read = (text: string) => {
    const note = parseNote(text, today);
    if (!note) throw new Error('no note');
    return bindNoteAccount(
      note,
      (name) => !!resolveAccount(null, name, 'BDT', compileMappings(RULES), directory),
    );
  };

  it('uses the nickname the text names', async () => {
    const { read: r, unresolved } = read('bought groceries 2400 from Shwapno with gold');
    expect(unresolved).toBeNull();
    expect(r.accountHint).toBe('gold');
    expect(r.counterparty).toBe('Shwapno');
    const out = await runPipeline('x', {
      mappings: compileMappings(RULES),
      packs: PACKS,
      policy: { ...DEFAULT_POLICY, defaultAccount: 'Main' },
      directory,
      today,
      primaryCurrency: 'BDT',
      preRead: { read: r, body: 'x', parser: 'agent:note' },
    });
    if (out.kind !== 'candidate') throw new Error('expected a candidate');
    expect(out.candidate.source).toBe('Gold Card (BDT)');
  });

  it('"from <account>" is the account, not the shop', () => {
    const { read: r } = read('paid 300 from nb to Shwapno');
    expect(r.accountHint).toBe('nb');
  });

  it('something that looks like an account but is not one is flagged, not defaulted', () => {
    expect(read('bought 300 at X with unknowncard').unresolved).toBe('unknowncard');
    expect(read('paid 300 to X using nothing').unresolved).toBe('nothing');
  });

  it('a companion is not mistaken for an account', () => {
    expect(read('lunch 500 at Kimbap with John').unresolved).toBeNull();
  });
});

describe('without account nicknames nothing changes', () => {
  it('a structured withdrawal books from the named own account', async () => {
    const { candidate } = await book({ amount: 50, payee: 'Shwapno', account: 'Cash wallet' }, []);
    expect(candidate).toMatchObject({ source: 'Cash wallet', destination: 'Shwapno' });
  });
});
