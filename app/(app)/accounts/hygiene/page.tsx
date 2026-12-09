import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { getActiveConnection } from '@/server/firefly/api';
import { getAccounts, searchTransactions } from '@/server/firefly/queries';
import { findDuplicateGroups, REVIEW_TAG } from '@/lib/hygiene';
import { isZero } from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

import { MergeForm } from './merge-form';

export const metadata: Metadata = { title: 'Ledger hygiene' };

/**
 * Ledger hygiene: the clean-up list a payee-spelling mess leaves behind — likely duplicate expense accounts (one-click
 * merge), accounts with nothing in them, and how many transactions are waiting in the review inbox.
 */
export default async function HygienePage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const connection = await getActiveConnection();
  if (!connection) redirect('/onboarding');

  const [expense, review] = await Promise.all([
    getAccounts({ type: 'expense', limit: 500 }),
    searchTransactions(`tag_is:${REVIEW_TAG}`, 1),
  ]);
  const accounts = expense.data.map((a) => ({
    id: a.id,
    name: a.attributes.name,
    zero: isZero(a.attributes.current_balance),
  }));
  const duplicates = findDuplicateGroups(accounts);
  const empty = accounts.filter((a) => a.zero);
  const waiting = review.meta.pagination?.total ?? review.data.length;

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0 space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Ledger hygiene</h1>
        <p className="text-muted-foreground text-sm">
          Expense accounts only (a zero balance can also mean a payee whose entries cancel out —
          open one before deleting). Merging re-points the withdrawals (reconciled ones are
          un-reconciled, changed and reconciled again) and deletes the duplicate once it is empty.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Needs review</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>
            {waiting === 0
              ? 'Nothing waiting.'
              : `${waiting} transaction${waiting === 1 ? '' : 's'} waiting.`}
          </span>
          <Button asChild size="sm" variant="outline">
            <Link href="/transactions/review">Open inbox</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Likely duplicates ({duplicates.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {duplicates.length === 0 ? (
            <p className="text-muted-foreground text-sm">No payee is spelled two ways.</p>
          ) : (
            duplicates.map((group) => (
              <div key={group[0]!.id} className="space-y-2 border-b pb-3 last:border-b-0">
                <p className="text-sm">
                  Keep <strong>{group[0]!.name}</strong>
                  <span className="text-muted-foreground">
                    {' '}
                    — also spelled{' '}
                    {group
                      .slice(1)
                      .map((a) => a.name)
                      .join(', ')}
                  </span>
                </p>
                {group.slice(1).map((dup) => (
                  <MergeForm
                    key={dup.id}
                    sourceId={dup.id}
                    sourceName={dup.name}
                    targetName={group[0]!.name}
                  />
                ))}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Zero-balance accounts ({empty.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {empty.length === 0 ? (
            <p className="text-muted-foreground text-sm">No expense account sits at zero.</p>
          ) : (
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {empty.map((a) => (
                <li key={a.id}>
                  <Link href={`/accounts/${a.id}`} className="hover:underline">
                    {a.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
