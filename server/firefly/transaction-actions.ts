'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { fireflyWrite, FireflyRequestError } from './api';
import { requireSession } from '@/server/auth/session';
import { learnFromCorrection, reviewTags, tracked } from '@/server/transaction-history';
import { withoutTags } from '@/lib/hygiene';
import { payeePatchFor } from '@/lib/bulk-payee';
import { getTransaction } from './queries';
import type { Transaction } from './types';
import type { Snapshot } from '@/lib/history/snapshot';
import {
  buildConversionPayload,
  conversionApplied,
  planConversion,
  type TransactionType,
} from '@/lib/transaction-convert';
import { kindFromFirefly, pairProblem, type FlowType } from '@/lib/account-matrix';

/** E5-06 … E5-10 — the transaction write path. */

export interface TransactionFormState {
  error?: string;
  ok?: boolean;
  /** Where to go next, as a full page load. */
  redirectTo?: string;
}

export interface SplitInput {
  /** Only on an edit: which existing split this is. Omitting it recreates the split. */
  transaction_journal_id?: string;
  description: string;
  amount: string;
  source_name: string;
  /** Set when the account was picked from the list; the name alone is ambiguous. */
  source_id: string;
  /** The picked account's kind (`lib/account-matrix.ts`), for the pair check. */
  source_kind: string;
  destination_name: string;
  destination_id: string;
  destination_kind: string;
  category_name: string;
  budget_name: string;
  bill_name: string;
  tags: string;
  notes: string;
  foreign_amount: string;
  foreign_currency_code: string;
  reconciled: boolean;
}

/**
 * Firefly rejects `null` for most optional string fields but accepts their
 * absence, so anything blank is dropped rather than sent empty.
 */
function compact<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).filter(
      ([, value]) => value !== null && value !== undefined && value !== '',
    ),
  );
}

/** Read the repeated split fields the form posts as `splits[N][field]`. */
function readSplits(formData: FormData, type: string, date: string, currency: string) {
  const indices = new Set<number>();
  for (const key of formData.keys()) {
    const match = /^splits\[(\d+)]/.exec(key);
    if (match?.[1]) indices.add(Number.parseInt(match[1], 10));
  }

  return [...indices]
    .sort((a, b) => a - b)
    .map((index) => {
      const field = (name: string) => {
        const value = formData.get(`splits[${index}][${name}]`);
        return typeof value === 'string' ? value.trim() : '';
      };

      const tags = field('tags')
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);

      /*
       * By id when the account was picked from the list, by name otherwise.
       * Names are unique per account type only, so "Visa" can be an asset and
       * an expense at once, and a name lets Firefly choose between them.
       */
      const sourceId = field('source_id');
      const destinationId = field('destination_id');

      return compact({
        transaction_journal_id: field('transaction_journal_id'),
        type,
        date,
        description: field('description'),
        amount: field('amount'),
        currency_code: currency,
        ...(sourceId ? { source_id: sourceId } : { source_name: field('source_name') }),
        ...(destinationId
          ? { destination_id: destinationId }
          : { destination_name: field('destination_name') }),
        category_name: field('category_name'),
        budget_name: field('budget_name'),
        bill_name: field('bill_name'),
        notes: field('notes'),
        foreign_amount: field('foreign_amount'),
        foreign_currency_code: field('foreign_currency_code'),
        internal_reference: field('internal_reference'),
        ...(tags.length > 0 ? { tags } : {}),
        reconciled: formData.get(`splits[${index}][reconciled]`) === 'on',
      });
    })
    .filter((split) => split.description && split.amount);
}

/**
 * Refuse a pair Firefly would refuse, before asking it. Firefly's own 422 for
 * this names neither account nor the type that WOULD fit; this does both. Only
 * checked when the form says what both kinds are — a newly typed payee has no
 * kind yet, and Firefly creates it as whatever the type needs.
 */
function pairError(formData: FormData, type: string): string | null {
  for (const key of formData.keys()) {
    const match = /^splits\[(\d+)]\[source_kind]$/.exec(key);
    if (!match) continue;
    const source = kindFromFirefly(String(formData.get(key) ?? ''));
    const destination = kindFromFirefly(
      String(formData.get(`splits[${match[1]}][destination_kind]`) ?? ''),
    );
    if (!source || !destination) continue;
    const problem = pairProblem(type as FlowType, source, destination);
    if (problem) return problem.message;
  }
  return null;
}

