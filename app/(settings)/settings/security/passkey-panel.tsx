'use client';

import * as React from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import {
  beginPasskeyAction,
  finishPasskeyAction,
  removePasskeyAction,
} from '@/server/auth/passkey-actions';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { FormMessage } from '@/components/auth/form-shell';
import { passkeyFailure } from '@/lib/passkey-error';

export function PasskeyPanel({
  keys,
}: {
  keys: Array<{ id: string; name: string; added: string; used: string | null }>;
}) {
  const [name, setName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState('');
  const [pending, startTransition] = React.useTransition();

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      setError('');
      const start = await beginPasskeyAction(password);
      if (!start.options) {
        setError(start.error ?? 'Try again.');
        return;
      }
      let response;
      try {
        response = await startRegistration({ optionsJSON: start.options });
      } catch (cause) {
        setError(passkeyFailure(cause, start.options.rp.id, window.isSecureContext));
        return;
      }
      const result = await finishPasskeyAction(response, name);
      if (result.error) setError(result.error);
      else {
        setName('');
        setPassword('');
      }
    });
  };

  const remove = (id: string) =>
    startTransition(async () => {
      setError('');
      const result = await removePasskeyAction(id, password);
      if (result.error) setError(result.error);
      else setPassword('');
    });

  return (
    <div className="space-y-4">
      {keys.length > 0 ? (
        <ul className="divide-border divide-y">
          {keys.map((key) => (
            <li key={key.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{key.name}</p>
                <p className="text-muted-foreground text-xs">
                  Added {key.added}
                  {key.used ? ` · last used ${key.used}` : ''}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending || !password}
                onClick={() => remove(key.id)}
                aria-label={`Remove ${key.name}`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={add} className="grid items-end gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="passkey-name">Name</Label>
          <Input
            id="passkey-name"
            value={name}
            maxLength={100}
            placeholder="My laptop"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="passkey-password">Your password</Label>
          <Input
            id="passkey-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={pending}>
          Add a passkey
        </Button>
      </form>
      {keys.length > 0 ? (
        <p className="text-muted-foreground text-xs">Enter your password to remove one.</p>
      ) : null}
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </div>
  );
}
