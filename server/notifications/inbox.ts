import 'server-only';
import { toView } from '@/lib/notifications/view';
import { listNotifications, unreadCount } from './service';
import { logger } from '@/lib/logger';

/** What the bell needs. Never breaks the shell: an empty bell beats a broken page. */
export async function bellData(userId: string) {
  try {
    const [{ rows }, unread] = await Promise.all([
      listNotifications(userId, { limit: 8 }),
      unreadCount(userId),
    ]);
    return { items: rows.map(toView), unread };
  } catch (error) {
    logger.warn({ err: error }, 'Could not load notifications');
    return { items: [], unread: 0 };
  }
}