function buildPayload(formData: FormData) {
  const type = String(formData.get('type') ?? 'withdrawal');
  const date = String(formData.get('date') ?? '');
  const time = String(formData.get('time') ?? '');
  const currency = String(formData.get('currency_code') ?? 'EUR');
  const groupTitle = String(formData.get('group_title') ?? '').trim();

  // Firefly takes an ISO-8601 datetime; a bare date is midnight in its own zone.
  const stamp = time ? `${date}T${time}:00` : date;

  const splits = readSplits(formData, type, stamp, currency);

  return {
    payload: compact({
      // A group title only applies when there is more than one split.
      group_title: splits.length > 1 ? groupTitle : '',
      transactions: splits,
    }),
    splitCount: splits.length,
  };
}

/**
 * Saving an edit is reviewing it: the "needs review" tag goes. The list is sent even when empty,
 * because Firefly keeps the old tags when none are sent.
 */
function clearReviewTags(
  splits: Record<string, unknown>[],
  before: Snapshot | null,
  flags: ReadonlySet<string>,
): void {
  for (const split of splits) {
    const previous = before?.splits.find((s) => s.journalId === split.transaction_journal_id);
    const sent = Array.isArray(split.tags) ? (split.tags as string[]) : [];
    const flagged = sent.some((t) => flags.has(t)) || !!previous?.tags.some((t) => flags.has(t));
    if (flagged) split.tags = withoutTags(sent, flags);
  }
}

export async function createTransactionAction(
  _prev: TransactionFormState,
  formData: FormData,
): Promise<TransactionFormState> {
  const { payload, splitCount } = buildPayload(formData);
  if (splitCount === 0) {
    return { error: 'Add at least one split with a description and an amount.' };
  }
  const pair = pairError(formData, String(formData.get('type') ?? 'withdrawal'));
  if (pair) return { error: pair };

  let created: { data: Transaction };
  try {
    created = await fireflyWrite<{ data: Transaction }>('/v1/transactions', 'POST', payload);
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }

  revalidatePath('/transactions');
  revalidatePath('/dashboard');
  redirect(`/transactions/${created.data.id}`);
}

export async function updateTransactionAction(
  _prev: TransactionFormState,
  formData: FormData,
): Promise<TransactionFormState> {
  const id = String(formData.get('id') ?? '');
  if (!id) return { error: 'Missing transaction id.' };

  const { payload, splitCount } = buildPayload(formData);
  if (splitCount === 0) {
    return { error: 'Add at least one split with a description and an amount.' };
  }
  const type = String(formData.get('type') ?? 'withdrawal');
  const pair = pairError(formData, type);
  if (pair) return { error: pair };

  const session = await requireSession();
  const flags = await reviewTags(session.user.id);
  let updated: Transaction;
  let learned: Awaited<ReturnType<typeof learnFromCorrection>> = null;
  try {
    const { result, before, after } = await tracked(
      { userId: session.user.id, groupId: id, action: 'edited' },
      (previous) => {
        clearReviewTags(payload.transactions as Record<string, unknown>[], previous, flags);
        return fireflyWrite<{ data: Transaction }>(`/v1/transactions/${id}`, 'PUT', payload);
      },
    );
    updated = result.data;
    learned = await learnFromCorrection(session.user.id, id, before, after);
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }

  // The form can change the type now, and Firefly answers 200 to a type change
  // it did not make (lib/transaction-convert.ts). Only believe the response.
  if (!conversionApplied(updated.attributes.transactions, type as TransactionType)) {
    return {
      error:
        'Firefly saved the transaction but kept its old type. Both accounts have to fit the new type — check the From and To kinds.',
    };
  }

  /*
   * No redirect() or revalidatePath() here: together they make Next render the next page into
   * this POST's response, which the browser then drops about half the time, leaving the button on
   * "Saving…" though the write landed (see quickAddTransactionAction). The browser does a full
   * load of the destination instead, which reads everything fresh.
   */
  return { ok: true, redirectTo: `/transactions/${id}${learned ? `?learned=${learned.id}` : ''}` };
}

/**
 * E5-19 — convert a transaction between withdrawal, deposit and transfer.
 *
 * The interesting part is the check at the end. Firefly answers **200 OK** to a
 * conversion it did not perform — send `type` without a valid counter-account
 * and the response is a success carrying the original type. Reporting that as
 * done is worse than failing: the user sees "Converted to transfer", goes back
 * to a list still showing an expense, and concludes the app is lying. Which it
 * would be.
 *
 * The rules this relies on are in lib/transaction-convert.ts, together with
 * what each one cost to find out.
 */
