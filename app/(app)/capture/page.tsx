import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, CheckCircle2, Inbox, MinusCircle, Radio, TriangleAlert } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { listSources, sourceStats } from '@/server/ingest/sources';
import { listMessages } from '@/server/ingest/messages';
import { Ledger } from '@/server/ingest/firefly';
import { Button } from '@/components/ui/button';
import { MessageCard, type MessageView } from '@/components/capture/message-card';
import { cn } from '@/lib/utils';
import { timeAgo } from '@/lib/ingest/format';
import type { MessageStatus } from '@/lib/ingest/types';

export const metadata: Metadata = { title: 'Capture' };
export const dynamic = 'force-dynamic';

const FILTERS: { id: string; label: string; statuses?: MessageStatus[] }[] = [
  { id: 'attention', label: 'Needs you', statuses: ['needs_input', 'failed'] },
  { id: 'booked', label: 'Booked', statuses: ['booked'] },
  { id: 'skipped', label: 'Skipped', statuses: ['skipped', 'duplicate'] },
  { id: 'all', label: 'Everything' },
];
const PAGE = 20;

function Tile({
  icon: Icon,
  label,
  value,
  tone,
  href,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  tone: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="bg-card hover:bg-accent/40 focus-visible:outline-ring group flex items-center gap-3 rounded-xl border p-4 transition-colors focus-visible:outline-2"
    >
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full', tone)}>
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span>
        <span className="block text-2xl leading-none font-semibold tabular-nums">
          {value.toLocaleString()}
        </span>
        <span className="text-muted-foreground mt-1 block text-xs">{label} · 30 days</span>
      </span>
    </Link>
  );
}

