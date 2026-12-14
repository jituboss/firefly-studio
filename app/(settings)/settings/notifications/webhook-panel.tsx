'use client';

import * as React from 'react';
import { setWebhookAction } from '@/server/notifications/webhook-actions';
import { Button } from '@/components/ui/button';
import { FormMessage } from '@/components/auth/form-shell';

export function WebhookPanel({ enabled, address }: { enabled: boolean; address: string }) {
  const [error, setError] = React.useState('');
  const [pending, startTransition] = React.useTransition();
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-xs">
        Changes made outside Studio are found within five minutes. With this on, Firefly III tells
        Studio straight away. It creates a webhook in your Firefly III, which must be able to reach{' '}
        <span className="break-all">{address}</span>.
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError((await setWebhookAction(!enabled)).error ?? '');
          })
        }
      >
        {enabled ? 'Turn off instant updates' : 'Turn on instant updates'}
      </Button>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </div>
  );
}