export async function convertTransactionAction(
  _prev: TransactionFormState,
  formData: FormData,
): Promise<TransactionFormState> {
  const id = String(formData.get('id') ?? '');
  const to = String(formData.get('to') ?? '') as TransactionType;
  const read = (name: string) => String(formData.get(name) ?? '').trim();
  const source = { id: read('sourceId'), name: read('sourceName'), kind: read('sourceKind') };
  const destination = {
    id: read('destinationId'),
    name: read('destinationName'),
    kind: read('destinationKind'),
  };

  if (!id) return { error: 'Missing transaction id.' };
  if ((!source.id && !source.name) || (!destination.id && !destination.name)) {
    return { error: 'Choose an account on both sides of this transaction.' };
  }

  const sourceKind = kindFromFirefly(source.kind);
  const destinationKind = kindFromFirefly(destination.kind);
  if (sourceKind && destinationKind) {
    const problem = pairProblem(to, sourceKind, destinationKind);
    if (problem) return { error: problem.message };
  }

  let group: Transaction;
  try {
    /*
     * Re-read rather than trusting the form. The payload must carry EVERY
     * split — omitting one deletes it — and the browser only ever held the one
     * the user was looking at. A stale hidden field here destroys data.
     */
    group = (await getTransaction(id)).data;
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }

  const splits = group.attributes.transactions;
  const first = splits[0];
  if (!first) return { error: 'This transaction has no splits to convert.' };

  const plan = planConversion(first, to);
  if (plan === null)
    return { error: `This is already ${to === 'deposit' ? 'income' : `a ${to}`}.` };
  if ('error' in plan) return { error: plan.error };

  const payload = buildConversionPayload(
    splits,
    to,
    {
      source: { ...(source.id ? { id: source.id } : {}), name: source.name },
      destination: { ...(destination.id ? { id: destination.id } : {}), name: destination.name },
    },
    group.attributes.group_title ?? null,
  );

  const session = await requireSession();
  const flags = await reviewTags(session.user.id);
  let updated: Transaction;
  try {
    const { result } = await tracked(
      { userId: session.user.id, groupId: id, action: 'converted' },
      (previous) => {
        // Changing what kind of transaction it is counts as having looked at it.
        clearReviewTags(payload.transactions as Record<string, unknown>[], previous, flags);
        return fireflyWrite<{ data: Transaction }>(`/v1/transactions/${id}`, 'PUT', payload);
      },
    );
    updated = result.data;
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }

  // The 200 means nothing on its own. See the module comment.
  if (!conversionApplied(updated.attributes.transactions, to)) {
    return {
      error:
        'Firefly accepted the change but the transaction is unchanged. That usually means one of the accounts is not a kind this type allows — a transfer, for one, only moves between two of your own accounts of the same family (asset to asset, or liability to liability).',
    };
  }

  revalidatePath('/transactions');
  revalidatePath(`/transactions/${id}`);
  revalidatePath('/dashboard');
  redirect(`/transactions/${id}`);
}

export async function deleteTransactionAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  if (!id) return;

  await fireflyWrite(`/v1/transactions/${id}`, 'DELETE');
  revalidatePath('/transactions');
  revalidatePath('/dashboard');
  redirect('/transactions?deleted=1');
}

/**
 * E5-15 — flip the reconciled flag on a single split.
 *
 * Reads the group first and resends EVERY split, changing the flag on one.
 *
 * This used to send the one split it meant to change, which destroyed data: a
 * `PUT /transactions/{id}` whose `transactions` array omits a split DELETES
 * that split. Measured on 6.5.5 — a two-leg group worth 10.00 and 20.00, PUT
 * with the single journal id of the 20.00 leg, answered 200 and came back
 * holding one leg, the 10.00 one silently gone. Anyone who ticked "Reconciled"
 * on one line of a split transaction lost the other lines.
 *
 * `group_title` is resent above one split because Firefly makes it mandatory
 * there and rejects the PUT without it.
 */
export async function setReconciledAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const journalId = String(formData.get('journalId') ?? '');
  const reconciled = formData.get('reconciled') === 'true';
  if (!id || !journalId) return;

  const group = (await getTransaction(id)).data;
  const splits = group.attributes.transactions;

  const session = await requireSession();
  await tracked({ userId: session.user.id, groupId: id, action: 'reconciled' }, () =>
    fireflyWrite(`/v1/transactions/${id}`, 'PUT', {
      ...(splits.length > 1
        ? { group_title: group.attributes.group_title ?? 'Split transaction' }
        : {}),
      transactions: splits.map((split) => ({
        transaction_journal_id: split.transaction_journal_id,
        reconciled: split.transaction_journal_id === journalId ? reconciled : split.reconciled,
      })),
    }),
  );

  revalidatePath(`/transactions/${id}`);
  revalidatePath('/transactions');
  revalidatePath('/accounts');
}

