'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Archive, ArchiveRestore, BellOff, Check, Undo2 } from 'lucide-react';
import { muteKindAction, updateNotificationsAction } from '@/server/notifications/actions';
import type { BulkAction } from '@/server/notifications/service';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  filterNotifications,
  type Filters,
  type OpenableNotification,
} from '@/lib/notifications/filter';
import { UNREAD_EVENT } from '@/lib/notifications/unread-event';
import { cn } from '@/lib/utils';
import { NotificationIcon, relativeTime } from './item';
import { OpenLink } from './open-link';
import { SwipeRow } from './swipe-row';

export type CentreItem = OpenableNotification & {
  group: string;
  connectionId: string | null;
};

const TABS: Array<{ id: Filters['tab']; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'archived', label: 'Archived' },
];

interface Lists {
  active: CentreItem[];
  archived: CentreItem[];
}

interface Change {
  ids: string[] | 'all';
  action: BulkAction;
}

const newestFirst = (a: CentreItem, b: CentreItem) => b.createdAt.localeCompare(a.createdAt);

function applyChange(lists: Lists, { ids, action }: Change): Lists {
  const hit = (item: CentreItem) => ids === 'all' || ids.includes(item.id);
  if (action === 'archive' || action === 'unarchive') {
    const from = action === 'archive' ? lists.active : lists.archived;
    const to = action === 'archive' ? lists.archived : lists.active;
    const moved = from
      .filter(hit)
      .map((item) => ({ ...item, read: true, archived: action === 'archive' }));
    const kept = from.filter((item) => !hit(item));
    const grown = [...to, ...moved].sort(newestFirst);
    return action === 'archive'
      ? { active: kept, archived: grown }
      : { active: grown, archived: kept };
  }
  const mark = (item: CentreItem) => (hit(item) ? { ...item, read: action === 'read' } : item);
  return { active: lists.active.map(mark), archived: lists.archived.map(mark) };
}

/**
 * Filtering happens here, on rows already loaded, so a tap answers at once. The
 * URL still says which filter is on, for reloads and shared links.
 */
