import { describe, expect, it } from 'vitest';
import { heardIn, proposeLesson } from '@/lib/history/learning';
import {
  diffSnapshots,
  restorePayload,
  sameSnapshot,
  snapshotOf,
  splitsOfSnapshot,
  type Snapshot,
  type SplitSnapshot,
} from '@/lib/history/snapshot';
import { withoutTags } from '@/lib/hygiene';
import { compileMappings, duplicateOf } from '@/lib/ingest/mappings';
import { runPipeline } from '@/lib/ingest/pipeline';
import { DEFAULT_POLICY, type Mapping } from '@/lib/ingest/types';
import type { Transaction } from '@/server/firefly/types';

const split = (over: Partial<SplitSnapshot> = {}): SplitSnapshot => ({
  journalId: '10',
  type: 'withdrawal',
  date: '2026-12-01T12:00:00+06:00',
  amount: '500',
  currency: 'BDT',
  currencyDecimals: 2,
  foreignAmount: null,
  foreignCurrency: null,
  description: 'Payment [merchant: CORNER TRADERS 42]',
  sourceId: '1',
  sourceName: 'Main Account',
  sourceType: 'Asset account',
  destinationId: '2',
  destinationName: 'Fallback',
  destinationType: 'Expense account',
  categoryName: null,
  budgetId: null,
  budgetName: null,
  billId: null,
  billName: null,
  tags: ['AI', 'needs-review'],
  notes: null,
  internalReference: null,
  externalUrl: null,
  reconciled: false,
  ...over,
});
const snap = (...splits: SplitSnapshot[]): Snapshot => ({ groupTitle: null, splits });

const flagged = snap(split());
const corrected = snap(
  split({
    destinationId: '3',
    destinationName: 'Corner Shop',
    categoryName: 'Groceries',
    tags: ['AI'],
  }),
);
const options = {
  reviewTags: new Set(['needs-review']),
  placeholders: ['Fallback', 'Cash account'],
};
const alias = (pattern: string, value: Record<string, unknown>, enabled = true): Mapping => ({
  id: pattern,
  kind: 'payee_alias',
  pattern,
  value,
  enabled,
});

describe('snapshots', () => {
  it('reads a Firefly group, normalising amounts, empties and tag order', () => {
    const group = {
      id: '7',
      attributes: {
        group_title: '',
        transactions: [
          {
            transaction_journal_id: 10,
            type: 'withdrawal',
            date: '2026-12-01T12:00:00+06:00',
            amount: '500.000000000000',
            currency_code: 'BDT',
            currency_decimal_places: 2,
            description: 'x',
            category_name: '',
            tags: ['b', 'a'],
          },
        ],
      },
    } as unknown as Transaction;
    const s = snapshotOf(group);
    expect(s.groupTitle).toBeNull();
    expect(s.splits[0]).toMatchObject({
      journalId: '10',
      amount: '500',
      categoryName: null,
      tags: ['a', 'b'],
    });
  });

  it('treats a round trip through a JSON column as the same version', () => {
    const shuffled = JSON.parse(
      JSON.stringify(flagged, Object.keys({ ...flagged, ...split() }).sort()),
    ) as Snapshot;
    expect(sameSnapshot(flagged, shuffled)).toBe(true);
  });

  it('names what changed', () => {
    expect(diffSnapshots(flagged, corrected)).toEqual([
      { label: 'To', from: 'Fallback', to: 'Corner Shop' },
      { label: 'Category', from: '', to: 'Groceries' },
      { label: 'Tags', from: 'AI, needs-review', to: 'AI' },
    ]);
  });

  it('reports added and removed splits', () => {
    const two = snap(split(), split({ journalId: '11', description: 'Second' }));
    expect(diffSnapshots(flagged, two).map((c) => c.label)).toContain('Split 2 · Added');
    expect(diffSnapshots(two, flagged).map((c) => c.label)).toContain('Split removed');
  });
});