/** E5-10 — clone a transaction into the new-transaction form. */
export async function duplicateTransactionAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  redirect(`/transactions/new?from=${encodeURIComponent(id)}`);
}

// --- E5-11 — bulk operations -------------------------------------------------

export interface BulkTransactionState {
  error?: string;
  notice?: string;
  ok?: boolean;
}

/**
 * Apply one field to every selected transaction group.
 *
 * Firefly has no batch-update endpoint, so this is N PUTs. They run in
 * parallel, but `allSettled` rather than `all`: with `all`, one 422 on the
 * seventh of twenty would reject while the other nineteen still applied, and
 * the user would be told it failed with no idea what actually changed. This
 * reports exactly how many succeeded.
 *
 * Only ONE field is sent per call, and a Firefly PUT to `transactions` merges
 * rather than replaces, so setting a category does not clear the budget.
 */
export async function bulkUpdateTransactionsAction(
  _prev: BulkTransactionState,
  formData: FormData,
): Promise<BulkTransactionState> {
  const ids = formData.getAll('ids').map(String).filter(Boolean);
  if (ids.length === 0) return { error: 'Select at least one transaction.' };

  const field = String(formData.get('field') ?? '');
  const value = String(formData.get('value') ?? '').trim();

  const payload: Record<string, unknown> = {};
  switch (field) {
    case 'category':
      // An empty value clears the assignment, which is a legitimate bulk edit.
      payload.category_name = value;
      break;
    case 'budget':
      payload.budget_name = value;
      break;
    case 'tags': {
      const tags = value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);
      if (tags.length === 0) return { error: 'Enter at least one tag.' };
      payload.tags = tags;
      break;
    }
    case 'payee':
      // Unlike a category there is nothing to "clear": every transaction has another side.
      if (!value) return { error: 'Pick a payee.' };
      break;
    default:
      return { error: 'Unknown field.' };
  }

  /*
   * Every split, with its journal id — not one bare entry.
   *
   * `PUT {transactions:[{category_name}]}` with no `transaction_journal_id`
   * works on a single-split transaction and is a SILENT NO-OP on a split one:
   * verified on 6.5.5, a two-split group answers 200, keeps both splits, and
   * applies nothing. So bulk-editing a category over a selection containing
   * any split transaction reported "Updated 12" and changed fewer, with no way
   * to tell which. (It does not DELETE the other splits — that trap needs the
   * array to contain a journal id, see PROJECT_PLAN §18.2 — but silently
   * doing nothing is its own failure.)
   *
   * Reading each group first costs a GET per transaction. That is the price of
   * the edit actually happening.
   */
  const session = await requireSession();
  const flags = await reviewTags(session.user.id);
  const results = await Promise.allSettled(
    ids.map(async (id) => {
      const group = (await getTransaction(id)).data;
      const splits = group.attributes.transactions;
      // Payee lands on a different field per direction; a transaction with nothing to set is
      // skipped, not sent (a PUT with no change would still be counted as "updated").
      const patches = splits.map((split) =>
        field === 'payee' ? payeePatchFor(split, value) : null,
      );
      if (field === 'payee' && patches.every((patch) => patch?.kind === 'skip')) {
        return { skipped: patches[0]?.kind === 'skip' ? patches[0].reason : 'transfer' } as const;
      }
      return tracked({ userId: session.user.id, groupId: id, action: 'edited' }, () =>
        fireflyWrite(`/v1/transactions/${id}`, 'PUT', {
          ...(splits.length > 1
            ? { group_title: group.attributes.group_title ?? 'Split transaction' }
            : {}),
          transactions: splits.map((split, index) => ({
            transaction_journal_id: split.transaction_journal_id,
            ...(patches[index]?.kind === 'set' ? patches[index].patch : {}),
            // Setting a category or budget is a review; typed tags are taken as typed.
            ...(field !== 'tags' && split.tags?.some((t) => flags.has(t))
              ? { tags: withoutTags(split.tags, flags) }
              : {}),
            ...payload,
          })),
        }),
      );
    }),
  );
  // Transactions the payee edit had nothing to change on (transfers and the like).
  const skipped = results.filter(
    (result) => result.status === 'fulfilled' && 'skipped' in result.value,
  );
  // One at a time, so the same payee corrected twice adds one rule.
  let learnedCount = 0;
  for (const [index, done] of results.entries()) {
    if (done.status !== 'fulfilled' || 'skipped' in done.value) continue;
    const { before, after } = done.value;
    if (await learnFromCorrection(session.user.id, ids[index]!, before, after)) {
      learnedCount += 1;
    }
  }

  const failed = results.filter((result) => result.status === 'rejected');
  const changed = results.length - failed.length - skipped.length;
  const skippedNote = skipped.length
    ? ` ${skipped.length} skipped: transfers have no payee to change.`
    : '';

  revalidatePath('/transactions');
  revalidatePath('/dashboard');
  revalidatePath('/reports');

  if (failed.length === results.length) {
    const first = failed[0];
    const reason =
      first && first.status === 'rejected' && first.reason instanceof FireflyRequestError
        ? first.reason.message
        : 'Firefly rejected the change.';
    return { error: reason };
  }

  if (failed.length > 0) {
    return {
      ok: true,
      notice: `Updated ${changed} of ${results.length}. ${failed.length} failed.${skippedNote}`,
    };
  }

  return {
    ok: true,
    notice: `Updated ${changed}.${skippedNote}${
      learnedCount
        ? ` Studio learned ${learnedCount} payee rule${learnedCount === 1 ? '' : 's'} (Capture → Rules).`
        : ''
    }`,
  };
}

