import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { getActiveConnection } from '@/server/firefly/api';
import { searchTransactions } from '@/server/firefly/queries';
import { REVIEW_TAG } from '@/lib/hygiene';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

import { ReviewClient } from './client';

export const metadata: Metadata = { title: 'Needs review' };

/** Transactions tagged `needs-review` (see lib/hygiene.ts). Not date-scoped: the inbox should empty, not roll over. */
export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const connection = await getActiveConnection();
  if (!connection) redirect('/onboarding');

  const params = await searchParams;
  const page = Math.max(1, Number.parseInt(String(params.page ?? '1'), 10) || 1);
  const result = await searchTransactions(`tag_is:${REVIEW_TAG}`, page);
  const pagination = result.meta.pagination;

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Needs review</h1>
          <p className="text-muted-foreground text-sm">
            {pagination
              ? `${pagination.total.toLocaleString()} waiting`
              : `${result.data.length} shown`}
            {' · '}the SMS webhook booked these to Fallback or a default account.
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link href="/accounts/hygiene">Ledger hygiene</Link>
        </Button>
      </header>

      {result.data.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <p className="text-muted-foreground text-sm">Nothing to review.</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <ReviewClient transactions={result.data} timezone={session.user.timezone} />
          {pagination && pagination.total_pages > 1 ? (
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">
                Page {pagination.current_page} of {pagination.total_pages}
              </span>
              <Button
                asChild
                variant="outline"
                size="sm"
                disabled={pagination.current_page >= pagination.total_pages}
              >
                <Link href={`/transactions/review?page=${page + 1}`}>Next</Link>
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