describe('restore and duplicate', () => {
  const review = new Set(['needs-review']);

  it('clears what was added since, keeps journal ids and never restores the review flag', () => {
    const body = restorePayload(flagged, corrected, review) as {
      transactions: Record<string, unknown>[];
    };
    expect(body.transactions[0]).toMatchObject({
      transaction_journal_id: '10',
      destination_id: '2',
      category_name: '',
      budget_name: '',
      notes: '',
      tags: ['AI'],
    });
    expect(body.transactions[0]).not.toHaveProperty('reconciled');
  });

  it('sends every split of the version, with a title, and no id for a split that is gone', () => {
    const two = snap(split(), split({ journalId: '11', description: 'Second' }));
    const body = restorePayload(two, flagged, review) as {
      group_title: string;
      transactions: Record<string, unknown>[];
    };
    expect(body.group_title).toBeTruthy();
    expect(body.transactions).toHaveLength(2);
    expect(body.transactions[1]).not.toHaveProperty('transaction_journal_id');
  });

  it('starts a copy with no journal id, unreconciled and unflagged', () => {
    const [copy] = splitsOfSnapshot(snap(split({ reconciled: true })), review);
    expect(copy).toMatchObject({ transaction_journal_id: '', reconciled: false, tags: ['AI'] });
  });

  it('removes renamed review tags too', () => {
    expect(withoutTags(['a', 'check-me'], new Set(['needs-review', 'check-me']))).toEqual(['a']);
  });
});

