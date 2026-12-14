'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '@/server/auth/session';
import { fireflyWrite, FireflyRequestError } from './api';
import { searchTransactions } from './queries';
import { quickEntry, type QuickEntry } from '@/lib/quick-entry';

export type QuickResult = { status: 'saved' } | { status: 'retry' | 'rejected'; error: string };

export async function quickAddAction(input: QuickEntry, replay: boolean): Promise<QuickResult> {
  await requireSession();
  const parsed = quickEntry.safeParse(input);
  if (!parsed.success) return { status: 'rejected', error: 'That entry is incomplete.' };
  const entry = parsed.data;

  try {
    // The first attempt may have reached Firefly and lost only the answer.
    if (replay) {
      const found = await searchTransactions(`external_id_is:"${entry.id}"`);
      if (found.data.length > 0) return { status: 'saved' };
    }
    await fireflyWrite('/v1/transactions', 'POST', {
      transactions: [
        {
          type: 'withdrawal',
          date: entry.date,
          amount: entry.amount,
          description: entry.description,
          source_id: entry.sourceId,
          ...(entry.destination ? { destination_name: entry.destination } : {}),
          ...(entry.category ? { category_name: entry.category } : {}),
          external_id: entry.id,
        },
      ],
    });
  } catch (error) {
    if (!(error instanceof FireflyRequestError)) throw error;
    const transient = ['unreachable', 'timeout', 'server_error'].includes(error.code);
    return { status: transient ? 'retry' : 'rejected', error: error.message };
  }

  revalidatePath('/transactions');
  revalidatePath('/dashboard');
  return { status: 'saved' };
}
