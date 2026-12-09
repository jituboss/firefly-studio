import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Mail, Plus, Smartphone, FileSpreadsheet } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { listSources, sourceStats } from '@/server/ingest/sources';
import { getEnv } from '@/lib/env';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CopyField } from '@/components/capture/copy-button';
import { timeAgo } from '@/lib/ingest/format';

export const metadata: Metadata = { title: 'Capture sources' };
export const dynamic = 'force-dynamic';

const STATE = {
  active: { label: 'Active', variant: 'income' as const },
  dry_run: { label: 'Dry run', variant: 'warning' as const },
  paused: { label: 'Paused', variant: 'secondary' as const },
};

export default async function SourcesPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const demo = await isDemoSession();
  const sources = await listSources(session.user.id);
  const stats = await Promise.all(sources.map((s) => sourceStats(session.user.id, s.id)));
  const endpoint = `${getEnv().APP_URL.replace(/\/$/, '')}/api/capture/sms`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground max-w-prose text-sm">
          A source is one door into your ledger — a phone forwarding bank texts. Each has its own
          private token, so you can switch one off without touching the others. AI assistants
          connect under Agents instead.
        </p>
        {demo ? null : (
          <Button asChild>
            <Link href="/capture/sources/new">
              <Plus className="size-4" aria-hidden="true" />
              Add a source
            </Link>
          </Button>
        )}
      </div>

      {sources.length > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {sources.map((source, i) => {
            const state = STATE[source.status];
            const s = stats[i]!;
            return (
              <li key={source.id}>
                <Link
                  href={`/capture/sources/${source.id}`}
                  className="bg-card hover:border-primary/40 focus-visible:outline-ring block h-full space-y-4 rounded-2xl border p-5 transition-colors focus-visible:outline-2"
                >
                  <div className="flex items-start gap-3">
                    <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
                      <Smartphone className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{source.label}</p>
                      <p className="text-muted-foreground truncate text-xs">
                        Books into {source.connectionLabel} · token {source.tokenHint}
                      </p>
                    </div>
                    <Badge variant={state.variant}>{state.label}</Badge>
                  </div>
                  <dl className="grid grid-cols-3 gap-2 text-center">
                    {[
                      ['Booked', s.booked],
                      ['Skipped', s.skipped + s.duplicate],
                      ['Need you', s.needsInput + s.failed],
                    ].map(([label, n]) => (
                      <div key={label as string} className="bg-muted/50 rounded-lg py-2">
                        <dd className="text-lg leading-none font-semibold tabular-nums">{n}</dd>
                        <dt className="text-muted-foreground mt-1 text-[11px]">{label}</dt>
                      </div>
                    ))}
                  </dl>
                  <p className="text-muted-foreground text-xs">
                    {source.lastReceivedAt
                      ? `Last message ${timeAgo(source.lastReceivedAt)}`
                      : 'Nothing received yet'}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="bg-card rounded-2xl border border-dashed p-10 text-center">
          <span className="bg-muted text-muted-foreground mx-auto flex size-12 items-center justify-center rounded-full">
            <Smartphone className="size-6" aria-hidden="true" />
          </span>
          <p className="mt-3 font-medium">No sources yet</p>
          <p className="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
            Add your phone and your bank texts start turning into transactions.
          </p>
        </div>
      )}

      <section aria-labelledby="coming" className="space-y-3">
        <h2
          id="coming"
          className="text-muted-foreground text-xs font-medium tracking-wide uppercase"
        >
          More ways in, on the way
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            [
              Mail,
              'Email alerts',
              'Forward transaction emails from your bank — read the same way as a text.',
            ],
            [
              FileSpreadsheet,
              'Statements',
              'Upload a bank or wallet statement and reconcile it against what was captured.',
            ],
          ].map(([Icon, title, body]) => {
            const I = Icon as typeof Mail;
            return (
              <div
                key={title as string}
                className="bg-card/50 flex items-start gap-3 rounded-xl border border-dashed p-4"
              >
                <span className="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-lg">
                  <I className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-medium">
                    {title as string}{' '}
                    <Badge variant="outline" className="ml-1.5">
                      Soon
                    </Badge>
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-sm">{body as string}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {sources.length > 0 ? (
        <section className="bg-card space-y-3 rounded-2xl border p-5">
          <p className="text-sm font-medium">The address every source sends to</p>
          <CopyField label="URL" value={endpoint} />
        </section>
      ) : null}
    </div>
  );
}
