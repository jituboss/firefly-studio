'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Check } from 'lucide-react';
import { updateNotificationsAction } from '@/server/notifications/actions';
import { Button } from '@/components/ui/button';
import { Popover } from '@/components/ui/popover';
import type { NotificationView } from '@/lib/notifications/view';
import { cn } from '@/lib/utils';
import { NotificationIcon, relativeTime } from './item';

export function NotificationBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="bg-expense text-expense-foreground absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full text-[10px] font-semibold">
      {count > 9 ? '9+' : count}
    </span>
  );
}

export function NotificationInbox({
  items,
  unread,
}: {
  items: NotificationView[];
  unread: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [read, setRead] = React.useOptimistic<Set<string>, string>(new Set(), (set, id) =>
    new Set(set).add(id),
  );
  const [now, setNow] = React.useState<number | null>(null);

  React.useEffect(() => {
    setNow(Date.now());
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    // Coming back to the tab, or a push arriving, is when the count goes stale.
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'notification') router.refresh();
    };
    window.addEventListener('focus', refresh);
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('focus', refresh);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, [router]);

  React.useEffect(() => {
    const badge = navigator as Navigator & {
      setAppBadge?: (n: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    void (unread > 0 ? badge.setAppBadge?.(unread) : badge.clearAppBadge?.());
  }, [unread]);

  const markRead = (id: string) =>
    startTransition(async () => {
      setRead(id);
      await updateNotificationsAction([id], 'read');
    });

  return (
    <Popover
      label="Notifications"
      align="end"
      trigger={(props) => (
        <Button
          {...props}
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell className="size-5" aria-hidden="true" />
          <NotificationBadge count={unread} />
        </Button>
      )}
    >
      {(close) => (
        <div className="w-80 max-w-[calc(100vw-2rem)] p-1">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-sm font-medium">Notifications</span>
            {unread > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={pending}
                onClick={() => startTransition(() => updateNotificationsAction('all', 'read'))}
              >
                Mark all read
              </Button>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className="text-muted-foreground px-3 py-4 text-center text-sm">
              Nothing to tell you yet.
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto">
              {items.map((item) => {
                const isRead = item.read || read.has(item.id);
                return (
                  <li
                    key={item.id}
                    className="hover:bg-accent/50 flex items-start gap-2 rounded-md p-2"
                  >
                    <NotificationIcon item={item} />
                    {/* A plain anchor: opening marks it read and must not be prefetched. */}
                    <a
                      href={`/notifications/${item.id}/open`}
                      onClick={close}
                      className="focus-visible:ring-ring min-w-0 flex-1 rounded-sm focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <span className={cn('block text-sm', !isRead && 'font-semibold')}>
                        {!isRead ? <span className="sr-only">Unread: </span> : null}
                        {item.title}
                      </span>
                      <span className="text-muted-foreground block text-xs">
                        {now ? relativeTime(item.createdAt, now) : ''}
                        {item.resolved ? ' · Resolved' : ''}
                      </span>
                    </a>
                    {!isRead ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        aria-label={`Mark as read: ${item.title}`}
                        onClick={() => markRead(item.id)}
                      >
                        <Check className="size-3.5" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t px-3 py-2 text-center">
            <Link href="/notifications" onClick={close} className="text-primary text-sm underline">
              View all
            </Link>
          </div>
        </div>
      )}
    </Popover>
  );
}
