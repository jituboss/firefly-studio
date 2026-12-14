'use client';

import * as React from 'react';
import { Archive, ArchiveRestore, BellOff, Check, Undo2 } from 'lucide-react';
import { muteKindAction, updateNotificationsAction } from '@/server/notifications/actions';
import type { BulkAction } from '@/server/notifications/service';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { NotificationView } from '@/lib/notifications/view';
import { cn } from '@/lib/utils';
import { NotificationIcon, relativeTime } from './item';

type Item = NotificationView & { group: string };

export function NotificationList({ items, archived }: { items: Item[]; archived: boolean }) {
  const [pending, startTransition] = React.useTransition();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => setNow(Date.now()), []);

  // Show the change at once; the server's answer replaces it (or puts it back).
  const [shown, apply] = React.useOptimistic(
    items,
    (list, change: { ids: string[]; action: BulkAction }) => {
      const hit = new Set(change.ids);
      if (change.action === 'archive' || change.action === 'unarchive') {
        return list.filter((item) => !hit.has(item.id));
      }
      return list.map((item) =>
        hit.has(item.id) ? { ...item, read: change.action === 'read' } : item,
      );
    },
  );

  const act = (ids: string[], action: BulkAction) =>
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

  const groups = [...new Set(shown.map((item) => item.group))];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        {selected.size > 0 ? (
          <>
            <span className="text-sm">{selected.size} selected</span>
            <Button size="sm" variant="outline" onClick={() => act([...selected], 'read')}>
              Mark read
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => act([...selected], archived ? 'unarchive' : 'archive')}
            >
              {archived ? 'Restore' : 'Archive'}
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending || !shown.some((item) => !item.read)}
            onClick={() => startTransition(() => updateNotificationsAction('all', 'read'))}
          >
            Mark all read
          </Button>
        )}
      </div>

      {groups.map((group) => (
        <section key={group} aria-label={group}>
          <h2 className="text-muted-foreground px-4 pt-4 pb-1 text-xs font-medium uppercase">
            {group}
          </h2>
          <ul className="divide-border divide-y">
            {shown
              .filter((item) => item.group === group)
              .map((item) => (
                <li key={item.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                  <Checkbox
                    className="mt-0.5"
                    aria-label={`Select: ${item.title}`}
                    checked={selected.has(item.id)}
                    onChange={() => toggle(item.id)}
                  />
                  <NotificationIcon item={item} />
                  <div className="min-w-[12rem] flex-1">
                    <p className={cn('text-sm', !item.read && 'font-semibold')}>
                      {!item.read ? <span className="sr-only">Unread: </span> : null}
                      {item.title}
                    </p>
                    {item.detail ? (
                      <p className="text-muted-foreground tabular text-xs">{item.detail}</p>
                    ) : null}
                    <p className="text-muted-foreground text-xs">
                      <time dateTime={item.createdAt} title={item.createdAt}>
                        {now ? relativeTime(item.createdAt, now) : ''}
                      </time>
                      {item.resolved ? ' · Resolved' : ''}
                    </p>
                  </div>
                  <div className="ml-auto flex items-center gap-1">
                    <a
                      href={`/notifications/${item.id}/open`}
                      className="text-primary px-2 text-sm underline"
                    >
                      {item.action}
                    </a>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      aria-label={item.read ? 'Mark as unread' : 'Mark as read'}
                      onClick={() => act([item.id], item.read ? 'unread' : 'read')}
                    >
                      {item.read ? (
                        <Undo2 className="size-4" aria-hidden="true" />
                      ) : (
                        <Check className="size-4" aria-hidden="true" />
                      )}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      aria-label={archived ? 'Restore' : 'Archive'}
                      onClick={() => act([item.id], archived ? 'unarchive' : 'archive')}
                    >
                      {archived ? (
                        <ArchiveRestore className="size-4" aria-hidden="true" />
                      ) : (
                        <Archive className="size-4" aria-hidden="true" />
                      )}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      aria-label={`Stop alerts like this: ${item.title}`}
                      onClick={() => startTransition(() => muteKindAction(item.kind))}
                    >
                      <BellOff className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