export function NotificationCentre({
  active,
  archived,
  unread,
  categories,
  connections,
  nextCursor,
}: Lists & {
  unread: number;
  categories: Array<[string, string]>;
  connections: Array<{ id: string; label: string }>;
  nextCursor: { active: string | null; archived: string | null };
}) {
  const params = useSearchParams();
  const router = useRouter();
  const tab = TABS.find((entry) => entry.id === params.get('tab'))?.id ?? 'all';
  const category = categories.find(([id]) => id === params.get('category'))?.[0];
  const connectionId = connections.find((entry) => entry.id === params.get('connection'))?.id;

  const [, startTransition] = React.useTransition();
  const [loadingOlder, startOlder] = React.useTransition();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [muted, setMuted] = React.useState<string | null>(null);
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => setNow(Date.now()), []);

  // Show the change at once; the server's answer replaces it (or puts it back).
  const base = React.useMemo(() => ({ active, archived }), [active, archived]);
  const [lists, apply] = React.useOptimistic(base, applyChange);

  const shown = filterNotifications(tab === 'archived' ? lists.archived : lists.active, {
    tab,
    category,
    connectionId,
  });
  const unreadIn = (items: CentreItem[]) => items.filter((item) => !item.read).length;
  const unreadNow = Math.max(0, unread + unreadIn(lists.active) - unreadIn(active));
  // Not on arrival: until something changes, the bell's own count is as good.
  const told = React.useRef(unreadNow);
  React.useEffect(() => {
    if (told.current === unreadNow) return;
    told.current = unreadNow;
    window.dispatchEvent(new CustomEvent(UNREAD_EVENT, { detail: unreadNow }));
  }, [unreadNow]);
  const picked = shown.filter((item) => selected.has(item.id)).map((item) => item.id);
  const groups = [...new Set(shown.map((item) => item.group))];

  const act = (ids: Change['ids'], action: BulkAction) =>
    startTransition(async () => {
      apply({ ids, action });
      setSelected(new Set());
      await updateNotificationsAction(ids, action);
    });

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const href = (
    patch: { tab?: string; category?: string; connection?: string },
    cursor?: string,
  ) => {
    const merged = { tab, category, connection: connectionId, cursor, ...patch };
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) {
      if (value && value !== 'all') next.set(key, value);
    }
    const query = next.toString();
    return query ? `/notifications?${query}` : '/notifications';
  };

  const filterLink = (patch: Parameters<typeof href>[0]) => {
    const url = href(patch, params.get('cursor') ?? undefined);
    return {
      href: url,
      onClick: (event: React.MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        setSelected(new Set());
        window.history.replaceState(null, '', url);
      },
    };
  };

  const chip = (on: boolean) =>
    cn(
      'inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm whitespace-nowrap',
      'focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2',
      on ? 'bg-primary text-primary-foreground border-primary' : 'text-muted-foreground',
    );
  // One line that scrolls on a phone, wrapping where there is room.
  const strip =
    '-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden';

  const older = tab === 'archived' ? nextCursor.archived : nextCursor.active;

  return (
    <div className="space-y-3">
      <div className="bg-background sticky top-[var(--header-offset)] z-10 -mx-1 space-y-2 px-1 py-2">
        <nav aria-label="Show" className="bg-muted grid grid-cols-3 rounded-lg p-1 sm:max-w-sm">
          {TABS.map((entry) => (
            <a
              key={entry.id}
              {...filterLink({ tab: entry.id })}
              aria-current={entry.id === tab ? 'page' : undefined}
              className={cn(
                'focus-visible:outline-ring flex h-9 items-center justify-center rounded-md text-sm focus-visible:outline-2',
                entry.id === tab
                  ? 'bg-background text-foreground font-medium shadow-sm'
                  : 'text-muted-foreground',
              )}
            >
              {entry.label}
              {entry.id === 'unread' && unreadNow > 0 ? ` (${unreadNow})` : ''}
            </a>
          ))}
        </nav>
        <nav aria-label="Category" className={strip}>
          <a
            {...filterLink({ category: '' })}
            aria-current={!category ? 'true' : undefined}
            className={chip(!category)}
          >
            Everything
          </a>
          {categories.map(([id, label]) => (
            <a
              key={id}
              {...filterLink({ category: id })}
              aria-current={category === id ? 'true' : undefined}
              className={chip(category === id)}
            >
              {label}
            </a>
          ))}
        </nav>
        {connections.length > 1 ? (
          <nav aria-label="Connection" className={strip}>
            <a {...filterLink({ connection: '' })} className={chip(!connectionId)}>
              All connections
            </a>
            {connections.map((entry) => (
              <a
                key={entry.id}
                {...filterLink({ connection: entry.id })}
                className={chip(connectionId === entry.id)}
              >
                {entry.label}
              </a>
            ))}
          </nav>
        ) : null}
      </div>

      <div role="status" className="text-muted-foreground text-sm empty:hidden">
        {muted ? (
          <p className="bg-muted rounded-md px-3 py-2">
            Alerts like “{muted}” are turned off.{' '}
            <Link href="/settings/notifications" className="text-primary underline">
              Change
            </Link>
          </p>
        ) : null}
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {shown.length === 0 ? (
            <p className="text-muted-foreground px-5 py-10 text-center text-sm">
              {tab === 'unread'
                ? 'You are all caught up.'
                : tab === 'archived'
                  ? 'Nothing is archived.'
                  : 'Nothing to tell you yet. Alerts about budgets, subscriptions and new transactions appear here.'}
            </p>
          ) : (
            <>
              <div className="flex min-h-12 flex-wrap items-center gap-2 border-b px-3 py-1.5">
                {picked.length > 0 ? (
                  <>
                    <span className="text-sm">{picked.length} selected</span>
                    <Button size="sm" variant="outline" onClick={() => act(picked, 'read')}>
                      Mark read
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => act(picked, tab === 'archived' ? 'unarchive' : 'archive')}
                    >
                      {tab === 'archived' ? 'Restore' : 'Archive'}
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={unreadNow === 0}
                    onClick={() => act('all', 'read')}
                  >
                    Mark all read
                  </Button>
                )}
              </div>

              {groups.map((group) => (
                <section key={group} aria-label={group}>
                  <h2 className="text-muted-foreground bg-muted/40 px-4 py-1.5 text-xs font-medium uppercase">
                    {group}
                  </h2>
                  <ul className="divide-border divide-y">
                    {shown
                      .filter((item) => item.group === group)
                      .map((item) => {
                        const flip = () => act([item.id], item.read ? 'unread' : 'read');
                        const move = () =>
                          act([item.id], tab === 'archived' ? 'unarchive' : 'archive');
                        const MoveIcon = tab === 'archived' ? ArchiveRestore : Archive;
                        const ReadIcon = item.read ? Undo2 : Check;
                        return (
                          <SwipeRow
                            key={item.id}
                            start={<ReadIcon className="size-5" />}
                            end={<MoveIcon className="size-5" />}
                            onStart={flip}
                            onEnd={move}
                            className={cn(
                              'flex items-start gap-1 py-2 pr-2 pl-1 sm:items-center sm:pr-3',
                              !item.read && 'shadow-[inset_3px_0_0_var(--primary)]',
                            )}
                          >
                            <label className="flex size-10 shrink-0 cursor-pointer items-center justify-center">
                              <Checkbox
                                aria-label={`Select: ${item.title}`}
                                checked={selected.has(item.id)}
                                onChange={() => toggle(item.id)}
                              />
                            </label>
                            <span className="bg-muted mt-1 flex size-8 shrink-0 items-center justify-center rounded-full sm:mt-0 [&>svg]:mt-0">
                              <NotificationIcon item={item} />
                            </span>
                            <div className="min-w-0 flex-1 pl-2 sm:flex sm:items-center sm:gap-3">
                              <div className="min-w-0 pt-1 sm:flex-1 sm:pt-0">
                                <p
                                  className={cn(
                                    'text-sm leading-snug break-words',
                                    !item.read && 'font-semibold',
                                  )}
                                >
                                  {!item.read ? <span className="sr-only">Unread: </span> : null}
                                  {item.title}
                                </p>
                                {item.detail ? (
                                  <p className="text-muted-foreground tabular text-xs break-words">
                                    {item.detail}
                                  </p>
                                ) : null}
                                <p className="text-muted-foreground hidden text-xs sm:block">
                                  <time dateTime={item.createdAt} title={item.createdAt}>
                                    {now ? relativeTime(item.createdAt, now) : ''}
                                  </time>
                                  {item.resolved ? ' · Resolved' : ''}
                                </p>
                              </div>
                              <div className="flex items-center">
                                <p className="text-muted-foreground mr-auto text-xs sm:hidden">
                                  <time dateTime={item.createdAt} title={item.createdAt}>
                                    {now ? relativeTime(item.createdAt, now) : ''}
                                  </time>
                                  {item.resolved ? ' · Resolved' : ''}
                                </p>
                                <OpenLink
                                  id={item.id}
                                  direct={item.direct}
                                  onOpen={() => {
                                    if (!item.read) flip();
                                  }}
                                  className="text-primary inline-flex h-10 items-center px-2 text-sm font-medium"
                                >
                                  {item.action}
                                </OpenLink>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="size-10"
                                  aria-label={item.read ? 'Mark as unread' : 'Mark as read'}
                                  onClick={flip}
                                >
                                  <ReadIcon className="size-4" aria-hidden="true" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="size-10"
                                  aria-label={tab === 'archived' ? 'Restore' : 'Archive'}
                                  onClick={move}
                                >
                                  <MoveIcon className="size-4" aria-hidden="true" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="size-10"
                                  aria-label={`Stop alerts like this: ${item.title}`}
                                  onClick={() => {
                                    setMuted(item.title);
                                    startTransition(() => muteKindAction(item.kind));
                                  }}
                                >
                                  <BellOff className="size-4" aria-hidden="true" />
                                </Button>
                              </div>
                            </div>
                          </SwipeRow>
                        );
                      })}
                  </ul>
                </section>
              ))}
            </>
          )}
        </CardContent>
      </Card>

      {older ? (
        <div className="text-center">
          <Button
            variant="outline"
            size="sm"
            disabled={loadingOlder}
            onClick={() => startOlder(() => router.push(href({}, older)))}
          >
            {loadingOlder ? 'Loading…' : 'Older notifications'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
