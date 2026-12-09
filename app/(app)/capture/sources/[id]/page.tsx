import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { getSource, packsOf, policyOf } from '@/server/ingest/sources';
import { PACK_IDS, PACK_INFO } from '@/lib/ingest/packs';
import { Ledger } from '@/server/ingest/firefly';
import { getEnv } from '@/lib/env';
import { SourceSettings } from '@/components/capture/source-settings';
import { LiveStatus } from '@/components/capture/live-status';

export const metadata: Metadata = { title: 'Capture source' };
export const dynamic = 'force-dynamic';

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  if (await isDemoSession()) redirect('/capture/sources');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const source = await getSource(session.user.id, id);
  if (!source) notFound();

  const ledger = await Ledger.open(session.user.id, source.connectionId);
  const directory = ledger ? await ledger.directory() : null;
  const accounts = directory ? [...directory.asset].sort((a, b) => a.localeCompare(b)) : [];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/capture/sources"
        className="text-muted-foreground hover:text-foreground inline-flex min-h-10 items-center gap-1.5 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Sources
      </Link>
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{source.label}</h2>
        <p className="text-muted-foreground text-sm">Books into {source.connectionLabel}</p>
      </div>
      <LiveStatus
        sourceId={source.id}
        initialLastReceivedAt={source.lastReceivedAt?.toISOString() ?? null}
      />
      <SourceSettings
        source={{
          id: source.id,
          label: source.label,
          status: source.status,
          tokenHint: source.tokenHint,
        }}
        policy={policyOf(source.settings)}
        packs={PACK_INFO}
        selectedPacks={packsOf(source.settings) ?? [...PACK_IDS]}
        accounts={accounts}
        endpoint={`${getEnv().APP_URL.replace(/\/$/, '')}/api/capture/sms`}
      />
    </div>
  );
}
