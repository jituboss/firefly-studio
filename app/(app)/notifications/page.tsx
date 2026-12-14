import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Settings } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { listConnections } from '@/server/connections';
import {
  knownCategory,
  listNotifications,
  unreadCount,
  type Tab,
} from '@/server/notifications/service';
import { CATEGORIES } from '@/lib/notifications/catalog';
import { toView } from '@/lib/notifications/view';
import { localParts } from '@/lib/notifications/settings';
import { shiftDays } from '@/lib/notifications/rules';
import { Card, CardContent } from '@/components/ui/card';
import { NotificationList } from '@/components/notifications/list';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Notifications' };

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'archived', label: 'Archived' },
];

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
  const tab = TABS.find((entry) => entry.id === one('tab'))?.id ?? 'all';
  const category = knownCategory(one('category'));
  const connections = await listConnections(session.user.id);
  const connectionId = connections.find((entry) => entry.id === one('connection'))?.id;

  const [page, unread] = await Promise.all([
    listNotifications(session.user.id, { tab, category, connectionId, cursor: one('cursor') }),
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
  const items = page.rows.map((row) => ({ ...toView(row), group: groupOf(row.createdAt) }));

  const href = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = { tab, category, connection: connectionId, ...patch };
    for (const [key, value] of Object.entries(merged)) {
      if (value && value !== 'all') next.set(key, value);
    }
    const query = next.toString();
    return query ? `/notifications?${query}` : '/notifications';
  };
  const chip = (active: boolean) =>
    cn(
      'rounded-full border px-3 py-1 text-sm',
      active ? 'bg-primary text-primary-foreground border-primary' : 'text-muted-foreground',
    );

  return (
    <div className="mx-auto w-full max-w-3xl min-w-0 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <Link
          href="/settings/notifications"
          className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-sm"
        >
          <Settings className="size-4" aria-hidden="true" />
          Settings
        </Link>
      </header>

      <nav aria-label="Show" className="flex flex-wrap gap-2">
        {TABS.map((entry) => (
          <Link
            key={entry.id}
            href={href({ tab: entry.id })}
            aria-current={entry.id === tab ? 'page' : undefined}
            className={chip(entry.id === tab)}
          >
            {entry.label}
            {entry.id === 'unread' && unread > 0 ? ` (${unread})` : ''}
          </Link>
        ))}
      </nav>
      <nav aria-label="Category" className="flex flex-wrap gap-2">
        <Link href={href({ category: undefined })} className={chip(!category)}>
          Everything
        </Link>
        {Object.entries(CATEGORIES).map(([id, label]) => (
          <Link key={id} href={href({ category: id })} className={chip(category === id)}>
            {label}
          </Link>
        ))}
      </nav>
      {connections.length > 1 ? (
        <nav aria-label="Connection" className="flex flex-wrap gap-2">
          <Link href={href({ connection: undefined })} className={chip(!connectionId)}>
            All connections
          </Link>
          {connections.map((entry) => (
            <Link
              key={entry.id}
              href={href({ connection: entry.id })}
              className={chip(connectionId === entry.id)}
            >
              {entry.label}
            </Link>
          ))}
        </nav>
      ) : null}

      <Card>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <p className="text-muted-foreground px-5 py-10 text-center text-sm">
              {tab === 'unread'
                ? 'You are all caught up.'
                : tab === 'archived'
                  ? 'Nothing is archived.'
                  : 'Nothing to tell you yet. Alerts about budgets, subscriptions and new transactions appear here.'}
            </p>
          ) : (
            <NotificationList items={items} archived={tab === 'archived'} />
          )}
        </CardContent>
      </Card>

      {page.nextCursor ? (
        <div className="text-center">
          <Link href={href({ cursor: page.nextCursor })} className="text-primary text-sm underline">
            Older notifications
          </Link>
        </div>
      ) : null}
    </div>
  );
}
