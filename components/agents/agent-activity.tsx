import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { callStatus } from '@/lib/agent/format';
import { timeAgo } from '@/lib/ingest/format';
import { cn } from '@/lib/utils';
import type { CallRow } from '@/server/agent/calls';

export const CALL_FILTERS = [
  { id: 'all', label: 'All', statuses: undefined },
  { id: 'review', label: 'Needs review', statuses: ['needs_review'] },
  { id: 'failed', label: 'Failed', statuses: ['refused'] },
] as const;

export type CallFilter = (typeof CALL_FILTERS)[number]['id'];

export function AgentActivity({
  agentId,
  calls,
  summary,
  filter,
  limit,
  more,
}: {
  agentId: string;
  calls: CallRow[];
  summary: { total: number; review: number; failed: number };
  filter: CallFilter;
  limit: number;
  more: boolean;
}) {
  const base = `/capture/agents/${agentId}`;
  const href = (show: CallFilter, n?: number) =>
    `${base}?tab=activity&show=${show}${n ? `&limit=${n}` : ''}`;
  const never = calls.length === 0 && filter === 'all';

  if (never) {
    return (
      <div className="bg-card space-y-3 rounded-2xl border border-dashed p-8 text-center">
        <p className="font-medium">No calls yet</p>
        <p className="text-muted-foreground text-sm">
          Connect your agent, and every call it makes shows up here.
        </p>
        <Button asChild>
          <Link href={`${base}?tab=connect`}>Connect it</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        Last 24 hours: {summary.total} call{summary.total === 1 ? '' : 's'}, {summary.review}{' '}
        needing review, {summary.failed} refused.
      </p>
      <nav aria-label="Filter calls" className="flex flex-wrap gap-2">
        {CALL_FILTERS.map((f) => (
          <Link
            key={f.id}
            href={href(f.id)}
            aria-current={filter === f.id ? 'true' : undefined}
            className={cn(
              'focus-visible:outline-ring inline-flex min-h-10 items-center rounded-full border px-4 text-sm focus-visible:outline-2',
              filter === f.id
                ? 'border-primary bg-primary/10 font-medium'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      {calls.length === 0 ? (
        <p className="bg-card text-muted-foreground rounded-2xl border border-dashed p-6 text-center text-sm">
          No calls match this filter.
        </p>
      ) : (
        <ul className="bg-card divide-y rounded-2xl border">
          {calls.map((call) => {
            const status = callStatus(call.status);
            return (
              <li key={call.id}>
                <Link
                  href={`${base}/calls/${call.id}`}
                  className="hover:bg-accent/50 flex min-h-14 items-center gap-3 p-3 text-sm sm:px-4"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-medium">{call.tool}</span>
                      <Badge variant={status.badge}>{status.label}</Badge>
                      {call.errorCode ? (
                        <span className="text-muted-foreground text-xs">{call.errorCode}</span>
                      ) : null}
                    </p>
                    <p className="text-muted-foreground truncate text-xs">
                      {call.message ?? 'Still running'}
                    </p>
                  </div>
                  <span className="text-muted-foreground shrink-0 text-xs">
                    {timeAgo(call.createdAt)}
                  </span>
                  <ChevronRight
                    className="text-muted-foreground size-4 shrink-0"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {more ? (
        <Button asChild variant="outline">
          <Link href={href(filter, limit + 25)} scroll={false}>
            Load more
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
