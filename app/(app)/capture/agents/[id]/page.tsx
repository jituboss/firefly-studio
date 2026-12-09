import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { getAgentSource } from '@/server/agent/sources';
import { recentCalls } from '@/server/agent/calls';
import { Ledger } from '@/server/ingest/firefly';
import { getEnv } from '@/lib/env';
import { originOf } from '@/lib/agent/origin';
import { callStatus } from '@/lib/agent/format';
import { timeAgo } from '@/lib/ingest/format';
import { Badge } from '@/components/ui/badge';
import { AgentSettingsPanel } from '@/components/agents/agent-settings';

export const metadata: Metadata = { title: 'Agent' };
export const dynamic = 'force-dynamic';

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  if (await isDemoSession()) redirect('/capture/agents');
  const { id } = await params;
  const agent = await getAgentSource(session.user.id, id);
  if (!agent) notFound();

  const ledger = await Ledger.open(session.user.id, agent.connectionId);
  const directory = ledger ? await ledger.directory() : null;
  const accounts = directory ? [...directory.asset].sort((a, b) => a.localeCompare(b)) : [];
  const calls = await recentCalls(session.user.id, agent.id, 25);
  const origin = originOf(new Request(getEnv().APP_URL, { headers: await headers() }));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/capture/agents"
        className="text-muted-foreground hover:text-foreground inline-flex min-h-10 items-center gap-1.5 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Agents
      </Link>
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{agent.label}</h2>
        <p className="text-muted-foreground text-sm">Acts on {agent.connectionLabel}</p>
      </div>

      <section aria-labelledby="calls" className="space-y-3">
        <h3
          id="calls"
          className="text-muted-foreground text-xs font-medium tracking-wide uppercase"
        >
          Recent calls
        </h3>
        {calls.length === 0 ? (
          <p className="bg-card text-muted-foreground rounded-2xl border border-dashed p-6 text-center text-sm">
            Nothing yet. Once the agent calls Studio, every call shows up here.
          </p>
        ) : (
          <ul className="bg-card divide-y rounded-2xl border">
            {calls.map((call) => {
              const status = callStatus(call.status);
              return (
                <li key={call.id}>
                  <Link
                    href={`/capture/agents/${agent.id}/calls/${call.id}`}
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
      </section>

      <AgentSettingsPanel
        agent={{
          id: agent.id,
          label: agent.label,
          status: agent.status,
          tokenHint: agent.tokenHint,
          settings: agent.settings,
        }}
        accounts={accounts}
        origin={origin}
      />
    </div>
  );
}
