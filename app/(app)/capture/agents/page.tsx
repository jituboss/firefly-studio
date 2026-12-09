import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Bot, Lock, Plus } from 'lucide-react';
import { DEMO_REFUSAL } from '@/lib/demo';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { agentCallCounts, listAgentSources } from '@/server/agent/sources';
import { getEnv } from '@/lib/env';
import { originOf } from '@/lib/agent/origin';
import { SCOPE_INFO } from '@/lib/agent/scopes';
import { timeAgo } from '@/lib/ingest/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CopyField } from '@/components/capture/copy-button';

export const metadata: Metadata = { title: 'Agents' };
export const dynamic = 'force-dynamic';

export default async function AgentsPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const demo = await isDemoSession();
  const agents = demo ? [] : await listAgentSources(session.user.id);
  const counts = demo ? {} : await agentCallCounts(session.user.id);
  const origin = originOf(new Request(getEnv().APP_URL, { headers: await headers() }));

  return (
    <div className="space-y-6">
      {demo ? (
        <div
          role="note"
          className="bg-muted/60 flex items-start gap-3 rounded-xl border p-4 text-sm"
        >
          <Lock className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{DEMO_REFUSAL.agents}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground max-w-prose text-sm">
          Agents use the rules and account mappings you already set up in Capture, but they cannot
          change them — and they can only touch entries they created themselves.
        </p>
        {demo ? null : (
          <Button asChild>
            <Link href="/capture/agents/new">
              <Plus className="size-4" aria-hidden="true" />
              Connect an agent
            </Link>
          </Button>
        )}
      </div>

      {agents.length > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {agents.map((agent) => {
            const c = counts[agent.id] ?? { total: 0, refused: 0 };
            return (
              <li key={agent.id}>
                <Link
                  href={`/capture/agents/${agent.id}`}
                  className="bg-card hover:border-primary/40 focus-visible:outline-ring block h-full space-y-4 rounded-2xl border p-5 transition-colors focus-visible:outline-2"
                >
                  <div className="flex items-start gap-3">
                    <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
                      <Bot className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{agent.label}</p>
                      <p className="text-muted-foreground truncate text-xs">
                        Acts on {agent.connectionLabel} · token {agent.tokenHint}
                      </p>
                    </div>
                    <Badge variant={agent.status === 'paused' ? 'warning' : 'income'}>
                      {agent.status === 'paused' ? 'Paused' : 'Active'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {agent.settings.scopes.map((s) => SCOPE_INFO[s].label).join(' · ') ||
                      'No permissions'}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {agent.lastUsedAt ? `Last call ${timeAgo(agent.lastUsedAt)}` : 'No calls yet'} ·{' '}
                    {c.total} in 30 days{c.refused ? `, ${c.refused} refused` : ''}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="bg-card rounded-2xl border border-dashed p-10 text-center">
          <span className="bg-muted text-muted-foreground mx-auto flex size-12 items-center justify-center rounded-full">
            <Bot className="size-6" aria-hidden="true" />
          </span>
          <p className="mt-3 font-medium">No agents yet</p>
          <p className="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
            Connect one and it can log “lunch 500 at Kimbap” for you, undo it if it got it wrong,
            and tell you what you spent this month.
          </p>
        </div>
      )}

      <section className="bg-card space-y-3 rounded-2xl border p-5">
        <p className="text-sm font-medium">Connect an agent over MCP</p>
        <CopyField label="MCP endpoint" value={`${origin}/api/mcp`} />
      </section>
    </div>
  );
}
