import { describe, expect, it } from 'vitest';
import { planRevision, type GroupLike, type SplitLike } from '@/lib/agent/patch-plan';

const split = (over: Partial<SplitLike> = {}): SplitLike => ({
  transaction_journal_id: '11',
  type: 'withdrawal',
  date: '2026-12-09T00:00:00+06:00',
  amount: '500.00',
  currency_code: 'BDT',
  foreign_amount: null,
  description: 'lunch',
  source_name: 'Main Account',
  destination_name: 'Kimbap',
  category_name: 'Dining',
  budget_name: null,
  tags: ['agent'],
  notes: null,
  reconciled: false,
  ...over,
});
const group = (splits: SplitLike[] = [split()]): GroupLike => ({ id: '7', title: null, splits });

const steps = (plan: ReturnType<typeof planRevision>) => {
  if (!plan.ok) throw new Error(plan.message);
  return plan.steps as { transactions: Record<string, unknown>[] }[];
};

describe('planRevision', () => {
  it('writes one PUT that names the journal and only what changed', () => {
    const plan = planRevision(group(), { amount: '450', category: 'Groceries' });
    expect(steps(plan)).toHaveLength(1);
    expect(steps(plan)[0]!.transactions).toEqual([
      { transaction_journal_id: '11', amount: '450', category_name: 'Groceries' },
    ]);
    expect(plan.ok && plan.changed).toEqual(['amount', 'category']);
  });

  it('says nothing to do when the entry already looks like that', () => {
    const plan = planRevision(group(), { amount: '500.00', payee: 'kimbap', category: 'Dining' });
    expect(plan.ok && plan.steps).toEqual([]);
  });

  it('a reconciled split is un-reconciled, changed, then reconciled again', () => {
    const plan = planRevision(group([split({ reconciled: true })]), { amount: '450' });
    const s = steps(plan);
    expect(s).toHaveLength(3);
    expect(s[0]!.transactions[0]).toMatchObject({ reconciled: false });
    expect(s[1]!.transactions[0]).toMatchObject({ amount: '450' });
    expect(s[2]!.transactions[0]).toMatchObject({ reconciled: true });
  });

  it('refuses an entry made of several parts, rather than guessing which to change', () => {
    const plan = planRevision(group([split(), split({ transaction_journal_id: '12' })]), {
      amount: '1',
    });
    expect(plan).toMatchObject({ ok: false, code: 'multi_split' });
  });

  it('puts the payee on the destination of a withdrawal and the source of a deposit', () => {
    const w = steps(planRevision(group(), { payee: 'Groceries Co' }));
    expect(w[0]!.transactions[0]).toMatchObject({ destination_name: 'Groceries Co' });
    const d = steps(
      planRevision(
        group([split({ type: 'deposit', source_name: 'Acme', destination_name: 'Main Account' })]),
        { payee: 'Other Co', account: 'Savings' },
      ),
    );
    expect(d[0]!.transactions[0]).toMatchObject({
      source_name: 'Other Co',
      destination_name: 'Savings',
    });
  });

  it('moving the entry to another own account changes the source of a withdrawal', () => {
    const s = steps(planRevision(group(), { account: 'Savings' }));
    expect(s[0]!.transactions[0]).toMatchObject({ source_name: 'Savings' });
  });

  it('a liability on the other side is booked by id, never by name', () => {
    const plan = planRevision(
      group(),
      { payee: 'Car Loan' },
      { liabilityIds: { 'car loan': '88' } },
    );
    const t = steps(plan)[0]!.transactions[0]!;
    expect(t).toMatchObject({ destination_id: '88' });
    expect(t).not.toHaveProperty('destination_name');
  });

  it('fixing the payee clears the review flag, unless tags are set explicitly', () => {
    const flagged = split({ tags: ['agent', 'needs-review'] });
    expect(
      steps(planRevision(group([flagged]), { payee: 'Groceries Co' }))[0]!.transactions[0],
    ).toMatchObject({
      tags: ['agent'],
    });
    expect(
      steps(planRevision(group([flagged]), { payee: 'Groceries Co', tags: ['x'] }))[0]!
        .transactions[0],
    ).toMatchObject({ tags: ['x'] });
  });

  it('clears a category or budget with null', () => {
    const s = steps(planRevision(group(), { category: null }));
    expect(s[0]!.transactions[0]).toMatchObject({ category_name: '' });
  });

  it('will not change the amount of an entry that carries a foreign amount', () => {
    const plan = planRevision(group([split({ foreign_amount: '4.00' })]), { amount: '1' });
    expect(plan).toMatchObject({ ok: false, code: 'not_allowed' });
  });

  it('only withdrawals, deposits and transfers can be changed', () => {
    expect(planRevision(group([split({ type: 'reconciliation' })]), { amount: '1' })).toMatchObject(
      {
        ok: false,
        code: 'not_a_transaction',
      },
    );
  });
});
