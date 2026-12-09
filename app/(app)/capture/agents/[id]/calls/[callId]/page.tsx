import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { getCall } from '@/server/agent/calls';
import { callStatus } from '@/lib/agent/format';
import type { TraceStep } from '@/lib/ingest/types';
import { Badge } from '@/components/ui/badge';
import { TraceTimeline } from '@/components/capture/trace';

export const metadata: Metadata = { title: 'Agent call' };
export const dynamic = 'force-dynamic';

export default async function CallPage({
  params,
}: {
  params: Promise<{ id: string; callId: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  if (await isDemoSession()) redirect('/capture/agents');
  const { id, callId } = await params;
  const call = await getCall(session.user.id, callId);
  if (!call || call.sourceId !== id) notFound();
  const status = callStatus(call.status);
  const trace = (call.trace ?? []) as unknown as TraceStep[];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href={`/capture/agents/${id}`}
        className="text-muted-foreground hover:text-foreground inline-flex min-h-10 items-center gap-1.5 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to the agent
      </Link>
      <div className="space-y-2">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold">{call.tool}</span>
          <Badge variant={status.badge}>{status.label}</Badge>
          <span className="text-muted-foreground text-xs">
            {call.createdAt.toLocaleString()} · {call.via.toUpperCase()}
            {call.durationMs !== null ? ` · ${call.durationMs} ms` : ''}
          </span>
        </p>
        <p className="text-sm">{call.message ?? 'Still running.'}</p>
      </div>
      <section className="bg-card space-y-3 rounded-2xl border p-5">
        <h2 className="font-semibold">How Studio read it</h2>
        <TraceTimeline steps={trace} />
      </section>
      <section className="bg-card space-y-3 rounded-2xl border p-5">
        <h2 className="font-semibold">What it answered</h2>
        <pre
          tabIndex={0}
          className="bg-muted/60 focus-visible:outline-ring overflow-x-auto rounded-lg border p-3 font-mono text-xs leading-relaxed focus-visible:outline-2"
        >
          {JSON.stringify(call.envelope, null, 2)}
        </pre>
      </section>
    </div>
  );
}
