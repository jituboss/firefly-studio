import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { listConnections } from '@/server/connections';
import { Ledger } from '@/server/ingest/firefly';
import { getEnv } from '@/lib/env';
import { originOf } from '@/lib/agent/origin';
import { liabilityAccounts } from '@/server/agent/liability-accounts';
import { AgentCreate } from '@/components/agents/agent-create';

export const metadata: Metadata = { title: 'Connect an agent' };
export const dynamic = 'force-dynamic';

export default async function NewAgentPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  if (await isDemoSession()) redirect('/capture/agents');
  const connections = await listConnections(session.user.id);
  const first = connections.find((c) => c.isDefault) ?? connections[0];
  const ledger = first ? await Ledger.open(session.user.id, first.id) : null;
  const directory = ledger ? await ledger.directory() : null;
  const accounts = directory ? [...directory.asset].sort((a, b) => a.localeCompare(b)) : [];
  const liabilities = first ? await liabilityAccounts(session.user.id, first.id) : [];
  const origin = originOf(new Request(getEnv().APP_URL, { headers: await headers() }));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link
        href="/capture/agents"
        className="text-muted-foreground hover:text-foreground inline-flex min-h-10 items-center gap-1.5 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Agents
      </Link>
      <AgentCreate
        connections={connections.map((c) => ({ id: c.id, label: c.label, isDefault: c.isDefault }))}
        accounts={accounts}
        liabilities={liabilities}
        origin={origin}
      />
    </div>
  );
}
