import type { Metadata } from 'next';
import Link from 'next/link';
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
    <div className="space-y-4">
      <p className="text-muted-foreground max-w-prose text-sm">
        These rules and account mappings are yours, not a source’s: every Capture source uses them,
        and so do the{' '}
        <Link
          href="/capture/agents"
          className="text-primary font-medium underline-offset-4 hover:underline"
        >
          agents
        </Link>{' '}
        you connect. Agents read them; only you can change them. Account nicknames are matched most
        specific first (“visa gold” before “visa”), and a transfer resolves both of its accounts.
      </p>
      <RulesManager
        mappings={await listMappings(session.user.id)}
        presets={PRESETS.map(({ id, label, description }) => ({ id, label, description }))}
        concepts={CONCEPTS.map(({ key, label }) => ({ key, label }))}
      />
    </div>
  );
}
