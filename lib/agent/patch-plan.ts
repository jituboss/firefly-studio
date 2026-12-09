import { withoutReviewTag } from '@/lib/hygiene';
import type { ErrorCode } from './envelope';

/**
 * Turning "change this entry" into the writes Firefly needs. Pure, so the awkward cases —
 * reconciled splits, several splits, a liability on the other side — are tested without a server.
 *
 * Two Firefly behaviours decide the shape (the same ones `review-actions.ts` is built around):
 *   - A PUT's `transactions` array REPLACES the group: every split is listed, the untouched ones
 *     as bare `{ transaction_journal_id }`, or Firefly deletes them.
 *   - A reconciled split cannot be changed cleanly: un-reconcile it, change it, reconcile it again.
 */

export interface SplitLike {
  transaction_journal_id: string;
  type: string;
  date: string;
  amount: string;
  currency_code: string;
  foreign_amount: string | null;
  description: string;
  source_name: string | null;
  destination_name: string | null;
  category_name: string | null;
  budget_name: string | null;
  tags: string[] | null;
  notes: string | null;
  reconciled: boolean;
}

export interface Revision {
  amount?: string;
  date?: string;
  description?: string;
  /** The other side: shop (withdrawal), payer (deposit), receiving account (transfer). */
  payee?: string;
  /** The user's own account the money moved through. */
  account?: string;
  category?: string | null;
  budget?: string | null;
  tags?: string[];
  note?: string;
}

export interface GroupLike {
  id: string;
  title: string | null;
  splits: SplitLike[];
}

export type Plan =
  | { ok: true; steps: Record<string, unknown>[]; changed: string[] }
  | { ok: false; code: ErrorCode; message: string };

/** Ids for liability names: a withdrawal to one must be booked by id, or Firefly makes a new payee. */
export type LiabilityIds = Readonly<Record<string, string>>;

const lower = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();

export function planRevision(
  group: GroupLike,
  change: Revision,
  opts: { liabilityIds?: LiabilityIds } = {},
): Plan {
  const split = group.splits[0];
  if (!split) return { ok: false, code: 'not_found', message: 'That transaction has no splits.' };
  if (group.splits.length > 1) {
    return {
      ok: false,
      code: 'multi_split',
      message:
        'That entry is made of several parts (a split or a paired payment). Change it in Firefly Studio instead.',
    };
  }
  if (!['withdrawal', 'deposit', 'transfer'].includes(split.type)) {
    return {
      ok: false,
      code: 'not_a_transaction',
      message: 'Only withdrawals, deposits and transfers can be changed.',
    };
  }
  if (split.foreign_amount && change.amount !== undefined) {
    return {
      ok: false,
      code: 'not_allowed',
      message:
        'That entry has a foreign amount, so changing the amount would leave the two out of step. Undo it and record it again.',
    };
  }

  const patch: Record<string, unknown> = {};
  const changed: string[] = [];
  const set = (field: string, key: string, value: unknown, before: unknown) => {
    if (JSON.stringify(value) === JSON.stringify(before)) return;
    patch[key] = value;
    changed.push(field);
  };

  if (change.amount !== undefined) set('amount', 'amount', change.amount, split.amount);
  if (change.date !== undefined) set('date', 'date', change.date, split.date.slice(0, 10));
  if (change.description !== undefined)
    set('description', 'description', change.description, split.description);
  if (change.note !== undefined) set('note', 'notes', change.note, split.notes ?? '');
  if (change.category !== undefined)
    set('category', 'category_name', change.category ?? '', split.category_name ?? '');
  if (change.budget !== undefined)
    set('budget', 'budget_name', change.budget ?? '', split.budget_name ?? '');

  // Which side is which depends on the type.
  const ownKey = split.type === 'deposit' ? 'destination' : 'source';
  const otherKey = split.type === 'deposit' ? 'source' : 'destination';
  const side = (key: 'source' | 'destination', name: string) => {
    const id = opts.liabilityIds?.[lower(name)];
    const before = key === 'source' ? split.source_name : split.destination_name;
    if (lower(before) === lower(name)) return;
    if (id) patch[`${key}_id`] = id;
    else patch[`${key}_name`] = name;
  };
  if (change.account !== undefined && lower(change.account) !== lower(split[`${ownKey}_name`])) {
    side(ownKey, change.account);
    changed.push('account');
  }
  if (change.payee !== undefined && lower(change.payee) !== lower(split[`${otherKey}_name`])) {
    side(otherKey, change.payee);
    changed.push('payee');
  }

  // Tags: what the caller says, else the review flag comes off when the payee or account was fixed.
  if (change.tags !== undefined) {
    set('tags', 'tags', change.tags, split.tags ?? []);
  } else if (changed.includes('payee') || changed.includes('account')) {
    const cleaned = withoutReviewTag(split.tags);
    if (cleaned.length !== (split.tags ?? []).length) {
      patch.tags = cleaned;
      changed.push('review flag');
    }
  }

  if (changed.length === 0) return { ok: true, steps: [], changed: [] };

  const title = { group_title: group.title ?? 'Transaction' };
  const body = (extra: Record<string, unknown>) => ({
    ...(group.splits.length > 1 ? title : {}),
    apply_rules: false,
    fire_webhooks: false,
    transactions: [{ transaction_journal_id: split.transaction_journal_id, ...extra }],
  });

  const steps = split.reconciled
    ? [body({ reconciled: false }), body(patch), body({ reconciled: true })]
    : [body(patch)];
  return { ok: true, steps, changed };
}
