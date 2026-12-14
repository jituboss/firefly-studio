import { targetOf } from './catalog';
import { toView, type NotificationView } from './view';

/** A row the browser can open without a server round trip first, when `direct` is set. */
export type OpenableNotification = NotificationView & { direct?: string };

type Row = Parameters<typeof toView>[0] & { connectionId: string | null };

/**
 * `direct` is the page a row leads to, given only when reading it needs no change
 * of connection. Otherwise the link goes through `/notifications/:id/open`, which
 * switches the ledger first.
 */
export function toOpenable(row: Row, defaultConnectionId: string | undefined) {
  const here = row.connectionId === null || row.connectionId === defaultConnectionId;
  return {
    ...toView(row),
    connectionId: row.connectionId,
    direct: here ? targetOf(row.kind, row.payload) : undefined,
  };
}

export interface Filters {
  tab: 'all' | 'unread' | 'archived';
  category?: string;
  connectionId?: string;
}

export function filterNotifications<
  T extends { read: boolean; category: string; connectionId: string | null },
>(items: T[], { tab, category, connectionId }: Filters): T[] {
  return items.filter(
    (item) =>
      (tab !== 'unread' || !item.read) &&
      (!category || item.category === category) &&
      (!connectionId || item.connectionId === connectionId),
  );
}
