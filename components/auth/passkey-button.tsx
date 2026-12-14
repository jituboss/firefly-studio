'use client';

import * as React from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { KeyRound } from 'lucide-react';
import {
  beginPasskeyMfaAction,
  beginPasskeySignInAction,
  finishPasskeyMfaAction,
  finishPasskeySignInAction,
} from '@/server/auth/passkey-actions';
import { Button } from '@/components/ui/button';
import { FormMessage } from '@/components/auth/form-shell';

const noStore = () => () => {};

/** Signs in with a passkey, or answers the second step with one. */
export function PasskeyButton({ step }: { step: 'sign-in' | 'second-factor' }) {
  // Only offered where the browser can do it: HTTPS or localhost.
  const supported = React.useSyncExternalStore(
    noStore,
    () => Boolean(window.PublicKeyCredential),
    () => false,
  );
  const [error, setError] = React.useState('');
  const [pending, startTransition] = React.useTransition();
  const begin = step === 'sign-in' ? beginPasskeySignInAction : beginPasskeyMfaAction;
  const finish = step === 'sign-in' ? finishPasskeySignInAction : finishPasskeyMfaAction;

  if (!supported) return null;

  const run = () =>
    startTransition(async () => {
      setError('');
      const start = await begin();
      if (!start.options) {
        setError(start.error ?? 'Try again.');
        return;
      }
      let response;
      try {
        response = await startAuthentication({ optionsJSON: start.options });
      } catch {
        // Closing the browser's own prompt lands here; nothing went wrong.
        return;
      }
      const result = await finish(response);
      if (result?.error) setError(result.error);
    });

  return (
    <div className="mt-3 space-y-2">
      <Button type="button" variant="outline" className="w-full" onClick={run} disabled={pending}>
        <KeyRound className="size-4" aria-hidden="true" />
        {step === 'sign-in' ? 'Sign in with a passkey' : 'Use a passkey instead'}
      </Button>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </div>
  );
}
