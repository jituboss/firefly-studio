'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '@/server/auth/session';
import { getDefaultConnection } from '@/server/connections';
import { parseAppearance } from '@/lib/account-appearance';
import { getAccountAppearance, saveAccountAppearance } from './account-appearance';

async function current() {
  const session = await requireSession();
  const connection = await getDefaultConnection(session.user.id);
  if (!connection) throw new Error('NO_CONNECTION');
  const appearance = await getAccountAppearance(session.user.id, connection.id);
  return { userId: session.user.id, connectionId: connection.id, appearance };
}

export async function setAccountColourAction(accountId: string, colour: string): Promise<void> {
  const { userId, connectionId, appearance } = await current();
  // fromEntries, so an id such as `__proto__` stays an ordinary key.
  const colours = Object.fromEntries([...Object.entries(appearance.colours), [accountId, colour]]);
  // parseAppearance drops an unknown colour, which is how one is cleared.
  await saveAccountAppearance(userId, connectionId, parseAppearance({ ...appearance, colours }));
  revalidatePath('/accounts', 'layout');
}

/** `ids` is one section in its new order; other sections keep theirs. */
export async function arrangeAccountsAction(ids: string[]): Promise<void> {
  const { userId, connectionId, appearance } = await current();
  const moved = new Set(ids);
  const order = [...ids.slice(0, 500), ...appearance.order.filter((id) => !moved.has(id))];
  await saveAccountAppearance(userId, connectionId, parseAppearance({ ...appearance, order }));
  revalidatePath('/accounts');
}
