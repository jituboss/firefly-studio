'use server';

import { requireSession } from '@/server/auth/session';
import { demoRefusal } from '@/server/auth/demo';
import { deleteMapping } from '@/server/ingest/mappings';
import { getVersion, readSnapshot, reviewTags, tracked } from '@/server/transaction-history';
import { restorePayload } from '@/lib/history/snapshot';
import { conversionApplied, type TransactionType } from '@/lib/transaction-convert';
import { fireflyWrite, getActiveConnection, FireflyRequestError } from './api';
import type { Transaction } from './types';

export interface RestoreState {
  error?: string;
  /** Where to go next, as a full page load (see updateTransactionAction). */
  redirectTo?: string;
}

/** Put a transaction back the way one of its versions had it. */
export async function restoreVersionAction(
  _prev: RestoreState,
  formData: FormData,
): Promise<RestoreState> {
  const session = await requireSession();
  const id = String(formData.get('id') ?? '');
  const versionId = String(formData.get('versionId') ?? '');
  const connection = await getActiveConnection();
  if (!connection) return { error: 'No Firefly connection.' };
  const version = await getVersion(
    { userId: session.user.id, connectionId: connection.id },
    id,
    versionId,
  );
  if (!version) return { error: 'That version is no longer kept.' };
  const current = await readSnapshot(id);
  if (!current) return { error: 'Could not read the transaction from Firefly.' };
  if (current.splits.some((s) => s.reconciled)) {
    return { error: 'This transaction is reconciled. Un-reconcile it first, then restore.' };
  }

  const tags = await reviewTags(session.user.id);
  try {
    const { result } = await tracked(
      { userId: session.user.id, groupId: id, action: 'restored' },
      () =>
        fireflyWrite<{ data: Transaction }>(
          `/v1/transactions/${id}`,
          'PUT',
          restorePayload(version.snapshot, current, tags),
        ),
    );
    const type = version.snapshot.splits[0]!.type as TransactionType;
    if (!conversionApplied(result.data.attributes.transactions, type)) {
      return { error: 'Firefly restored the details but kept the current type. Use Change type.' };
    }
  } catch (error) {
    if (error instanceof FireflyRequestError) return { error: error.message };
    throw error;
  }

  return { redirectTo: `/transactions/${id}?restored=1` };
}

/** Take back a rule Studio added from a correction. */
export async function forgetLessonAction(
  _prev: RestoreState,
  formData: FormData,
): Promise<RestoreState> {
  const refusal = await demoRefusal('capture');
  if (refusal) return { error: refusal };
  const session = await requireSession();
  const id = String(formData.get('transactionId') ?? '');
  await deleteMapping(session.user.id, String(formData.get('mappingId') ?? ''));
  return { redirectTo: `/transactions/${encodeURIComponent(id)}?forgot=1` };
}
