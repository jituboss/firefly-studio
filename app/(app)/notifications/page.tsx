import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Settings } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { listConnections } from '@/server/connections';
import { listNotifications, unreadCount } from '@/server/notifications/service';
import { CATEGORIES } from '@/lib/notifications/catalog';
import { toOpenable } from '@/lib/notifications/filter';
import { localParts } from '@/lib/notifications/settings';
import { shiftDays } from '@/lib/notifications/rules';
import { NotificationCentre } from '@/components/notifications/centre';

export const metadata: Metadata = { title: 'Notifications' };

/** Enough that filtering in the browser covers what a person scrolls through. */
const WINDOW = 100;

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');

  const params = await searchParams;
  const one = (key: string) =>
    typeof params[key] === 'string' ? (params[key] as string) : undefined;
  // A cursor belongs to the list it was taken from.
  const archivedTab = one('tab') === 'archived';
  const cursor = one('cursor');

  const [connections, active, archived, unread] = await Promise.all([
    listConnections(session.user.id),
    listNotifications(session.user.id, {
      limit: WINDOW,
      cursor: archivedTab ? undefined : cursor,
    }),
    listNotifications(session.user.id, {
      tab: 'archived',
      limit: WINDOW,
      cursor: archivedTab ? cursor : undefined,
    }),
    unreadCount(session.user.id),
  ]);

  const timezone = session.user.timezone ?? 'UTC';
  const today = localParts(new Date(), timezone).date;
  const groupOf = (at: Date) => {
    const day = localParts(at, timezone).date;
    if (day === today) return 'Today';
    if (day === shiftDays(today, -1)) return 'Yesterday';
    return day > shiftDays(today, -7) ? 'Earlier this week' : 'Earlier';
  };
  const defaultId = connections.find((entry) => entry.isDefault)?.id;
  const view = (rows: typeof active.rows) =>
    rows.map((row) => ({ ...toOpenable(row, defaultId), group: groupOf(row.createdAt) }));

  return (
    <div className="mx-auto w-full max-w-3xl min-w-0 space-y-1">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <Link
          href="/settings/notifications"
          className="text-muted-foreground hover:text-foreground flex h-10 items-center gap-1.5 text-sm"
        >
          <Settings className="size-4" aria-hidden="true" />
          Settings
        </Link>
      </header>

      <NotificationCentre
        active={view(active.rows)}
        archived={view(archived.rows)}
        unread={unread}
        categories={Object.entries(CATEGORIES)}
        connections={connections.map((entry) => ({ id: entry.id, label: entry.label }))}
        nextCursor={{ active: active.nextCursor, archived: archived.nextCursor }}
      />
    </div>
  );
}
