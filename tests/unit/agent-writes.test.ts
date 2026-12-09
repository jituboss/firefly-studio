import { describe, expect, it } from 'vitest';
import { plugPlan } from '@/lib/agent/adjust-plan';
import { matchDuplicate, type LedgerRow } from '@/lib/agent/dedupe';
import { agentSettingsOf, hasScope } from '@/lib/agent/scopes';
import { schemas, TOOLS, TOOL_NAMES } from '@/lib/agent/tools';

describe('plug adjust: direction', () => {
  it('asset: a higher stated balance is a deposit, a lower one a withdrawal', () => {
    const up = plugPlan({ kind: 'asset', book: '100.00', stated: '130.50' });
    expect(up).toEqual({
      ok: true,
      plan: expect.objectContaining({
        direction: 'up',
        type: 'deposit',
        amount: '30.50',
        target: '130.50',
      }),
    });
    const down = plugPlan({ kind: 'asset', book: '100.00', stated: '40' });
    expect(down).toEqual({
      ok: true,
      plan: expect.objectContaining({ direction: 'down', type: 'withdrawal', amount: '60.00' }),
    });
  });

  it('asset: nothing to do when the balance already matches', () => {
    expect(plugPlan({ kind: 'asset', book: '100.00', stated: '100' })).toEqual({
      ok: true,
      plan: null,
    });
    expect(plugPlan({ kind: 'asset', book: '100.004', stated: '100' })).toEqual({
      ok: true,
      plan: null,
    });
  });

  it('asset: an overdrawn ledger balance goes up to a positive statement', () => {
    const r = plugPlan({ kind: 'asset', book: '-20.00', stated: '15' });
    expect(r).toEqual({
      ok: true,
      plan: expect.objectContaining({ type: 'deposit', amount: '35.00' }),
    });
  });

  it('liability: the stated number is what is owed; owing more is a withdrawal', () => {
    // Firefly books −1000 (owes 1000); the statement says 1200 is owed → balance goes down.
    const more = plugPlan({ kind: 'liability', book: '-1000.00', stated: '1200' });
    expect(more).toEqual({
      ok: true,
      plan: expect.objectContaining({
        direction: 'down',
        type: 'withdrawal',
        amount: '200.00',
        target: '-1200.00',
        owedBefore: '1000.00',
        owedAfter: '1200.00',
      }),
    });
  });

  it('liability: owing less is a deposit, and paying it off is too', () => {
    const less = plugPlan({ kind: 'liability', book: '-1000.00', stated: '750' });
    expect(less).toEqual({
      ok: true,
      plan: expect.objectContaining({
        direction: 'up',
        type: 'deposit',
        amount: '250.00',
        owedAfter: '750.00',
      }),
    });
    const cleared = plugPlan({ kind: 'liability', book: '-1000.00', stated: '0' });
    expect(cleared).toEqual({
      ok: true,
      plan: expect.objectContaining({ type: 'deposit', amount: '1000.00', owedAfter: '0.00' }),
    });
  });

  it('liability: a negative stated number is refused, not guessed at', () => {
    const r = plugPlan({ kind: 'liability', book: '-1000.00', stated: '-500' });
    expect(r.ok).toBe(false);
  });

  it('liability: a card in credit (positive book) owes nothing before', () => {
    const r = plugPlan({ kind: 'liability', book: '25.00', stated: '100' });
    expect(r).toEqual({
      ok: true,
      plan: expect.objectContaining({ type: 'withdrawal', amount: '125.00', owedBefore: '0.00' }),
    });
  });

  it('respects the currency’s decimals', () => {
    const r = plugPlan({ kind: 'asset', book: '10', stated: '12.345', decimals: 3 });
    expect(r).toEqual({ ok: true, plan: expect.objectContaining({ amount: '2.345' }) });
  });
});

