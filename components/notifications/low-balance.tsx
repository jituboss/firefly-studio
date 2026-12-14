'use client';

import * as React from 'react';
import { setLowBalanceFloorAction } from '@/server/notifications/actions';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

/** E27 — tell me when this account drops below a figure. Empty turns it off. */
export function LowBalanceFloor({ accountId, floor }: { accountId: string; floor: string }) {
  const [value, setValue] = React.useState(floor);
  const [message, setMessage] = React.useState('');
  const [pending, startTransition] = React.useTransition();

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await setLowBalanceFloorAction(accountId, value);
          setMessage(result.error ?? result.notice ?? '');
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="low-balance" className="text-muted-foreground text-xs">
          Alert me below
        </Label>
        <Input
          id="low-balance"
          inputMode="decimal"
          className="h-8 w-32"
          placeholder="Off"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        Save
      </Button>
      <p role="status" className="text-muted-foreground text-xs">
        {message}
      </p>
    </form>
  );
}
