import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { listMappings } from '@/server/ingest/mappings';
import { CONCEPTS } from '@/lib/ingest/concepts';
import { PRESETS } from '@/lib/ingest/presets';
import { RulesManager } from '@/components/capture/rules-manager';

export const metadata: Metadata = { title: 'Capture rules' };
export const dynamic = 'force-dynamic';

export default async function RulesPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  return (
    <RulesManager
      mappings={await listMappings(session.user.id)}
      presets={PRESETS.map(({ id, label, description }) => ({ id, label, description }))}
      concepts={CONCEPTS.map(({ key, label }) => ({ key, label }))}
    />
  );
}
