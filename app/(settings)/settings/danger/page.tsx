import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { getActiveConnection } from '@/server/firefly/api';
import { DESTROYABLE } from '@/lib/firefly-data';
import { DEMO_REFUSAL } from '@/lib/demo';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { EXPORT_RESOURCES } from '@/lib/export-resources';
import { DangerForm } from './danger-form';
import { ElevateForm } from './elevate-form';

export const metadata: Metadata = { title: 'Danger zone' };

/** E19-01 / E19-03 — export status and irreversible deletion. */
export default async function DangerZonePage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const connection = await getActiveConnection();
  if (!connection) redirect('/onboarding');

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Danger zone</h1>
        <p className="text-muted-foreground text-sm">
          Irreversible operations against the connected Firefly III.
        </p>
      </header>

      {/* E19-01 — the export centre. Firefly's own CSV, streamed through the
          app so the token never reaches the browser. */}
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="space-y-1">
            <p className="text-sm font-medium">Export your data</p>
            <p className="text-muted-foreground text-sm">
              Download a copy of your ledger as CSV. Take one before anything on this page.
            </p>
          </div>
          <ul className="divide-border divide-y rounded-lg border">
            {EXPORT_RESOURCES.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-3 px-3 py-2.5 max-sm:flex-wrap"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{entry.label}</p>
                  <p className="text-muted-foreground text-xs">{entry.note}</p>
                </div>
                {entry.id === 'transactions' ? null : (
                  <Button asChild variant="outline" size="sm">
                    <a href={`/api/export/${entry.id}`} download>
                      <Download className="size-4" aria-hidden="true" />
                      Download CSV
                    </a>
                  </Button>
                )}
                {entry.id === 'transactions' ? (
                  <form
                    method="get"
                    action="/api/export/transactions"
                    className="flex w-full flex-wrap items-end gap-2 sm:w-auto"
                  >
                    <label className="text-muted-foreground flex flex-col gap-1 text-xs">
                      From
                      <Input type="date" name="start" className="h-9 w-40" />
                    </label>
                    <label className="text-muted-foreground flex flex-col gap-1 text-xs">
                      To
                      <Input type="date" name="end" className="h-9 w-40" />
                    </label>
                    <Button type="submit" variant="outline" size="sm">
                      <Download className="size-4" aria-hidden="true" />
                      Download CSV
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-xs">
            Leave both dates empty for every transaction. Spreadsheets run text that starts with =,
            +, - or @ as a formula, so open a file from someone else&rsquo;s ledger with care.
          </p>
        </CardContent>
      </Card>

      {/*
        The demo is refused this server-side either way, but showing it the
        form and only saying no on submit is a worse way to be told. It gets
        the reason where the button would have been.
      */}
      {session.user.isDemo ? (
        <Card className="border-warning/40">
          <CardContent className="space-y-2 p-5">
            <p className="text-sm font-medium">Not available in the demo</p>
            <p className="text-muted-foreground text-sm">{DEMO_REFUSAL.dangerZone}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <ElevateForm elevated={session.isElevated} />

          <DangerForm options={[...DESTROYABLE]} elevated={session.isElevated} />
        </>
      )}
    </div>
  );
}
