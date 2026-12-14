'use client';

import * as React from 'react';
import { runFireflyCronAction } from '@/server/firefly/cron-actions';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

/** E18-05 — Firefly's recurring transactions and auto-budgets only run from its cron. */
export function CronPanel() {
  const [enabled, setEnabled] = React.useState(false);
  const [token, setToken] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [pending, startTransition] = React.useTransition();

  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <p className="text-sm font-medium">Run Firefly&rsquo;s scheduled jobs</p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
            className="accent-primary size-4"
          />
          Let me trigger them from here
        </label>
        {enabled ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              startTransition(async () => {
                const result = await runFireflyCronAction(token);
                setMessage(result.error ?? result.notice ?? '');
                setToken('');
              });
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="cli-token" className="text-xs">
                Command line token (Firefly III → Profile)
              </Label>
              <Input
                id="cli-token"
                type="password"
                autoComplete="off"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                className="w-72"
              />
            </div>
            <Button type="submit" size="sm" disabled={pending || !token}>
              Run now
            </Button>
          </form>
        ) : null}
        <p role="status" className="text-muted-foreground text-xs">
          {message || 'The token is used once and not stored.'}
        </p>
      </CardContent>
    </Card>
  );
}
