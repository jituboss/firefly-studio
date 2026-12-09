'use client';

import * as React from 'react';
import { CheckCircle2, Radio } from 'lucide-react';
import { STATUS_META } from '@/lib/ingest/format';
import type { MessageStatus } from '@/lib/ingest/types';
import { cn } from '@/lib/utils';

interface Pulse {
  lastReceivedAt: string | null;
  latest: { id: string; status: MessageStatus; reason: string | null } | null;
}

/**
 * "Waiting for the first message…" — polls the source and flips to a result the moment anything arrives.
 * Only messages that land AFTER the page opened count, so an old one cannot fake a working setup.
 */
export function LiveStatus({
  sourceId,
  initialLastReceivedAt,
}: {
  sourceId: string;
  initialLastReceivedAt: string | null;
}) {
  const [pulse, setPulse] = React.useState<Pulse | null>(null);
  const baseline = React.useRef(initialLastReceivedAt);

  React.useEffect(() => {
    let stop = false;
    async function poll() {
      try {
        const response = await fetch(`/api/capture/pulse?source=${sourceId}`, {
          cache: 'no-store',
        });
        if (response.ok && !stop) setPulse((await response.json()) as Pulse);
      } catch {
        /* a dropped poll is not an error worth showing */
      }
    }
    void poll();
    const timer = window.setInterval(poll, 3000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [sourceId]);

  const heard = !!pulse?.lastReceivedAt && pulse.lastReceivedAt !== baseline.current;
  const status = pulse?.latest?.status;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-4 rounded-xl border p-4 transition-colors',
        heard ? 'border-income/40 bg-income-muted/60' : 'bg-muted/40',
      )}
    >
      <span className="relative flex size-10 shrink-0 items-center justify-center">
        {!heard ? (
          <span
            aria-hidden="true"
            className="bg-primary/25 absolute inset-0 animate-ping rounded-full"
          />
        ) : null}
        <span
          className={cn(
            'relative flex size-10 items-center justify-center rounded-full',
            heard ? 'bg-income text-income-foreground' : 'bg-primary/15 text-primary',
          )}
        >
          {heard ? (
            <CheckCircle2 className="size-5" aria-hidden="true" />
          ) : (
            <Radio className="size-5" aria-hidden="true" />
          )}
        </span>
      </span>
      <div className="min-w-0">
        {heard ? (
          <>
            <p className="font-medium">It works — a message just arrived.</p>
            <p className="text-muted-foreground text-sm">
              {status
                ? `${STATUS_META[status].label}: ${pulse?.latest?.reason ?? STATUS_META[status].hint}`
                : 'Check the inbox.'}
            </p>
          </>
        ) : (
          <>
            <p className="font-medium">Waiting for the first message…</p>
            <p className="text-muted-foreground text-sm">
              Send a test below, or text yourself a line from your bank.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
