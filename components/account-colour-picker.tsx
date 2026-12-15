'use client';

import * as React from 'react';
import { setAccountColourAction } from '@/server/account-appearance-actions';
import { ACCOUNT_COLOURS } from '@/lib/account-appearance';
import { cn } from '@/lib/utils';

export function AccountColourPicker({ accountId, colour }: { accountId: string; colour?: string }) {
  const [pending, startTransition] = React.useTransition();
  const [shown, setShown] = React.useOptimistic(colour ?? '');

  const pick = (id: string) =>
    startTransition(async () => {
      setShown(id);
      await setAccountColourAction(accountId, id);
    });

  return (
    <fieldset className="flex flex-wrap items-center gap-1.5 max-sm:gap-2" disabled={pending}>
      <legend className="sr-only">Account colour</legend>
      <button
        type="button"
        onClick={() => pick('')}
        aria-pressed={!shown}
        className={cn(
          'text-muted-foreground rounded-full border px-2 text-xs max-sm:px-3 max-sm:py-1.5',
          !shown && 'border-foreground',
        )}
      >
        No colour
      </button>
      {ACCOUNT_COLOURS.map((entry) => (
        <button
          key={entry.id}
          type="button"
          aria-label={entry.label}
          aria-pressed={shown === entry.id}
          onClick={() => pick(entry.id)}
          className={cn(
            'size-5 rounded-full border-2 border-transparent max-sm:size-7',
            shown === entry.id && 'border-foreground',
          )}
          style={{ backgroundColor: entry.value }}
        />
      ))}
    </fieldset>
  );
}
