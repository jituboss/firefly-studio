import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Plus } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { getPreferences } from '@/server/preferences';
import { getActiveConnection } from '@/server/firefly/api';
import { getAccountsSafe, getExchangeRates } from '@/server/firefly/queries';
import { getExpenseByDestination, getIncomeBySource } from '@/server/firefly/report-queries';
import { buildRateTable } from '@/lib/budget-currency';
import { shownTotal, totalsByPayee, type PayeeTotal } from '@/lib/payee-totals';
import { now, toApiDate } from '@/lib/date';
import {
  accountBucket,
  countsTowardNetWorth,
  moneyKind,
  roleLabel,
  summariseNetWorth,
} from '@/lib/account-summary';
import { Amount } from '@/components/ui/amount';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { HideBalancesToggle } from '@/components/hide-balances';
import { AccountBrowser, type AccountRow } from './account-browser';
import type { Account } from '@/server/firefly/types';
import type { AccountBucket as Bucket } from '@/lib/account-summary';

export const metadata: Metadata = { title: 'Accounts' };

/**
 * Firefly's unfiltered /v1/accounts can default to a subset of types depending
 * on configuration, so each type is requested explicitly and merged.
 */
import { getAccountAppearance } from '@/server/account-appearance';
import { colourValue } from '@/lib/account-appearance';

const FETCH_TYPES = [
  'asset',
  'liabilities',
  'cash',
  'expense',
  'revenue',
  'initial-balance',
  'reconciliation',
] as const;

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const connection = await getActiveConnection();
  if (!connection) redirect('/onboarding');

  const preferences = await getPreferences();

  const params = await searchParams;
  const rawView = typeof params.view === 'string' ? params.view : 'money';
  const view: Bucket = (['money', 'payee', 'income', 'internal'] as const).includes(
    rawView as Bucket,
  )
    ? (rawView as Bucket)
    : 'money';

  const wantsTotals = view === 'payee' || view === 'income';
  const [responses, ratesResult] = await Promise.all([
    Promise.all(FETCH_TYPES.map((type) => getAccountsSafe({ type }))),
    getExchangeRates(),
  ]);
  const rateTable = buildRateTable(ratesResult.data);

  // A payee's own `current_balance` only counts the part in its account currency, which is why a
  // shop paid in dollars read 0. The insight endpoints list every currency; add them up here.
  let lifetime = new Map<string, PayeeTotal>();
  if (wantsTotals) {
    const scope = {
      start: '2000-01-01',
      end: toApiDate(now(session.user.timezone), session.user.timezone),
    };
    const entries = await (view === 'payee' ? getExpenseByDestination : getIncomeBySource)(scope);
    lifetime = totalsByPayee(entries, connection.primaryCurrency, rateTable);
  }

  // Firefly can return the same account under more than one type query, so
  // de-duplicate before anything is counted or totalled.
  const byId = new Map<string, Account>();
  for (const response of responses) {
    for (const account of response.data) byId.set(account.id, account);
  }
  const accounts = [...byId.values()];

  const summary = summariseNetWorth(accounts, connection.primaryCurrency, rateTable);

  const appearance = await getAccountAppearance(session.user.id, connection.id);

  const rows: AccountRow[] = accounts.map((account) => {
    const a = account.attributes;
    const bucket = accountBucket(a.type);
    let balance = a.current_balance ?? '0';
    let currency = a.currency_code ?? connection.primaryCurrency;
    let decimals = a.currency_decimal_places ?? 2;
    let note: string | undefined;
    const total =
      bucket === (view === 'payee' ? 'payee' : 'income') ? lifetime.get(account.id) : undefined;
    if (total) {
      const shown = shownTotal(total);
      balance = shown.value;
      currency = shown.currency;
      decimals = 2;
      note = shown.note;
    }
    return {
      id: account.id,
      colour: colourValue(appearance.colours[account.id]),
      name: a.name,
      bucket,
      kind: bucket === 'money' ? moneyKind(account) : null,
      role: bucket === 'money' ? roleLabel(account) : '',
      balance,
      currency,
      decimals,
      note,
      active: a.active !== false,
      countsTowardNetWorth: countsTowardNetWorth(account),
      lastActivity: a.last_activity ? a.last_activity.slice(0, 10) : null,
      detail: a.iban ?? a.account_number ?? null,
    };
  });

  const moneyCount = rows.filter((row) => row.bucket === 'money').length;

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 space-y-6">
      {/* Buttons beside the title, subtitle under both: the controls no longer
          take a row of their own above the figures on a phone. */}
      <header className="space-y-1">
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight">Accounts</h1>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <HideBalancesToggle defaultHidden={preferences.hideBalances} />
            <Button asChild size="sm">
              <Link href="/accounts/new">
                <Plus className="size-4" aria-hidden="true" />
                New account
              </Link>
            </Button>
          </div>
        </div>
        <p className="text-muted-foreground text-sm">
          {moneyCount} of your own account{moneyCount === 1 ? '' : 's'} · {rows.length} total in
          Firefly
        </p>
      </header>

      {view === 'money' ? (
        <section className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
          <SummaryTile
            hero
            label="Net worth"
            value={summary.netWorth}
            currency={summary.currency}
            tone="auto"
            note={[
              summary.excludedAccounts > 0
                ? `Today · ${summary.countedAccounts} counted, ${summary.excludedAccounts} archived or off net worth`
                : `Today · ${summary.countedAccounts} accounts counted`,
              summary.convertedCurrencies.length > 0
                ? `includes ${summary.convertedCurrencies.join(', ')} converted${summary.rateAsOf ? ` (rates ${summary.rateAsOf})` : ''}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          <SummaryTile
            label="Assets"
            value={summary.assets}
            currency={summary.currency}
            tone="neutral"
          />
          <SummaryTile
            label="Liabilities"
            value={summary.liabilities}
            currency={summary.currency}
            tone="auto"
            note={
              summary.otherCurrencies.length > 0
                ? `Excludes ${summary.otherCurrencies.map((entry) => entry.currency).join(', ')} — no conversion rate`
                : undefined
            }
          />
        </section>
      ) : null}

      <AccountBrowser
        rows={rows}
        order={appearance.order}
        view={view}
        timezone={session.user.timezone}
        locale={session.user.locale}
      />
    </div>
  );
}

function SummaryTile({
  label,
  value,
  currency,
  tone,
  note,
  hero = false,
}: {
  label: string;
  value: string;
  currency: string;
  tone: 'auto' | 'neutral' | 'income' | 'expense';
  note?: string;
  /** Full width on a phone, with the other two sharing the row beneath it. */
  hero?: boolean;
}) {
  return (
    <Card className={`min-w-0 overflow-hidden ${hero ? 'max-sm:col-span-2' : ''}`}>
      <CardContent className="min-w-0 p-3 sm:p-4">
        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</p>
        <div className="mt-1 min-w-0 sm:mt-1.5">
          <Amount
            value={value}
            currency={currency}
            size="xl"
            compact
            showSign={false}
            tone={tone}
          />
        </div>
        {note ? <p className="text-muted-foreground mt-1 text-xs">{note}</p> : null}
      </CardContent>
    </Card>
  );
}
