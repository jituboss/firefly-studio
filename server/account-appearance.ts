import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { userPreferences } from '@/server/db/schema';
import { parseAppearance, type AccountAppearance } from '@/lib/account-appearance';

/**
 * Account ids are only unique within one Firefly instance, so each connection
 * keeps its own arrangement.
 */
export async function getAccountAppearance(
  userId: string,
  connectionId: string,
): Promise<AccountAppearance> {
  const [row] = await db
    .select({ raw: userPreferences.accountAppearance })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);
  return parseAppearance(row?.raw?.[connectionId]);
}

export async function saveAccountAppearance(
  userId: string,
  connectionId: string,
  appearance: AccountAppearance,
): Promise<void> {
  const [row] = await db
    .select({ raw: userPreferences.accountAppearance })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);
  const accountAppearance = { ...(row?.raw ?? {}), [connectionId]: { ...appearance } };
  await db
    .insert(userPreferences)
    .values({ userId, accountAppearance })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: { accountAppearance, updatedAt: new Date() },
    });
}
