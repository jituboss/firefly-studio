import { describe, expect, it } from 'vitest';
import { matchScheduled, type LedgerRow } from '@/lib/recurring-match';

let next = 0;
const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({
  groupId: String((next += 1)),
  journalId: String(next),
  type: 'withdrawal',
  date: '2026-12-14',
  amount: '2465.000000',
  currency: 'BDT',
  description: 'Metlife premium',
  sourceId: '1',
  sourceName: 'EBL',
  destinationId: '5',
  destinationName: 'Metlife',
  recurrenceId: null,
  notes: '',
  keep: false,
  ...over,
});
const planned = (over: Partial<LedgerRow> = {}) => row({ recurrenceId: '9', ...over });

describe('matching a scheduled entry to the real payment', () => {
  it('pairs the same money, account and payee within a few days', () => {
    const real = row({ date: '2026-12-11', destinationId: '77', destinationName: 'METLIFE ALICO' });
    const { matched, doubtful } = matchScheduled([planned(), real]);
    expect(matched.map((pair) => pair.actual.groupId)).toEqual([real.groupId]);
    expect(doubtful).toHaveLength(0);
  });

  it.each([
    ['another account', { sourceId: '2' }],
    ['another payee', { destinationId: '8', destinationName: 'Foodi' }],
    ['too long apart', { date: '2026-12-01' }],
    ['another currency', { currency: 'USD' }],
    ['a different sum altogether', { amount: '10' }],
  ])('leaves %s alone', (_, over) => {
    const { matched, doubtful } = matchScheduled([planned(), row(over)]);
    expect([...matched, ...doubtful]).toHaveLength(0);
  });

  it('only reports a near amount, or an entry with something to lose', () => {
    expect(matchScheduled([planned(), row({ amount: '2600' })]).doubtful).toHaveLength(1);
    const attached = matchScheduled([planned(), row({ keep: true })]);
    expect(attached.matched).toHaveLength(0);
    expect(attached.doubtful).toHaveLength(1);
  });

  it('lets one scheduled entry absorb one payment, the closest', () => {
    const sameDay = row();
    const { matched } = matchScheduled([planned(), row({ date: '2026-12-12' }), sameDay]);
    expect(matched).toHaveLength(1);
    expect(matched[0]!.actual.groupId).toBe(sameDay.groupId);
  });

  it('does not match an entry twice, nor two generated ones together', () => {
    const done = planned({ notes: 'Matched. [matched:3]' });
    expect(matchScheduled([done, row()]).matched).toHaveLength(0);
    expect(matchScheduled([planned(), planned()]).matched).toHaveLength(0);
  });
});
