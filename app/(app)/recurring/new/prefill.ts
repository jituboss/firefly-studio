import 'server-only';
import { fireflyGetSafe } from '@/server/firefly/api';
import type { Recurrence, Transaction } from '@/server/firefly/types';
import { addMonths } from '@/lib/amortisation';

/** A monthly recurrence pre-filled from a transaction's first split. */
export async function templateFrom(id: string, today: string): Promise<Recurrence | undefined> {
  const found = await fireflyGetSafe<{ data: Transaction } | null>(`/v1/transactions/${id}`, null);
  const split = found?.data.attributes.transactions[0];
  if (!split) return undefined;
  if (split.type !== 'withdrawal' && split.type !== 'deposit' && split.type !== 'transfer') {
    return undefined;
  }
  // The next month on the same day, clamped to the 28th so every month has it.
  const day = String(Math.min(28, Number.parseInt(split.date.slice(8, 10), 10))).padStart(2, '0');
  const first = `${addMonths(today.slice(0, 7), 1)}-${day}`;
  return {
    id: '',
    type: 'recurrences',
    attributes: {
      type: split.type,
      title: split.description,
      description: null,
      first_date: first,
      latest_date: null,
      repeat_until: null,
      nr_of_repetitions: 12,
      apply_rules: true,
      active: true,
      notes: null,
      repetitions: [{ type: 'monthly', moment: day.replace(/^0/, ''), skip: 0, weekend: 1 }],
      transactions: [
        {
          description: split.description,
          amount: split.amount.replace(/^-/, ''),
          currency_code: split.currency_code,
          source_id: split.source_id,
          source_name: split.source_name,
          destination_id: split.destination_id,
          destination_name: split.destination_name,
          category_name: split.category_name,
          budget_id: split.budget_id,
          tags: split.tags,
        },
      ],
    },
  } as Recurrence;
}
