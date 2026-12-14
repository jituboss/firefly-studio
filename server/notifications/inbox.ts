import 'server-only';
import { toOpenable } from '@/lib/notifications/filter';
import { listConnections } from '@/server/connections';
import { listNotifications, unreadCount } from './service';
import { logger } from '@/lib/logger';

/** What the bell needs. Never breaks the shell: an empty bell beats a broken page. */
export async function bellData(userId: string) {
  try {
    const [{ rows }, unread, connections] = await Promise.all([
      listNotifications(userId, { limit: 8 }),
      unreadCount(userId),
      listConnections(userId),
    ]);
    const defaultId = connections.find((entry) => entry.isDefault)?.id;
    return { items: rows.map((row) => toOpenable(row, defaultId)), unread };
  } catch (error) {
    logger.warn({ err: error }, 'Could not load notifications');
    return { items: [], unread: 0 };
  }
}