/** E5-11 — delete every selected group. Same all-or-partial reporting. */
export async function bulkDeleteTransactionsAction(
  _prev: BulkTransactionState,
  formData: FormData,
): Promise<BulkTransactionState> {
  const ids = formData.getAll('ids').map(String).filter(Boolean);
  if (ids.length === 0) return { error: 'Select at least one transaction.' };

  const results = await Promise.allSettled(
    ids.map((id) => fireflyWrite(`/v1/transactions/${id}`, 'DELETE')),
  );
  const failed = results.filter((result) => result.status === 'rejected').length;

  revalidatePath('/transactions');
  revalidatePath('/dashboard');
  revalidatePath('/reports');

  if (failed === results.length) return { error: 'Firefly refused to delete these.' };
  return {
    ok: true,
    notice:
      failed > 0
        ? `Deleted ${results.length - failed} of ${results.length}. ${failed} failed.`
        : `Deleted ${results.length}.`,
  };
}

// --- E5-13 — quick add -------------------------------------------------------

export interface QuickAddState {
  error?: string;
  notice?: string;
  ok?: boolean;
}

/**
 * Record one simple transaction without leaving the list.
 *
 * Deliberately narrow: a description, an amount, two account names and an
 * optional category. Anything with splits, a foreign amount or attachments
 * belongs in the full form — a quick-add that grows fields until it is the full
 * form is just a worse copy of it.
 *
 * Stays on the page rather than redirecting to the new transaction, because the
 * point is entering several in a row.
 */
export async function quickAddTransactionAction(
  _prev: QuickAddState,
  formData: FormData,
): Promise<QuickAddState> {
  const description = String(formData.get('description') ?? '').trim();
  const amount = String(formData.get('amount') ?? '').trim();
  const type = String(formData.get('type') ?? 'withdrawal');
  const source = String(formData.get('source_name') ?? '').trim();
  const destination = String(formData.get('destination_name') ?? '').trim();
  const category = String(formData.get('category_name') ?? '').trim();
  const date = String(formData.get('date') ?? '').trim();

  if (!description) return { error: 'Add a description.' };
  if (!amount || !/^\d+([.,]\d+)?$/.test(amount)) {
    return { error: 'Enter an amount, digits only.' };
  }
  if (!source || !destination) return { error: 'Name both accounts.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'Pick a date.' };

  const split: Record<string, unknown> = {
    type,
    date,
    description,
    // Firefly wants a dot decimal separator regardless of locale.
    amount: amount.replace(',', '.'),
    source_name: source,
    destination_name: destination,
  };
  if (category) split.category_name = category;

  try {
    await fireflyWrite('/v1/transactions', 'POST', {
      error_if_duplicate_hash: false,
      apply_rules: true,
      transactions: [split],
    });
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }

  /*
   * NO revalidatePath here, and that is the fix for a hang, not an oversight.
   *
   * Revalidating from inside the action makes Next append the re-rendered
   * current route to the action's response. On /transactions the client
   * applied it happily (192 DOM mutations, the new row appears). On
   * /dashboard it applied 31 and stopped: the POST answered 200 in ~230ms
   * with a clean server log, and the browser then aborted the response body,
   * so the action's return value never arrived and the button sat on
   * "Adding…" for ever while the transaction had in fact been written.
   *
   * The caller refreshes instead — `router.refresh()` once the action has
   * returned. That is a separate, ordinary navigation request rather than a
   * payload bolted onto a POST, it keeps the figures just as fresh, and it
   * cannot take the action's own result down with it.
   */
  return { ok: true, notice: `Added “${description}”.` };
}
