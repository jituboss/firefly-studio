import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { isDemoSession } from '@/server/auth/demo';
import { listSources } from '@/server/ingest/sources';
import { PACKS } from '@/lib/ingest/packs';
import { Playground } from '@/components/capture/playground';

export const metadata: Metadata = { title: 'Capture playground' };
export const dynamic = 'force-dynamic';

export default async function PlaygroundPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const sources = await listSources(session.user.id);
  return (
    <Playground
      demo={await isDemoSession()}
      sources={sources.map((s) => ({ id: s.id, label: s.label }))}
      examples={PACKS.flatMap((p) => (p.examples ?? []).map((e) => ({ ...e })))}
    />
  );
}