export default async function CaptureInbox({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const params = await searchParams;
  const filter = FILTERS.find((f) => f.id === params.filter) ?? FILTERS[0]!;
  const page = Math.max(1, Number.parseInt(String(params.page ?? '1'), 10) || 1);

  const sources = await listSources(session.user.id);
  if (sources.length === 0) return <Welcome demo={await isDemoSession()} />;

  const [stats, { rows, total }] = await Promise.all([
    sourceStats(session.user.id),
    listMessages(session.user.id, {
      status: filter.statuses,
      limit: PAGE,
      offset: (page - 1) * PAGE,
    }),
  ]);

  // Account and payee names for the pickers inside each message.
  const ledger = await Ledger.open(session.user.id, sources[0]!.connectionId);
  const directory = ledger ? await ledger.directory() : null;
  const accounts = directory
    ? [...directory.asset, ...directory.liability].sort((a, b) => a.localeCompare(b))
    : [];
  const names = directory
    ? [...new Set([...accounts, ...directory.expense, ...directory.revenue])].sort((a, b) =>
        a.localeCompare(b),
      )
    : [];

  const views: MessageView[] = rows.map((r) => ({
    id: r.id,
    sourceLabel: r.sourceLabel,
    status: r.status,
    skipCode: r.skipCode,
    reason: r.reason,
    parser: r.parser,
    sender: r.sender,
    candidate: r.candidate as MessageView['candidate'],
    trace: r.trace,
    fireflyGroupId: r.fireflyGroupId,
    error: r.error,
    attempts: r.attempts,
    receivedAt: r.receivedAt.toISOString(),
    text: r.text,
  }));
  const lastHeard = sources
    .map((s) => s.lastReceivedAt)
    .filter((d): d is Date => !!d)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile
          icon={CheckCircle2}
          label="Booked"
          value={stats.booked}
          tone="bg-income-muted text-income"
          href="/capture?filter=booked"
        />
        <Tile
          icon={TriangleAlert}
          label="Need you"
          value={stats.needsInput + stats.failed}
          tone="bg-warning-muted text-warning"
          href="/capture?filter=attention"
        />
        <Tile
          icon={MinusCircle}
          label="Skipped"
          value={stats.skipped + stats.duplicate}
          tone="bg-muted text-muted-foreground"
          href="/capture?filter=skipped"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter messages"
          className="bg-muted/60 flex flex-wrap gap-1 rounded-lg p-1"
        >
          {FILTERS.map((f) => (
            <Link
              key={f.id}
              role="tab"
              aria-selected={f.id === filter.id}
              href={f.id === 'attention' ? '/capture' : `/capture?filter=${f.id}`}
              className={cn(
                'inline-flex min-h-9 items-center rounded-md px-3 py-1 text-sm transition-colors sm:min-h-0',
                f.id === filter.id
                  ? 'bg-background text-foreground font-medium shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {f.label}
            </Link>
          ))}
        </div>
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <Radio className="size-3.5" aria-hidden="true" />
          {lastHeard ? `Last message ${timeAgo(lastHeard)}` : 'Waiting for the first message'}
        </p>
      </div>

      {views.length === 0 ? (
        <div className="bg-card rounded-xl border border-dashed p-12 text-center">
          <span className="bg-muted text-muted-foreground mx-auto flex size-12 items-center justify-center rounded-full">
            <Inbox className="size-6" aria-hidden="true" />
          </span>
          <p className="mt-3 font-medium">
            {filter.id === 'attention' ? 'Nothing needs you.' : 'Nothing here yet.'}
          </p>
          <p className="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
            {filter.id === 'attention'
              ? 'Every message was booked or skipped with a clear reason. New ones that need a decision will wait here.'
              : 'Messages appear here as soon as your phone sends them.'}
          </p>
          {filter.id === 'attention' ? (
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link href="/capture?filter=all">See everything</Link>
            </Button>
          ) : null}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {views.map((m, i) => (
            <li key={m.id}>
              <MessageCard
                message={m}
                names={names}
                accounts={accounts}
                defaultOpen={filter.id === 'attention' && i === 0}
              />
            </li>
          ))}
        </ul>
      )}

      {pages > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild size="sm" variant="outline">
                <Link href={`/capture?filter=${filter.id}&page=${page - 1}`}>Newer</Link>
              </Button>
            ) : null}
            {page < pages ? (
              <Button asChild size="sm" variant="outline">
                <Link href={`/capture?filter=${filter.id}&page=${page + 1}`}>Older</Link>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Welcome({ demo }: { demo: boolean }) {
  const steps = [
    [
      'Connect a phone',
      'Create a source and get a private address for your phone to send bank texts to.',
    ],
    [
      'Set it up in two minutes',
      'Follow the guide for iPhone or Android. A test message proves it works before any real one.',
    ],
    [
      'Watch it book',
      'Each text is read, matched to your accounts and payees, and booked in Firefly. Anything unsure waits here for you.',
    ],
  ];
  return (
    <div className="space-y-6">
      <div className="from-primary/10 via-card to-card relative overflow-hidden rounded-2xl border bg-gradient-to-br p-8 sm:p-10">
        <span
          aria-hidden="true"
          className="bg-primary/10 absolute -top-16 -right-10 size-56 rounded-full blur-3xl"
        />
        <div className="relative max-w-xl space-y-4">
          <span className="bg-primary/10 text-primary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium">
            <Radio className="size-3.5" aria-hidden="true" />
            Automatic capture
          </span>
          <h2 className="text-3xl font-semibold tracking-tight text-balance">
            Stop typing in your transactions.
          </h2>
          <p className="text-muted-foreground text-balance">
            Forward your bank and wallet texts to Firefly Studio. It reads them, recognises the
            merchant and the card, and books each one — never inventing an account it wasn’t told
            about.
          </p>
          <Button asChild size="lg">
            <Link href={demo ? '/capture/playground' : '/capture/sources/new'}>
              {demo ? 'Try the Playground' : 'Set up your first source'}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map(([title, body], i) => (
          <li key={title} className="bg-card rounded-xl border p-5">
            <span className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-full text-sm font-semibold">
              {i + 1}
            </span>
            <p className="mt-3 font-medium">{title}</p>
            <p className="text-muted-foreground mt-1 text-sm">{body}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
