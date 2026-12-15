import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { getActiveConnection } from '@/server/firefly/api';
import { RecurrenceForm } from '../recurrence-form';
import { loadRecurrenceFormData } from '../form-data';
import { templateFrom } from './prefill';
import { now, toApiDate } from '@/lib/date';

export const metadata: Metadata = { title: 'New recurring transaction' };

export default async function NewRecurrencePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const connection = await getActiveConnection();
  if (!connection) redirect('/onboarding');

  const data = await loadRecurrenceFormData();
  const { from } = await searchParams;
  const template =
    typeof from === 'string' && /^\d+$/.test(from)
      ? await templateFrom(from, toApiDate(now(session.user.timezone), session.user.timezone))
      : undefined;

  return (
    <div className="mx-auto w-full max-w-2xl min-w-0 space-y-6">
      <div className="space-y-1">
        <Link
          href="/recurring"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm transition-colors max-sm:min-h-9"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Recurring
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">New recurring transaction</h1>
      </div>
      <RecurrenceForm {...data} template={template} />
    </div>
  );
}
