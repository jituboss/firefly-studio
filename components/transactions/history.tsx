import Link from 'next/link';
import {
  ArrowRight,
  CheckCheck,
  Copy,
  ExternalLink,
  Lock,
  Pencil,
  RotateCcw,
  Shuffle,
  Sparkles,
  Sprout,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { RestoreButton } from './restore-button';
import { UndoLesson } from './undo-lesson';
import { diffSnapshots, type Change, type Snapshot } from '@/lib/history/snapshot';
import type { Version, VersionAction } from '@/server/transaction-history';

const ACTIONS: Record<VersionAction, { label: string; icon: typeof Pencil }> = {
  original: { label: 'First seen', icon: Sprout },
  edited: { label: 'Edited', icon: Pencil },
  reviewed: { label: 'Reviewed', icon: CheckCheck },
  converted: { label: 'Type changed', icon: Shuffle },
  reconciled: { label: 'Reconciliation changed', icon: Lock },
  restored: { label: 'Restored', icon: RotateCcw },
  outside: { label: 'Changed outside Studio', icon: ExternalLink },
};

/** How many entries show before the rest fold away. */
const SHOWN = 5;

function actorName(actor: string): string {
  if (actor === 'you') return 'by you';
  if (actor.startsWith('agent:')) return `by ${actor.slice('agent:'.length)} (agent)`;
  return '';
}

export function TransactionHistory({
  id,
  versions,
  timezone,
  reconciled,
}: {
  id: string;
  versions: Version[];
  timezone: string;
  reconciled: boolean;
}) {
  if (versions.length === 0) return null;
  const when = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timezone,
  });
  const item = (version: Version, index: number) => (
    <Entry
      key={version.id}
      id={id}
      version={version}
      previous={versions[index + 1]}
      current={index === 0}
      when={when.format(version.createdAt)}
      reconciled={reconciled}
      last={index === versions.length - 1}
    />
  );

  return (
    <section aria-labelledby="history-heading">
      <Card>
        <CardContent className="space-y-4 p-5">
          <div>
            <h2 id="history-heading" className="font-semibold tracking-tight">
              History
            </h2>
            <p className="text-muted-foreground text-xs">
              {versions.length === 1
                ? 'No changes yet. Studio keeps a version each time this transaction changes.'
                : `${versions.length} versions. Restore any of them, or start a copy from one.`}
              {reconciled ? ' Un-reconcile to restore.' : ''}
            </p>
          </div>
          <ol>{versions.slice(0, SHOWN).map(item)}</ol>
          {versions.length > SHOWN ? (
            <details>
              <summary className="text-muted-foreground hover:text-foreground cursor-pointer text-sm">
                Show {versions.length - SHOWN} older
              </summary>
              <ol className="mt-4">{versions.slice(SHOWN).map((v, i) => item(v, i + SHOWN))}</ol>
            </details>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}

function Entry({
  id,
  version,
  previous,
  current,
  when,
  reconciled,
  last,
}: {
  id: string;
  version: Version;
  previous: Version | undefined;
  current: boolean;
  when: string;
  reconciled: boolean;
  last: boolean;
}) {
  const { label, icon: Icon } = ACTIONS[version.action] ?? ACTIONS.edited;
  const changes = previous ? diffSnapshots(previous.snapshot, version.snapshot) : [];

  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {last ? null : (
        <span className="bg-border absolute top-8 bottom-0 left-3.5 w-px" aria-hidden="true" />
      )}
      <span
        className={`grid size-7 shrink-0 place-items-center rounded-full border ${
          current ? 'bg-primary text-primary-foreground border-primary' : 'bg-muted'
        }`}
        aria-hidden="true"
      >
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-medium">{label}</span>
          <span className="text-muted-foreground">
            {[actorName(version.actor), when].filter(Boolean).join(' · ')}
          </span>
          {current ? <Badge variant="secondary">Current</Badge> : null}
        </div>

        {changes.length > 0 ? <Changes changes={changes} /> : null}

        <details className="text-sm">
          <summary className="text-muted-foreground hover:text-foreground cursor-pointer text-xs">
            Show this version
          </summary>
          <State snapshot={version.snapshot} />
        </details>

        <div className="flex flex-wrap items-center gap-2">
          {current ? null : (
            <RestoreButton id={id} versionId={version.id} when={when} disabled={reconciled} />
          )}
          <Button asChild variant="ghost" size="sm">
            <Link
              href={`/transactions/new?from=${id}&version=${version.id}`}
              aria-label={`Duplicate the version from ${when}`}
            >
              <Copy className="size-4" aria-hidden="true" />
              Duplicate
            </Link>
          </Button>
        </div>
      </div>
    </li>
  );
}

function Changes({ changes }: { changes: Change[] }) {
  return (
    <ul className="space-y-1">
      {changes.map((change) => (
        <li
          key={change.label}
          className="bg-muted/60 flex flex-wrap items-center gap-x-1.5 rounded-md px-2 py-1 text-xs"
        >
          <span className="text-muted-foreground">{change.label}</span>
          <del className="text-muted-foreground min-w-0 break-words">{change.from || 'none'}</del>
          <ArrowRight className="size-3 shrink-0 opacity-60" aria-hidden="true" />
          <span className="sr-only">changed to</span>
          <ins className="min-w-0 font-medium break-words no-underline">{change.to || 'none'}</ins>
        </li>
      ))}
    </ul>
  );
}

function State({ snapshot }: { snapshot: Snapshot }) {
  return (
    <ul className="mt-2 space-y-2">
      {snapshot.splits.map((s, i) => (
        <li key={s.journalId || i} className="rounded-md border p-3">
          <p className="font-medium break-words">{s.description}</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            {(
              [
                ['Amount', `${s.amount} ${s.currency}`],
                ['Date', s.date.slice(0, 10)],
                ['From', s.sourceName],
                ['To', s.destinationName],
                ['Category', s.categoryName],
                ['Budget', s.budgetName],
                ['Bill', s.billName],
                ['Tags', s.tags.join(', ')],
                ['Notes', s.notes],
              ] as const
            ).map(([label, value]) =>
              value ? (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words">{value}</dd>
                </div>
              ) : null,
            )}
          </dl>
        </li>
      ))}
    </ul>
  );
}

/** Said out loud, with a way back: nothing is learned that the owner cannot see and remove. */
export function LearnedBanner({
  transactionId,
  mapping,
}: {
  transactionId: string;
  mapping: { id: string; pattern: string; value: unknown };
}) {
  const value = mapping.value as { name?: string; category?: string };
  const heard = /^\[merchant: (.*)\]$/.exec(mapping.pattern)?.[1] ?? mapping.pattern;
  return (
    <div role="status" className="bg-income-muted flex flex-wrap items-center gap-3 rounded-lg p-3">
      <Sparkles className="text-income size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm break-words">
        Studio learned from this: next time “{heard}” goes to <strong>{value.name}</strong>
        {value.category ? (
          <>
            {' '}
            in <strong>{value.category}</strong>
          </>
        ) : null}
        .{' '}
        <Link href="/capture/rules" className="underline underline-offset-2">
          See rules
        </Link>
      </p>
      <UndoLesson transactionId={transactionId} mappingId={mapping.id} />
    </div>
  );
}