describe('plug adjust: settings', () => {
  it('defaults to reconcile, with the category “Reconciliation”', () => {
    const s = agentSettingsOf({});
    expect(s.adjustMode).toBe('reconcile');
    expect(s.adjustUpSource).toBeNull();
    expect(s.adjustDownDestination).toBeNull();
    expect(s.adjustCategory).toBe('Reconciliation');
  });

  it('keeps plug mode and the two account names, trimmed', () => {
    const s = agentSettingsOf({
      adjustMode: 'plug',
      adjustUpSource: '  Other income ',
      adjustDownDestination: 'Adjustments',
      adjustCategory: 'Fixes',
    });
    expect(s).toMatchObject({
      adjustMode: 'plug',
      adjustUpSource: 'Other income',
      adjustDownDestination: 'Adjustments',
      adjustCategory: 'Fixes',
    });
  });

  it('an unknown mode falls back to reconcile; blank names become null', () => {
    const s = agentSettingsOf({ adjustMode: 'banana', adjustUpSource: '   ' });
    expect(s.adjustMode).toBe('reconcile');
    expect(s.adjustUpSource).toBeNull();
  });
});

describe('duplicates', () => {
  const row = (
    id: string,
    amount: string,
    description: string,
    source = 'Wallet',
    destination = 'Cafe',
  ): LedgerRow => ({
    id,
    amount,
    description,
    source_name: source,
    destination_name: destination,
  });
  const entry = (
    over: Partial<{
      amount: string;
      description: string;
      source: string | null;
      destination: string | null;
    }> = {},
  ) => ({
    amount: '12.50',
    description: 'Lunch at Cafe',
    source: 'Wallet',
    destination: 'Cafe',
    ...over,
  });

  it('matches the same amount with the same description, ignoring case and punctuation', () => {
    const hit = matchDuplicate(
      [row('1', '12.500000', 'lunch at cafe!')],
      entry({ source: null, destination: null }),
    );
    expect(hit?.row.id).toBe('1');
    expect(hit?.why).toMatch(/description/);
  });

  it('matches the same amount between the same accounts when the words differ', () => {
    const hit = matchDuplicate([row('1', '12.50', 'POS 4412')], entry());
    expect(hit?.why).toMatch(/accounts/);
  });

  it('does not match a different amount, or different words and accounts', () => {
    expect(matchDuplicate([row('1', '12.51', 'Lunch at Cafe')], entry())).toBeNull();
    expect(matchDuplicate([row('1', '12.50', 'Taxi', 'Bank', 'Uber')], entry())).toBeNull();
  });

  it('each ledger row is matched once, so a second identical payment is not lost', () => {
    const rows = [row('1', '12.50', 'Lunch at Cafe')];
    const claimed = new Set<string>();
    const first = matchDuplicate(rows, entry(), claimed);
    expect(first).not.toBeNull();
    claimed.add(first!.row.id);
    expect(matchDuplicate(rows, entry(), claimed)).toBeNull();
  });

  it('two booked payments absorb two identical rows, and a third is new', () => {
    const rows = [row('1', '12.50', 'Lunch at Cafe'), row('2', '12.50', 'Lunch at Cafe')];
    const claimed = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const hit = matchDuplicate(rows, entry(), claimed);
      expect(hit).not.toBeNull();
      claimed.add(hit!.row.id);
    }
    expect(matchDuplicate(rows, entry(), claimed)).toBeNull();
  });
});

describe('record_many and adjust: registry', () => {
  it('record_many is one tool in the registry, needing capture, and mutating', () => {
    expect(TOOL_NAMES).toContain('record_many');
    const def = TOOLS.find((t) => t.name === 'record_many')!;
    expect(def).toMatchObject({ scope: 'capture', mutates: true, get: false });
    expect(hasScope({ scopes: ['capture'] }, 'capture')).toBe(true);
    expect(hasScope({ scopes: ['read', 'entries'] }, def.scope)).toBe(false);
  });

  it('adjust stays behind its own scope', () => {
    const def = TOOLS.find((t) => t.name === 'adjust')!;
    expect(def.scope).toBe('adjust');
    expect(hasScope({ scopes: ['capture'] }, def.scope)).toBe(false);
  });

  it('record_many takes 1 to 50 entries, skips existing by default, and rejects extras', () => {
    const schema = schemas.record_many;
    const one = { amount: '5', description: 'Tea' };
    expect(schema.safeParse({ entries: [] }).success).toBe(false);
    expect(schema.safeParse({ entries: Array.from({ length: 51 }, () => one) }).success).toBe(
      false,
    );
    const parsed = schema.safeParse({ entries: [one] });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.skip_existing).toBe(true);
  });
});
