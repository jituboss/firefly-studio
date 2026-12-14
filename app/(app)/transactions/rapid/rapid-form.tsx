'use client';

import * as React from 'react';
import { quickAddAction } from '@/server/firefly/quick-actions';
import { parseQueue, quickEntry, type QuickEntry } from '@/lib/quick-entry';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

const newId = () => `studio-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

interface Line {
  entry: QuickEntry;
  state: 'saved' | 'waiting' | 'rejected';
  note?: string;
}

export function RapidForm({
  storageKey,
  today,
  accounts,
  categories,
}: {
  storageKey: string;
  today: string;
  accounts: Array<{ id: string; name: string }>;
  categories: string[];
}) {
  const [lines, setLines] = React.useState<Line[]>([]);
  const [problem, setProblem] = React.useState('');
  const description = React.useRef<HTMLInputElement>(null);
  const form = React.useRef<HTMLFormElement>(null);
  /** One send at a time, so a replay cannot race the entry that queued it. */
  const chain = React.useRef(Promise.resolve());

  const readQueue = React.useCallback(
    () => parseQueue(window.localStorage.getItem(storageKey)),
    [storageKey],
  );
  const writeQueue = React.useCallback(
    (queue: QuickEntry[]) => window.localStorage.setItem(storageKey, JSON.stringify(queue)),
    [storageKey],
  );

  const show = React.useCallback((line: Line) => {
    setLines((all) => [line, ...all.filter((other) => other.entry.id !== line.entry.id)]);
  }, []);

  const send = React.useCallback(
    (entry: QuickEntry, replay: boolean) => {
      chain.current = chain.current.then(async () => {
        // Already dealt with by an earlier flush.
        if (!readQueue().some((queued) => queued.id === entry.id)) return;
        const result = await quickAddAction(entry, replay).catch(() => ({
          status: 'retry' as const,
          error: 'No connection.',
        }));
        if (result.status !== 'retry') {
          writeQueue(readQueue().filter((queued) => queued.id !== entry.id));
        }
        show({
          entry,
          state: result.status === 'retry' ? 'waiting' : result.status,
          note: result.status === 'saved' ? undefined : result.error,
        });
      });
    },
    [readQueue, writeQueue, show],
  );

  React.useEffect(() => {
    const flush = () => {
      for (const entry of readQueue()) send(entry, true);
    };
    flush();
    window.addEventListener('online', flush);
    const timer = setInterval(flush, 60_000);
    return () => {
      window.removeEventListener('online', flush);
      clearInterval(timer);
    };
  }, [readQueue, send]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = quickEntry.safeParse({ id: newId(), ...Object.fromEntries(data) });
    if (!parsed.success) {
      setProblem(`Check the ${String(parsed.error.issues[0]?.path[0] ?? 'entry')}.`);
      return;
    }
    setProblem('');
    writeQueue([...readQueue(), parsed.data]);
    show({ entry: parsed.data, state: 'waiting' });
    send(parsed.data, false);
    // Date and account stay; what differs from one receipt to the next clears.
    for (const name of ['description', 'amount', 'destination', 'category']) {
      (form.current?.elements.namedItem(name) as HTMLInputElement).value = '';
    }
    description.current?.focus();
  }

  return (
    <>
      <Card>
        <CardContent className="p-5">
          <form ref={form} onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sourceId">From account</Label>
              <Select id="sourceId" name="sourceId">
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="date">Date</Label>
              <Input id="date" name="date" type="date" defaultValue={today} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="description">Description</Label>
              <Input ref={description} id="description" name="description" required autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="amount">Amount</Label>
              <Input id="amount" name="amount" inputMode="decimal" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="destination">Payee</Label>
              <Input id="destination" name="destination" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="category">Category</Label>
              <Input id="category" name="category" list="rapid-categories" />
              <datalist id="rapid-categories">
                {categories.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
            <div className="flex items-center gap-3 sm:col-span-2">
              <Button type="submit" disabled={accounts.length === 0}>
                Save
              </Button>
              <span role="alert" className="text-expense text-sm">
                {problem}
              </span>
            </div>
          </form>
        </CardContent>
      </Card>

      <ul aria-live="polite" className="space-y-1">
        {lines.map((line) => (
          <li key={line.entry.id} className="flex justify-between gap-3 text-sm">
            <span className="truncate">
              {line.entry.description} · {line.entry.amount}
            </span>
            <span className={line.state === 'rejected' ? 'text-expense' : 'text-muted-foreground'}>
              {line.state === 'saved' ? 'Saved' : null}
              {line.state === 'waiting' ? (line.note ? 'Waiting to send' : 'Sending…') : null}
              {line.state === 'rejected' ? line.note : null}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
