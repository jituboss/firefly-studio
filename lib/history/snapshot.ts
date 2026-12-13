import { toDecimal } from '@/lib/money';
import type { Transaction, TransactionSplit, TransactionType } from '@/server/firefly/types';

/**
 * One version of a transaction, as Studio keeps it. Firefly records edits for its own pages but
 * has no API for them, so Studio keeps what it sees: the state before and after each change it
 * makes, and the state it finds when a transaction is opened. Pure.
 */

export interface SplitSnapshot {
  journalId: string;
  type: string;
  date: string;
  amount: string;
  currency: string;
  currencyDecimals: number;
  foreignAmount: string | null;
  foreignCurrency: string | null;
  description: string;
  sourceId: string | null;
  sourceName: string | null;
  sourceType: string | null;
  destinationId: string | null;
  destinationName: string | null;
  destinationType: string | null;
  categoryName: string | null;
  budgetId: string | null;
  budgetName: string | null;
  billId: string | null;
  billName: string | null;
  tags: string[];
  notes: string | null;
  internalReference: string | null;
  externalUrl: string | null;
  reconciled: boolean;
}

export interface Snapshot {
  groupTitle: string | null;
  splits: SplitSnapshot[];
}

const amountOf = (value: string | null | undefined) =>
  value === null || value === undefined || value === '' ? null : toDecimal(value).toString();

export function snapshotOf(group: Transaction): Snapshot {
  return {
    groupTitle: group.attributes.group_title || null,
    splits: group.attributes.transactions.map((s) => ({
      journalId: String(s.transaction_journal_id),
      type: s.type,
      date: s.date,
      amount: amountOf(s.amount) ?? '0',
      currency: s.currency_code,
      currencyDecimals: s.currency_decimal_places,
      foreignAmount: amountOf(s.foreign_amount),
      foreignCurrency: s.foreign_currency_code || null,
      description: s.description,
      sourceId: s.source_id,
      sourceName: s.source_name,
      sourceType: s.source_type,
      destinationId: s.destination_id,
      destinationName: s.destination_name,
      destinationType: s.destination_type,
      categoryName: s.category_name || null,
      budgetId: s.budget_id || null,
      budgetName: s.budget_name || null,
      billId: s.bill_id || null,
      billName: s.bill_name || null,
      tags: [...(s.tags ?? [])].sort(),
      notes: s.notes || null,
      internalReference: s.internal_reference || null,
      externalUrl: s.external_url || null,
      reconciled: !!s.reconciled,
    })),
  };
}

/** Same content? Key order in a stored JSON column is not preserved, so compare field by field. */
export const sameSnapshot = (a: Snapshot, b: Snapshot): boolean => diffSnapshots(a, b).length === 0;

export interface Change {
  /** "Category", or "Split 2 · Amount". */
  label: string;
  from: string;
  to: string;
}

const FIELDS: [string, (s: SplitSnapshot) => string][] = [
  ['Type', (s) => s.type],
  ['Date', (s) => s.date.slice(0, 10)],
  ['Time', (s) => s.date.slice(11, 16)],
  ['Amount', (s) => `${s.amount} ${s.currency}`],
  ['Foreign amount', (s) => (s.foreignAmount ? `${s.foreignAmount} ${s.foreignCurrency}` : '')],
  ['Description', (s) => s.description],
  ['From', (s) => s.sourceName ?? ''],
  ['To', (s) => s.destinationName ?? ''],
  ['Category', (s) => s.categoryName ?? ''],
  ['Budget', (s) => s.budgetName ?? ''],
  ['Bill', (s) => s.billName ?? ''],
  ['Tags', (s) => [...s.tags].sort().join(', ')],
  ['Notes', (s) => s.notes ?? ''],
  ['Reference', (s) => s.internalReference ?? ''],
  ['Link', (s) => s.externalUrl ?? ''],
  ['Reconciled', (s) => (s.reconciled ? 'Yes' : 'No')],
];

