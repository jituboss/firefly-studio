import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { listConnections } from '@/server/connections';
import { Ledger } from '@/server/ingest/firefly';
import { getEnv } from '@/lib/env';
import { PACK_INFO } from '@/lib/ingest/packs';
import { PRESETS } from '@/lib/ingest/presets';
import { SourceWizard } from '@/components/capture/source-wizard';

export const metadata: Metadata = { title: 'Add a capture source' };
export const dynamic = 'force-dynamic';

export default async function NewSourcePage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  if (await isDemoSession()) redirect('/capture');
  const connections = await listConnections(session.user.id);
  const first = connections.find((c) => c.isDefault) ?? connections[0];
  const ledger = first ? await Ledger.open(session.user.id, first.id) : null;
  const directory = ledger ? await ledger.directory() : null;
  const accounts = directory ? [...directory.asset].sort((a, b) => a.localeCompare(b)) : [];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link
        href="/capture/sources"
        className="text-muted-foreground hover:text-foreground inline-flex min-h-10 items-center gap-1.5 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Sources
      </Link>
      <SourceWizard
        connections={connections.map((c) => ({
          id: c.id,
          label: c.label,
          isDefault: c.isDefault,
        }))}
        accounts={accounts}
        origin={getEnv().APP_URL}
        packs={PACK_INFO}
        presets={PRESETS.map(({ id, label, description }) => ({ id, label, description }))}
      />
    </div>
  );
}