describe('learning from a correction', () => {
  it('learns the merchant name the message used', () => {
    expect(proposeLesson(flagged, corrected, [], options)).toEqual({
      pattern: 'CORNER TRADERS 42',
      value: { name: 'Corner Shop', category: 'Groceries', exact: true, learned: true },
    });
  });

  it('stays silent when an existing alias already speaks for the name, even a disabled one', () => {
    const exact = alias('corner traders 42', { name: 'Other', exact: true });
    const regex = alias('corner\\s+traders', { name: 'Other' }, false);
    expect(proposeLesson(flagged, corrected, [exact], options)).toBeNull();
    expect(proposeLesson(flagged, corrected, [regex], options)).toBeNull();
  });

  it.each([
    ['it was not flagged', snap(split({ tags: [] })), corrected],
    ['the payee is still the catch-all', flagged, snap(split({ categoryName: 'Groceries' }))],
    ['it is a split', flagged, snap(split(), split({ journalId: '11' }))],
    ['it is a transfer', flagged, snap(split({ type: 'transfer', destinationName: 'Savings' }))],
    [
      'there is no message name and the payee changed',
      snap(split({ description: 'Payment', destinationName: 'Daraz' })),
      snap(split({ destinationName: 'Foodi', categoryName: 'Food' })),
    ],
  ])('learns nothing when %s', (_, before, after) => {
    expect(proposeLesson(before, after, [], options)).toBeNull();
  });

  it('remembers a category correction on a real payee', () => {
    const before = snap(split({ description: 'Payment', destinationName: 'Daraz' }));
    const after = snap(split({ destinationName: 'Daraz', categoryName: 'Shopping' }));
    expect(proposeLesson(before, after, [], options)?.pattern).toBe('Daraz');
  });

  it('uses the recorded name when the description has no marker', () => {
    const before = snap(split({ description: 'ZED TRADERS 42' }));
    expect(proposeLesson(before, corrected, [], options)).toBeNull();
    expect(
      proposeLesson(before, corrected, [], { ...options, heard: 'ZED TRADERS 42' })?.pattern,
    ).toBe('ZED TRADERS 42');
  });

  it.each(['POS', 'Payment', 'ab', '4321'])('never hangs a rule on “%s”', (heard) => {
    expect(proposeLesson(flagged, corrected, [], { ...options, heard })).toBeNull();
  });

  it('accepts a wallet number as a name', () => {
    expect(
      proposeLesson(flagged, corrected, [], { ...options, heard: '01712345678' })?.pattern,
    ).toBe('01712345678');
  });

  describe('a second correction', () => {
    const rule = alias('CORNER TRADERS 42', { name: 'Corner Shop', exact: true, learned: true });
    const again = snap(
      split({ destinationName: 'Corner Store', categoryName: 'Groceries', tags: ['AI'] }),
    );

    it('puts right a rule learned here', () => {
      expect(proposeLesson(corrected, again, [rule], options)).toMatchObject({
        replaces: rule.id,
        value: { name: 'Corner Store' },
      });
    });

    it('never touches a rule the owner wrote, or one they switched off', () => {
      const written = alias(rule.pattern, { name: 'Corner Shop', exact: true });
      const off = { ...rule, enabled: false };
      expect(proposeLesson(corrected, again, [written], options)).toBeNull();
      expect(proposeLesson(corrected, again, [off], options)).toBeNull();
    });

    it('leaves the rule alone for an edit to something else', () => {
      const noted = snap({ ...corrected.splits[0]!, notes: 'lunch' });
      expect(proposeLesson(corrected, noted, [rule], options)).toBeNull();
    });
  });

  it('reads the heard name from what the pipeline really records', async () => {
    const run = (counterparty: string, mappings: Mapping[]) =>
      runPipeline('note', {
        mappings: compileMappings(mappings),
        packs: [],
        policy: { ...DEFAULT_POLICY, defaultAccount: 'Main Account', unknownPayee: 'review' },
        directory: {
          asset: new Set(['Main Account']),
          liability: new Set(),
          expense: new Set(['Fallback']),
          revenue: new Set(),
          budget: new Set(),
          category: new Set(['Groceries']),
          card: new Set(),
        },
        today: { y: 2026, m: 12, d: 1 },
        primaryCurrency: 'BDT',
        preRead: {
          read: { amount: '500', type: 'withdrawal', counterparty, description: counterparty },
          body: `paid ${counterparty}`,
          parser: 'test',
        },
      });
    const before = await run('CORNER TRADERS 42', []);
    if (before.kind !== 'candidate') throw new Error(before.kind);
    expect(before.candidate.destination).toBe('Fallback');
    const heard = heardIn(before.trace);
    expect(heard).toBe('CORNER TRADERS 42');

    // Next time, with the lesson: booked to the right payee and not flagged.
    const lesson = proposeLesson(flagged, corrected, [], { ...options, heard })!;
    const after = await run('CORNER TRADERS 42', [alias(lesson.pattern, lesson.value)]);
    if (after.kind !== 'candidate') throw new Error(after.kind);
    expect(after.candidate).toMatchObject({ destination: 'Corner Shop', category: 'Groceries' });
    expect(after.candidate.tags).not.toContain('needs-review');
  });

  it('books the next such message correctly, and leaves other merchants alone', async () => {
    const lesson = proposeLesson(flagged, corrected, [], options)!;
    const mappings = compileMappings([
      alias('sea\\s*view', { name: 'Sea View Resort' }),
      alias(lesson.pattern, lesson.value),
    ]);
    const run = async (counterparty: string) => {
      const outcome = await runPipeline('note', {
        mappings,
        packs: [],
        policy: { ...DEFAULT_POLICY, defaultAccount: 'Main Account' },
        directory: null,
        today: { y: 2026, m: 12, d: 1 },
        primaryCurrency: 'BDT',
        preRead: {
          read: { amount: '500', type: 'withdrawal', counterparty },
          body: `paid ${counterparty}`,
          parser: 'test',
        },
      });
      if (outcome.kind !== 'candidate') throw new Error(outcome.kind);
      return outcome.candidate;
    };
    expect(await run('CORNER TRADERS 42')).toMatchObject({
      destination: 'Corner Shop',
      category: 'Groceries',
    });
    expect(await run('SEA VIEW INN')).toMatchObject({ destination: 'Sea View Resort' });
    expect((await run('CORNER TRADERS 99')).destination).not.toBe('Corner Shop');
  });
});

describe('duplicate rules', () => {
  const rows = [
    alias('Corner Traders', { name: 'Corner Shop' }),
    { id: 'r1', kind: 'rule' as const, pattern: 'debit', value: { when: { amount: '10.00' } } },
  ];

  it('is the same kind and pattern, whatever the case', () => {
    expect(duplicateOf(rows, 'payee_alias', ' corner traders ', { name: 'Other' })).toBeTruthy();
    expect(duplicateOf(rows, 'keyword', 'Corner Traders', {})).toBeNull();
    expect(duplicateOf(rows, 'payee_alias', 'Corner Traders', {}, rows[0]!.id)).toBeNull();
  });

  it('lets booking rules share a pattern when their conditions differ', () => {
    expect(duplicateOf(rows, 'rule', 'debit', { when: { amount: '10.00' } })).toBe('r1');
    expect(duplicateOf(rows, 'rule', 'debit', { when: { amount: '20.00' } })).toBeNull();
  });
});
