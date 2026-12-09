'use client';

import * as React from 'react';
import { Apple, Bot, Terminal } from 'lucide-react';
import { CopyButton, CopyField } from '@/components/capture/copy-button';
import { cn } from '@/lib/utils';

type Platform = 'iphone' | 'android' | 'other';

const PLATFORMS: {
  id: Platform;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'iphone', label: 'iPhone', icon: Apple },
  { id: 'android', label: 'Android', icon: Bot },
  { id: 'other', label: 'Anything else', icon: Terminal },
];

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      <span
        className="bg-border absolute top-7 bottom-0 left-[13px] w-px group-last:hidden"
        aria-hidden="true"
      />
      <span className="bg-primary text-primary-foreground z-10 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
        <p className="text-sm font-medium">{title}</p>
        {children ? (
          <div className="text-muted-foreground space-y-2 text-sm leading-relaxed">{children}</div>
        ) : null}
      </div>
    </li>
  );
}

const K = ({ children }: { children: React.ReactNode }) => (
  <kbd className="bg-muted text-foreground rounded border px-1.5 py-0.5 font-mono text-[11px]">
    {children}
  </kbd>
);

/** The same three values every platform needs, plus the guide for the platform the person picked. */
export function SetupGuide({ endpoint, token }: { endpoint: string; token: string | null }) {
  const [platform, setPlatform] = React.useState<Platform>('iphone');
  const shownToken = token ?? 'YOUR_TOKEN';
  const body = '{"sms": "<the message text>", "sender": "<who sent it>"}';
  const curl = `curl -X POST '${endpoint}' \\\n  -H 'Authorization: Bearer ${shownToken}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"sms": "Your card ending 1234 spent Tk 250.00 at Test Shop on 12-Mar-26"}'`;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-2">
        <CopyField label="Address (URL)" value={endpoint} />
        <CopyField label="Header · Authorization" value={`Bearer ${shownToken}`} secret />
      </div>
      {!token ? (
        <p className="text-muted-foreground text-xs">
          The token is only shown when it is created. Lost it? Make a new one under this source’s
          settings — the old one stops working at once.
        </p>
      ) : null}

      <div
        role="tablist"
        aria-label="Phone type"
        className="bg-muted/60 inline-flex gap-1 rounded-lg p-1"
      >
        {PLATFORMS.map((p) => {
          const Icon = p.icon;
          return (
            <button
              key={p.id}
              role="tab"
              aria-selected={platform === p.id}
              onClick={() => setPlatform(p.id)}
              className={cn(
                'focus-visible:outline-ring flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors focus-visible:outline-2',
                platform === p.id
                  ? 'bg-background text-foreground font-medium shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              type="button"
            >
              <Icon className="size-4" aria-hidden="true" />
              {p.label}
            </button>
          );
        })}
      </div>

      {platform === 'iphone' ? (
        <ol className="group space-y-0" aria-label="iPhone setup">
          <Step n={1} title="Open Shortcuts and start an automation">
            <p>
              <K>Shortcuts</K> → <K>Automation</K> → <K>+</K> → choose <K>Message</K> (“When I get a
              message”).
            </p>
          </Step>
          <Step n={2} title="Choose which messages to send">
            <p>
              Under <K>Sender</K>, add your bank and wallet names (as they appear above the
              message). Keep the list to money senders so personal chats are never sent.
            </p>
          </Step>
          <Step n={3} title="Run it without asking">
            <p>
              Tap <K>Next</K>, then set <K>Run Immediately</K> and turn <K>Notify When Run</K> off.
              Otherwise iOS asks you to approve every message.
            </p>
          </Step>
          <Step n={4} title="Add the “Get Contents of URL” action">
            <p>
              Create a blank automation, add <K>Get Contents of URL</K>, and fill it in:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>URL: the address above</li>
              <li>
                <K>Show More</K> → Method <K>POST</K>
              </li>
              <li>
                Headers: <K>Authorization</K> = <code className="font-mono text-xs">Bearer …</code>{' '}
                (copy it above), and <K>Content-Type</K> ={' '}
                <code className="font-mono text-xs">application/json</code>
              </li>
              <li>
                Request Body <K>JSON</K> → add a <K>Text</K> field named{' '}
                <code className="font-mono text-xs">sms</code> and, for its value, tap the field and
                choose the <K>Message</K> variable’s <K>Content</K>. Optionally add{' '}
                <code className="font-mono text-xs">sender</code> = the message’s <K>Sender</K>.
              </li>
            </ul>
          </Step>
          <Step n={5} title="Send yourself a test">
            <p>
              Use <K>Send a test</K> below, or text yourself a line from your bank. Apple moves
              these menus around between versions; the names above are for iOS 17 and later.
            </p>
          </Step>
        </ol>
      ) : null}

      {platform === 'android' ? (
        <ol className="group space-y-0" aria-label="Android setup">
          <Step n={1} title="Pick an app that can forward SMS to a web address">
            <p>
              Android has no built-in SMS forwarding. Use an SMS-forwarder app that can call a
              webhook, or a general automation app (Tasker, MacroDroid, Automate…) with an “SMS
              received” trigger and an “HTTP request” action. Apps that read SMS are restricted on
              Google Play, so some are installed from their own site.
            </p>
          </Step>
          <Step n={2} title="Trigger on money senders only">
            <p>
              Filter by sender (your bank or wallet) so private conversations are never forwarded.
            </p>
          </Step>
          <Step n={3} title="Make the request">
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Method <K>POST</K> to the address above
              </li>
              <li>
                Header <K>Authorization</K>: <code className="font-mono text-xs">Bearer …</code>{' '}
                (copy it above)
              </li>
              <li>
                Header <K>Content-Type</K>:{' '}
                <code className="font-mono text-xs">application/json</code>
              </li>
              <li>Body, using your app’s placeholders for the message text and sender:</li>
            </ul>
            <div className="bg-muted/60 flex items-center gap-2 rounded-lg border py-1 pr-1 pl-3">
              <code className="min-w-0 flex-1 truncate font-mono text-xs">{body}</code>
              <CopyButton value={body} />
            </div>
            <p>
              Not every app can send JSON. Plain text works too: send the message text alone as the
              body, or a form with <code className="font-mono text-xs">message</code> and{' '}
              <code className="font-mono text-xs">from</code>.
            </p>
          </Step>
          <Step n={4} title="Send a test">
            <p>
              Use <K>Send a test</K> below, then text yourself a line from your bank.
            </p>
          </Step>
        </ol>
      ) : null}

      {platform === 'other' ? (
        <div className="space-y-3">
          <p className="text-muted-foreground text-sm">
            Anything that can make an HTTP request works — a script on a home server, a Raspberry Pi
            with a GSM modem, a mail-to-webhook service. Send the message text; the server does the
            rest.
          </p>
          <div className="relative">
            <pre className="bg-muted/60 overflow-x-auto rounded-lg border p-4 pr-24 font-mono text-xs leading-relaxed">
              {curl}
            </pre>
            <div className="absolute top-2 right-2">
              <CopyButton value={curl} />
            </div>
          </div>
          <p className="text-muted-foreground text-xs">
            Accepted bodies: JSON with <code className="font-mono">sms</code>,{' '}
            <code className="font-mono">message</code>, <code className="font-mono">text</code> or{' '}
            <code className="font-mono">body</code> (and optionally{' '}
            <code className="font-mono">sender</code>), a form with the same names, or the plain
            text itself.
          </p>
        </div>
      ) : null}
    </div>
  );
}
