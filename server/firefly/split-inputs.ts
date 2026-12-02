import { kindFromFirefly } from '@/lib/account-matrix';
import type { SplitInput } from './transaction-actions';
import type { TransactionSplit } from './types';

/*
 * Not in transaction-actions.ts. That file is `'use server'`, and every export
 * from such a file is a public endpoint anyone can POST to — this helper was
 * one, callable with no session. It touches no data, so nothing leaked, but the
 * rule is "no helpers in an actions file" because the next one might.
 */

/** Shape a fetched transaction into the form's split inputs. */
export function splitsToInputs(splits: TransactionSplit[]): SplitInput[] {
  return splits.map((split) => ({
    transaction_journal_id: split.transaction_journal_id,
    description: split.description,
    amount: split.amount,
    source_name: split.source_name ?? '',
    source_id: split.source_id ?? '',
    source_kind: kindFromFirefly(split.source_type) ?? '',
    destination_name: split.destination_name ?? '',
    destination_id: split.destination_id ?? '',
    destination_kind: kindFromFirefly(split.destination_type) ?? '',
    category_name: split.category_name ?? '',
    budget_name: split.budget_name ?? '',
    bill_name: split.bill_name ?? '',
    tags: (split.tags ?? []).join(', '),
    notes: split.notes ?? '',
    foreign_amount: split.foreign_amount ?? '',
    foreign_currency_code: split.foreign_currency_code ?? '',
    reconciled: split.reconciled,
  }));
}
