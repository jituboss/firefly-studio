'use server';

import { revalidatePath } from 'next/cache';
import { fireflyWrite, FireflyRequestError } from './api';
import { getTransaction, searchTransactions } from './queries';
import { requireSession } from '@/server/auth/session';
import { learnFromCorrection, tracked } from '@/server/transaction-history';
import { withoutReviewTag } from '@/lib/hygiene';
import type { Transaction } from './types';

/**
 * Review inbox + payee merge — the write side of /transactions/review and /accounts/hygiene.
 *
 * Two Firefly behaviours this depends on, both learned the hard way (see category-actions.ts and PROJECT_PLAN §18.2):
 *
 *  - A PUT's `transactions` array REPLACES the group: every split must be listed, the untouched ones as bare
 *    `{ transaction_journal_id }`, or Firefly deletes them.
 *  - A RECONCILED split cannot have its accounts changed cleanly. Un-reconcile it, change it, reconcile it again.
 *    Money never moves when only the expense side changes, so the other account's balance is untouched.
 */

export interface ReviewState {
  error?: string;
  ok?: boolean;
  notice?: string;
}

type Patch = { destination_name?: string; category_name?: string; tags?: string[] };

/** Apply `patch` to the splits of one group that pass `pick`, keeping every other split as it is. */
async function patchGroup(
  group: Transaction,
  pick: (split: Transaction['attributes']['transactions'][number]) => boolean,
  patch: (split: Transaction['attributes']['transactions'][number]) => Patch,
): Promise<void> {
  const splits = group.attributes.transactions;
  const groupTitle =
    splits.length > 1 ? { group_title: group.attributes.group_title ?? 'Split transaction' } : {};
  const touched = splits.filter(pick);
  const wasReconciled = touched.filter((split) => split.reconciled);

  const body = (extra: (s: (typeof splits)[number]) => Record<string, unknown>) => ({
    ...groupTitle,
    apply_rules: false,
    fire_webhooks: false,
    transactions: splits.map((s) => ({
      transaction_journal_id: s.transaction_journal_id,
      ...extra(s),
    })),
  });

  if (wasReconciled.length > 0) {
    await fireflyWrite(`/v1/transactions/${group.id}`, 'PUT', {
      ...body((s) => (s.reconciled && pick(s) ? { reconciled: false } : {})),
    });
  }
  await fireflyWrite(`/v1/transactions/${group.id}`, 'PUT', {
    ...body((s) => (pick(s) ? patch(s) : {})),
  });
  if (wasReconciled.length > 0) {
    await fireflyWrite(`/v1/transactions/${group.id}`, 'PUT', {
      ...body((s) => (s.reconciled && pick(s) ? { reconciled: true } : {})),
    });
  }
}

/** Set the payee (destination account) on the selected groups and clear their `needs-review` tag. */
export async function bulkSetPayeeAction(
  _prev: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  const payee = String(formData.get('destination_name') ?? '').trim();
  const ids = formData.getAll('ids').map(String).filter(Boolean);
  if (!payee) return { error: 'Pick or type a payee.' };
  if (ids.length === 0) return { error: 'Select at least one transaction.' };

  const session = await requireSession();
  let learned = 0;
  try {
    for (const id of ids) {
      const { data } = await getTransaction(id);
      const { before, after } = await tracked(
        { userId: session.user.id, groupId: id, action: 'reviewed' },
        () =>
          patchGroup(
            data,
            (split) => split.type === 'withdrawal',
            (split) => ({ destination_name: payee, tags: withoutReviewTag(split.tags) }),
          ),
      );
      if (await learnFromCorrection(session.user.id, id, before, after)) learned += 1;
    }
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }
  revalidatePath('/transactions/review');
  revalidatePath('/transactions');
  return {
    ok: true,
    ...(learned
      ? { notice: `Studio learned ${learned} payee rule${learned === 1 ? '' : 's'}.` }
      : {}),
  };
}

/** "These look right": drop the `needs-review` tag from the selected groups. */
export async function markReviewedAction(
  _prev: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  const ids = formData.getAll('ids').map(String).filter(Boolean);
  if (ids.length === 0) return { error: 'Select at least one transaction.' };
  const session = await requireSession();
  try {
    for (const id of ids) {
      const { data } = await getTransaction(id);
      await tracked({ userId: session.user.id, groupId: id, action: 'reviewed' }, () =>
        patchGroup(
          data,
          () => true,
          (split) => ({ tags: withoutReviewTag(split.tags) }),
        ),
      );
    }
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }
  revalidatePath('/transactions/review');
  return { ok: true };
}

/**
 * Merge a duplicate payee into another: every withdrawal to `sourceName` is re-pointed at `targetName`, then the
 * source account is deleted — but only if it ended up empty. Re-reads page 1 each time (the list shrinks under
 * the cursor, same reasoning as mergeCategoryAction).
 */
export async function mergePayeeAction(
  _prev: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  const sourceId = String(formData.get('sourceId') ?? '');
  const sourceName = String(formData.get('sourceName') ?? '').trim();
  const targetName = String(formData.get('targetName') ?? '').trim();
  if (!sourceId || !sourceName || !targetName) return { error: 'Pick the account to keep.' };
  if (sourceName.toLowerCase() === targetName.toLowerCase())
    return { error: 'That is the same account.' };

  let moved = 0;
  try {
    for (let guard = 0; guard < 200; guard += 1) {
      const page = await searchTransactions(
        `destination_account_is:"${sourceName.replace(/"/g, '')}"`,
        1,
      );
      const groups = page.data.filter((g) =>
        g.attributes.transactions.some((s) => s.destination_name === sourceName),
      );
      if (groups.length === 0) break;
      for (const group of groups) {
        await patchGroup(
          group,
          (split) => split.destination_name === sourceName && split.type === 'withdrawal',
          () => ({ destination_name: targetName }),
        );
        moved += 1;
      }
    }
    const left = await searchTransactions(
      `destination_account_is:"${sourceName.replace(/"/g, '')}"`,
      1,
    );
    if (left.data.length > 0) {
      return {
        error: `${left.data.length} transaction(s) still use ${sourceName} (deposits or transfers?), so it was kept. ${moved} moved to ${targetName}.`,
      };
    }
    await fireflyWrite(`/v1/accounts/${sourceId}`, 'DELETE');
  } catch (error) {
    if (error instanceof FireflyRequestError) {
      return {
        error: `${error.message} ${moved} moved to ${targetName}; ${sourceName} was left in place.`,
      };
    }
    throw error;
  }
  revalidatePath('/accounts/hygiene');
  revalidatePath('/accounts');
  revalidatePath('/transactions');
  return { ok: true };
}
