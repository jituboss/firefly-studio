import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { getActiveConnection } from '@/server/firefly/api';
import { getAccountsSafe, getCategories } from '@/server/firefly/queries';
import { now, toApiDate } from '@/lib/date';
import { RapidForm } from './rapid-form';

export const metadata: Metadata = { title: 'Rapid entry' };

export default async function RapidEntryPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const connection = await getActiveConnection();
  if (!connection) redirect('/onboarding');

  const [accounts, categories] = await Promise.all([
    getAccountsSafe({ type: 'asset' }),
    getCategories(),
  ]);

  return (
    <div className="mx-auto w-full max-w-2xl min-w-0 space-y-5">
      <header className="space-y-1">
        <Link
          href="/transactions"
          className="text-muted-foreground hover:text-foreground inline-flex min-h-8 items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Transactions
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Rapid entry</h1>
        <p className="text-muted-foreground text-sm">
          Expenses, one after another. Tab between fields, Enter to save. Entries made while offline
          are kept on this device and sent when the connection returns.
        </p>
      </header>
      <RapidForm
        storageKey={`fs.rapid-queue.${session.user.id}.${connection.id}`}
        today={toApiDate(now(session.user.timezone), session.user.timezone)}
        accounts={accounts.data
          .filter((account) => account.attributes.active)
          .map((account) => ({ id: account.id, name: account.attributes.name }))}
        categories={categories.data.map((category) => category.attributes.name)}
      />
    </div>
  );
}
