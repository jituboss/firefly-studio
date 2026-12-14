'use server';

import { requireSession } from '@/server/auth/session';
import { searchTransactions } from '@/server/firefly/queries';
import { usualCategory } from '@/lib/suggest';

/** E7-06 — how this payee has usually been categorised. Null when unsure. */
export async function suggestCategoryAction(payee: string): Promise<string | null> {
  await requireSession();
  const name = payee.replace(/"/g, '').trim().slice(0, 255);
  if (!name) return null;
  try {
    const page = await searchTransactions(`destination_account_is:"${name}"`);
    return usualCategory(
      page.data.flatMap((group) =>
        group.attributes.transactions.map((split) => split.category_name),
      ),
    );
  } catch {
    // A suggestion that cannot be made is simply not offered.
    return null;
  }
}