export function diffSnapshots(before: Snapshot, after: Snapshot): Change[] {
  const changes: Change[] = [];
  const many = before.splits.length > 1 || after.splits.length > 1;
  const push = (label: string, from: string, to: string) => {
    if (from !== to) changes.push({ label, from, to });
  };
  push('Group title', before.groupTitle ?? '', after.groupTitle ?? '');
  const left = new Map(before.splits.map((s) => [s.journalId, s]));
  after.splits.forEach((next, i) => {
    // A split Firefly recreated has a new journal id; with one on each side it is the same one.
    const previous =
      left.get(next.journalId) ??
      (before.splits.length === 1 && after.splits.length === 1 ? before.splits[0] : undefined);
    const prefix = many ? `Split ${i + 1} · ` : '';
    if (!previous) {
      changes.push({ label: `${prefix}Added`, from: '', to: next.description });
      return;
    }
    left.delete(previous.journalId);
    for (const [label, read] of FIELDS) push(`${prefix}${label}`, read(previous), read(next));
  });
  for (const gone of left.values()) {
    changes.push({ label: 'Split removed', from: gone.description, to: '' });
  }
  return changes;
}

/**
 * The PUT that brings a transaction back to a version. Every split of the version is sent (Firefly
 * deletes the ones left out), and an empty value is sent where the version had none, so that a
 * category or note added since is cleared rather than kept.
 */
export function restorePayload(
  version: Snapshot,
  current: Snapshot,
  dropTags: ReadonlySet<string>,
): Record<string, unknown> {
  const existing = new Set(current.splits.map((s) => s.journalId));
  const single = version.splits.length === 1 && current.splits.length === 1;
  return {
    ...(version.splits.length > 1
      ? { group_title: version.groupTitle ?? version.splits[0]!.description }
      : {}),
    apply_rules: false,
    fire_webhooks: false,
    transactions: version.splits.map((s) => {
      const journalId = existing.has(s.journalId)
        ? s.journalId
        : single
          ? current.splits[0]!.journalId
          : null;
      return {
        ...(journalId ? { transaction_journal_id: journalId } : {}),
        type: s.type,
        date: s.date,
        amount: s.amount,
        currency_code: s.currency,
        foreign_amount: s.foreignAmount ?? '0',
        ...(s.foreignCurrency ? { foreign_currency_code: s.foreignCurrency } : {}),
        description: s.description,
        ...(s.sourceId ? { source_id: s.sourceId } : { source_name: s.sourceName }),
        ...(s.destinationId
          ? { destination_id: s.destinationId }
          : { destination_name: s.destinationName }),
        category_name: s.categoryName ?? '',
        ...(s.budgetId ? { budget_id: s.budgetId } : { budget_name: '' }),
        ...(s.billId ? { bill_id: s.billId } : { bill_name: '' }),
        tags: s.tags.filter((t) => !dropTags.has(t)),
        notes: s.notes ?? '',
        internal_reference: s.internalReference ?? '',
        external_url: s.externalUrl ?? '',
      };
    }),
  };
}

/** A version as the splits the edit form starts from, for "duplicate". */
export function splitsOfSnapshot(
  version: Snapshot,
  dropTags: ReadonlySet<string>,
): TransactionSplit[] {
  return version.splits.map((s) => ({
    transaction_journal_id: '',
    type: s.type as TransactionType,
    date: s.date,
    amount: s.amount,
    currency_code: s.currency,
    currency_symbol: '',
    currency_decimal_places: s.currencyDecimals,
    foreign_amount: s.foreignAmount,
    foreign_currency_code: s.foreignCurrency,
    description: s.description,
    source_id: s.sourceId,
    source_name: s.sourceName,
    source_type: s.sourceType,
    destination_id: s.destinationId,
    destination_name: s.destinationName,
    destination_type: s.destinationType,
    category_id: null,
    category_name: s.categoryName,
    budget_id: s.budgetId,
    budget_name: s.budgetName,
    bill_id: s.billId,
    bill_name: s.billName,
    tags: s.tags.filter((t) => !dropTags.has(t)),
    notes: s.notes,
    reconciled: false,
    internal_reference: s.internalReference,
    external_url: s.externalUrl,
  }));
}
