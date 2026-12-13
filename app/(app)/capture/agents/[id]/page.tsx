import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, Pause, Play } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { getAgentSource } from '@/server/agent/sources';
import { callSummary, recentCalls } from '@/server/agent/calls';
import { setAgentStatusAction } from '@/server/agent/actions';
import { liabilityAccounts } from '@/server/agent/liability-accounts';
import { Ledger } from '@/server/ingest/firefly';
import { getEnv } from '@/lib/env';
import { originOf } from '@/lib/agent/origin';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import { AgentActivity, CALL_FILTERS } from '@/components/agents/agent-activity';
import { AgentConnect } from '@/components/agents/agent-connect';
import { AgentSettingsForm } from '@/components/agents/agent-settings';

export const metadata: Metadata = { title: 'Agent' };
export const dynamic = 'force-dynamic';

const TABS = [
  { id: 'activity', label: 'Activity' },
  { id: 'settings', label: 'Settings' },
  { id: 'connect', label: 'Connect' },
] as const;

export default async function AgentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; show?: string; limit?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  if (await isDemoSession()) redirect('/capture/agents');
  const { id } = await params;
  const query = await searchParams;
  const agent = await getAgentSource(session.user.id, id);
  if (!agent) notFound();

  const tab = TABS.find((t) => t.id === query.tab)?.id ?? 'activity';
  const paused = agent.status === 'paused';

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link
        href="/capture/agents"
        className="text-muted-foreground hover:text-foreground inline-flex min-h-10 items-center gap-1.5 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Agents
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
            {agent.label}
            <Badge variant={paused ? 'warning' : 'income'}>{paused ? 'Paused' : 'Active'}</Badge>
          </h2>
          <p className="text-muted-foreground text-sm">
            Acts on {agent.connectionLabel}
            {paused ? '. Every call is refused until you resume it.' : ''}
          </p>
        </div>
        <form action={setAgentStatusAction}>
          <input type="hidden" name="agentId" value={agent.id} />
          <input type="hidden" name="status" value={paused ? 'active' : 'paused'} />
          <Button type="submit" variant={paused ? 'default' : 'outline'}>
            {paused ? (
              <Play className="size-4" aria-hidden="true" />
            ) : (
              <Pause className="size-4" aria-hidden="true" />
            )}
            {paused ? 'Resume' : 'Pause'}
          </Button>
        </form>
      </div>

      <Tabs
        tabs={TABS}
        active={tab}
        basePath={`/capture/agents/${agent.id}`}
        label="Agent sections"
      />

      {tab === 'activity' ? (
        <Activity userId={session.user.id} agentId={agent.id} query={query} />
      ) : null}
      {tab === 'settings' ? <Settings userId={session.user.id} agent={agent} /> : null}
      {tab === 'connect' ? (
        <AgentConnect
          agent={{ id: agent.id, tokenHint: agent.tokenHint }}
          origin={originOf(new Request(getEnv().APP_URL, { headers: await headers() }))}
        />
      ) : null}
    </div>
  );
}

async function Activity({
  userId,
  agentId,
  query,
}: {
  userId: string;
  agentId: string;
  query: { show?: string; limit?: string };
}) {
  const filter = CALL_FILTERS.find((f) => f.id === query.show) ?? CALL_FILTERS[0];
  const limit = Math.min(500, Math.max(25, Number.parseInt(query.limit ?? '', 10) || 25));
  const [calls, summary] = await Promise.all([
    // One more than shown, to know whether there is more.
    recentCalls(userId, agentId, limit + 1, filter.statuses && [...filter.statuses]),
    callSummary(userId, agentId),
  ]);
  return (
    <AgentActivity
      agentId={agentId}
      calls={calls.slice(0, limit)}
      summary={summary}
      filter={filter.id}
      limit={limit}
      more={calls.length > limit && limit < 500}
    />
  );
}

async function Settings({
  userId,
  agent,
}: {
  userId: string;
  agent: NonNullable<Awaited<ReturnType<typeof getAgentSource>>>;
}) {
  const [ledger, liabilities] = await Promise.all([
    Ledger.open(userId, agent.connectionId),
    liabilityAccounts(userId, agent.connectionId),
  ]);
  const directory = ledger ? await ledger.directory() : null;
  const accounts = directory ? [...directory.asset].sort((a, b) => a.localeCompare(b)) : [];
  return (
    <AgentSettingsForm
      agent={{
        id: agent.id,
        label: agent.label,
        status: agent.status,
        settings: agent.settings,
      }}
      accounts={accounts}
      liabilities={liabilities}
    />
  );
}
