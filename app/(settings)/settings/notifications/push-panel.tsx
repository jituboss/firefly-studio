'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { FormMessage } from '@/components/auth/form-shell';
import {
  registerDeviceAction,
  removeDeviceAction,
  testPushAction,
  type PushState,
} from '@/server/push/actions';
import type { PushWebConfig } from '@/server/push/config';

interface Device {
  id: string;
  label: string;
  current: boolean;
  disabled: boolean;
  lastSeen: string;
}

/** Permission is only ever asked from this click, never on page load. */
async function deviceToken(config: PushWebConfig): Promise<string> {
  // Loaded on demand so no other page pays for the SDK.
  const [{ initializeApp, getApps }, { getMessaging, getToken, isSupported }] = await Promise.all([
    import('firebase/app'),
    import('firebase/messaging'),
  ]);
  if (!(await isSupported())) {
    throw new Error(
      'This browser cannot receive push. On an iPhone, add Firefly Studio to the home screen first.',
    );
  }
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Notifications are blocked for this site in your browser settings.');
  }
  const { vapidKey, ...options } = config;
  const app = getApps()[0] ?? initializeApp(options);
  const registration = await navigator.serviceWorker.register('/sw.js');
  return getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
}

export function PushPanel({
  config,
  devices,
  isDemo,
}: {
  config: PushWebConfig | null;
  devices: Device[];
  isDemo: boolean;
}) {
  const router = useRouter();
  const [state, setState] = React.useState<PushState>({});
  const [pending, startTransition] = React.useTransition();

  if (!config) {
    return (
      <p className="text-muted-foreground text-sm">
        Push is not set up on this server. The operator can enable it with a Firebase project
        (docs/PUSH.md). In-app and email notifications work without it.
      </p>
    );
  }
  if (isDemo) {
    return (
      <p className="text-muted-foreground text-sm">Push is off for the shared demo account.</p>
    );
  }

  const enable = () =>
    startTransition(async () => {
      try {
        setState(await registerDeviceAction(await deviceToken(config)));
        router.refresh();
      } catch (error) {
        setState({ error: error instanceof Error ? error.message : 'Could not turn push on.' });
      }
    });

  return (
    <div className="space-y-3">
      {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      {state.notice ? <FormMessage tone="notice">{state.notice}</FormMessage> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={enable} disabled={pending}>
          Turn on push on this device
        </Button>
        {devices.length > 0 ? (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => startTransition(async () => setState(await testPushAction()))}
          >
            Send a test
          </Button>
        ) : null}
      </div>
      <ul className="divide-border divide-y">
        {devices.map((device) => (
          <li key={device.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm">
                {device.label}
                {device.current ? ' (this device)' : ''}
              </p>
              <p className="text-muted-foreground text-xs">
                Last seen {device.lastSeen}
                {device.disabled ? ' · stopped responding' : ''}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${device.label}`}
              onClick={() => startTransition(() => removeDeviceAction(device.id))}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
