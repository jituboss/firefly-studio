import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/server/db';
import { users } from '@/server/db/schema';

/**
 * A suspended or deleted account may do nothing. `getSession` enforces that for
 * the browser; every path that authenticates by token or runs in the background
 * has to ask here.
 */
export const isActiveAccount = and(eq(users.status, 'active'), isNull(users.deletedAt))!;

export const activeUserIds = () => db.select({ id: users.id }).from(users).where(isActiveAccount);
