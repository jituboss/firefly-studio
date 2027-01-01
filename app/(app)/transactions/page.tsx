import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { getPreferences } from '@/server/preferences';
import { getActiveConnection, fireflyGetSafe } from '@/server/firefly/api';
import {
  getAccount,
  getAccountBalanceOn,
  getAccountsSafe,
  getBudget,
  getCategory,
  getExchangeRates,
  searchTransactionsInRange,
} from '@/server/firefly/queries';
import { previousDay, resolveRangeFromParams } from '@/lib/date-range';
import { now, toApiDate } from '@/lib/date';
import { add, toDecimal } from '@/lib/money';
import { buildRateTable } from '@/lib/budget-currency';
import { convertTotal, type CurrencyBucket, type RateTable } from '@/lib/fx';
import { DateRangePicker } from '@/components/date-range-picker';
import { HideBalancesToggle } from '@/components/hide-balances';
import { TransactionFilters } from './filters';
import { TransactionGrid } from './grid';
import { AddTransactionSheet } from '@/components/transactions/add-sheet';
import { SavedViews } from './saved-views';
import { ExportMenu } from './export-menu';
import { SelectionProvider } from './selection';
import { PageTotals } from '@/components/transactions/page-totals';
import { listSavedViews } from '@/server/saved-views';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { FileSpreadsheet, Plus } from 'lucide-react';
import { accountFlowTotals } from '@/lib/account-flow';
import type { Paged, Transaction, TransactionSplit } from '@/server/firefly/types';

export const metadata: Metadata = { title: 'Transactions' };

/**
 * In, out and net for the rows on screen.
 *
 * Deliberately scoped to the current page rather than the whole result set:
 * Firefly's list endpoints carry no totals, and summing only page one while
 * labelling it "this period" would state a number that is simply wrong. One
 * currency at a time, as everywhere else.
 *
 * **Two different questions, depending on `accountId`.**
 *
 * With no account filter the list is "everything that happened", and the
 * meaningful split is income against spending: deposits in, withdrawals out,
 * transfers excluded because moving money between your own accounts is neither.
 *
 * Filtered to ONE account the question changes to "what moved through this
 * account", and transaction type stops being able to answer it. Firefly names a
 * transaction for what it is to the ledger, not for what it is to the account
 * you are looking at, and on a credit card the two come apart completely:
 * paying the card off from a current account is a `withdrawal`, and so is
 * buying something with the card. Counting both as spending reported a card
 * month of 168,000 in and 3,653 out as "out 171,653, net −171,653". In that
 * mode the totals come from which SIDE of each split the account sits on, and
 * transfers count, because a transfer out of this account is money out of it.
 */
/**
 * In, out and net for the rows on screen.
 *
 * Deliberately scoped to the current page rather than the whole result set:
 * Firefly's list endpoints carry no totals, and summing only page one while
 * labelling it "this period" would state a number that is simply wrong.
 *
 * With a rate table, all currency buckets are converted to the primary
 * currency and summed into one figure. Without one, the previous behavior
 * applies: pick one currency and report the rest as excluded.
 *
 * **Two different questions, depending on `accountId`.**
 *
 * With no account filter the list is "everything that happened", and the
 * meaningful split is income against spending: deposits in, withdrawals out,
 * transfers excluded because moving money between your own accounts is neither.
 *
 * Filtered to ONE account the question changes to "what moved through this
 * account", and transaction type stops being able to answer it. Firefly names a
 * transaction for what it is to the ledger, not for what it is to the account
 * you are looking at, and on a credit card the two come apart completely:
 * paying the card off from a current account is a `withdrawal`, and so is
 * buying something with the card. Counting both as spending reported a card
 * month of 168,000 in and 3,653 out as "out 171,653, net −171,653". In that
 * mode the totals come from which SIDE of each split the account sits on, and
 * transfers count, because a transfer out of this account is money out of it.
 */
function pageTotals(
  transactions: Transaction[],
  preferred: string,
  rateTable: RateTable | null,
  accountId?: string,
) {
  const splits = transactions.flatMap((group) => group.attributes.transactions);
  const currencies = new Map<string, TransactionSplit[]>();
  for (const split of splits) {
    const bucket = currencies.get(split.currency_code) ?? [];
    bucket.push(split);
    currencies.set(split.currency_code, bucket);
  }

  // With a rate table, compute per-currency inflow/outflow then convert each
  // bucket to the primary currency and sum.
  if (rateTable) {
    const inflowBuckets: CurrencyBucket[] = [];
    const outflowBuckets: CurrencyBucket[] = [];

    for (const [code, bucketSplits] of currencies) {
      let inflow = toDecimal(0);
      let outflow = toDecimal(0);

      if (accountId) {
        const totals = accountFlowTotals(bucketSplits, accountId, code);
        inflow = toDecimal(totals.inflow);
        outflow = toDecimal(totals.outflow);
      } else {
        for (const split of bucketSplits) {
          if (split.type === 'deposit') inflow = add(inflow, split.amount);
          else if (split.type === 'withdrawal') outflow = add(outflow, split.amount);
        }
      }

      if (!inflow.isZero()) inflowBuckets.push({ currency: code, amount: inflow.toString() });
      if (!outflow.isZero()) outflowBuckets.push({ currency: code, amount: outflow.toString() });
    }

    const inflowResult = convertTotal(inflowBuckets, preferred, rateTable);
    const outflowResult = convertTotal(outflowBuckets, preferred, rateTable);
    const net = toDecimal(inflowResult.total).minus(toDecimal(outflowResult.total));

    const convertedCurrencies = [
      ...new Set([...inflowResult.converted, ...outflowResult.converted]),
    ].sort();
    const unconvertible = [
      ...new Set([...inflowResult.unconvertible, ...outflowResult.unconvertible]),
    ].sort();

    return {
      currency: preferred,
      inflow: inflowResult.total,
      outflow: outflowResult.total,
      net: net.toString(),
      convertedCurrencies,
      unconvertible,
      otherCurrencies: [] as string[],
      rateAsOf: rateTable.asOf,
    };
  }

  // Without a rate table, pick one currency and report the rest as excluded.
  const currency = currencies.has(preferred)
    ? preferred
    : ([...currencies.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? preferred);

  const own = currencies.get(currency) ?? [];
  let inflow = toDecimal(0);
  let outflow = toDecimal(0);

  if (accountId) {
    const totals = accountFlowTotals(own, accountId, currency);
    inflow = toDecimal(totals.inflow);
    outflow = toDecimal(totals.outflow);
  } else {
    for (const split of own) {
      if (split.type === 'deposit') inflow = add(inflow, split.amount);
      else if (split.type === 'withdrawal') outflow = add(outflow, split.amount);
    }
  }

  return {
    currency,
    inflow: inflow.toString(),
    outflow: outflow.toString(),
    net: inflow.minus(outflow).toString(),
    /*
     * Named rather than dropped: a total that quietly omits a currency is a
     * wrong total wearing the clothes of a right one. The page subtitle says
     * so — see the header below.
     */
    otherCurrencies: [...currencies.keys()].filter((code) => code !== currency).sort(),
    convertedCurrencies: [] as string[],
    unconvertible: [] as string[],
    rateAsOf: null as string | null,
  };
}

export default async function TransactionsPage({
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
  const range = resolveRangeFromParams(params, session.user.timezone);
  // Default the quick-add date to today, unless the selected range ends in the
  // past — entering a transaction dated outside the view you are looking at
  // means it vanishes the moment you save it.
  const today = toApiDate(now(session.user.timezone), session.user.timezone);

  const page = Math.max(1, Number.parseInt(String(params.page ?? '1'), 10) || 1);
  const type = typeof params.type === 'string' ? params.type : 'all';
  const accountId = typeof params.account === 'string' ? params.account : undefined;
  const search = typeof params.q === 'string' ? params.q.trim() : '';

  // E14-12 — report drill-through. Each of these scopes the list to one
  // Firefly resource using its own `/…/{id}/transactions` endpoint, the same
  // way `?account=` already does, so a chart element can link to exactly the
  // rows behind it.
  const categoryId = typeof params.category === 'string' ? params.category : undefined;
  const budgetId = typeof params.budget === 'string' ? params.budget : undefined;
  const tag = typeof params.tag === 'string' ? params.tag.trim() : undefined;

  const query = new URLSearchParams({
    start: range.start,
    end: range.end,
    page: String(page),
    limit: '50',
  });
  if (type !== 'all') query.set('type', type);

  // A free-text query uses the search endpoint; everything else is a filtered
  // list, or the account-scoped list when an account is pinned.
  //
  // The search endpoint takes no start/end parameters — it takes operators
  // inside the query string. Without them a search silently ignored the date
  // range the picker was still showing (verified on a live ledger: 23 hits
  // unfiltered against 3 within the month). `type:` and `account_id:` are NOT
  // supported there — they are accepted and ignored — so those two filters are
  // applied below instead of being quietly dropped.
  //
  // E15-02 — the range is only appended when the user has not written their own
  // date operator. Firefly ANDs every term, so a query of `date_after:2026-01-01`
  // combined with an injected `date_after:2026-09-01` silently narrows to the
  // later of the two and the typed operator appears to do nothing.
  const typedDateOperator = /\b(date_after|date_before|date_is):/.test(search);
  const searchQuery = search
    ? typedDateOperator
      ? search
      : `${search} date_after:${range.start} date_before:${range.end}`
    : '';

  const basePath = search
    ? `/v1/search/transactions?query=${encodeURIComponent(searchQuery)}&page=${page}&limit=50`
    : accountId
      ? `/v1/accounts/${accountId}/transactions?${query.toString()}`
      : categoryId
        ? `/v1/categories/${categoryId}/transactions?${query.toString()}`
        : budgetId
          ? `/v1/budgets/${budgetId}/transactions?${query.toString()}`
          : tag
            ? `/v1/tags/${encodeURIComponent(tag)}/transactions?${query.toString()}`
            : `/v1/transactions?${query.toString()}`;

  const [result, assetAccounts, pinnedAccountInfo, scopeName, ratesResult] = await Promise.all([
    fireflyGetSafe<Paged<Transaction>>(basePath, { data: [], meta: {} }).then(async (first) => {
      // The plain dated list has answered an empty page for a range that holds
      // transactions (see searchTransactionsInRange), so an empty first page is
      // re-read through search before the page says "nothing recorded".
      const plain = !search && !accountId && !categoryId && !budgetId && !tag;
      if (!plain || first.data.length > 0 || page !== 1) return first;
      const searched = await searchTransactionsInRange({
        start: range.start,
        end: range.end,
        type: type === 'all' ? undefined : type,
        page,
        limit: 50,
      }).catch(() => null);
      return searched && searched.data.length > 0 ? searched : first;
    }),
    // For the add panel: it opens with an account already chosen, so the
    // common case needs no lookup.
    getAccountsSafe({ type: 'asset' }),
    // An `?account=` filter showed up as nothing but an id in the URL, so the
    // list looked mysteriously short with no visible reason.
    accountId
      ? getAccount(accountId)
          .then((response) => ({
            name: response.data.attributes.name,
            currency: response.data.attributes.currency_code,
          }))
          .catch(() => null)
      : Promise.resolve(null),
    // Same problem for a report drill-through: the header has to name what the
    // list is scoped to, or the short list looks like a bug.
    categoryId
      ? getCategory(categoryId)
          .then((response) => `category: ${response.data.attributes.name}`)
          .catch(() => null)
      : budgetId
        ? getBudget(budgetId)
            .then((response) => `budget: ${response.data.attributes.name}`)
            .catch(() => null)
        : tag
          ? Promise.resolve(`tag: ${tag}`)
          : Promise.resolve(null),
    getExchangeRates(),
  ]);

  const data =
    search && type !== 'all'
      ? result.data.filter((group) => group.attributes.transactions[0]?.type === type)
      : result.data;

  const pagination = result.meta.pagination;
  const pinnedAccount = pinnedAccountInfo?.name ?? null;

  // The PDF statement carries a running balance only when this page IS the
  // account's whole period: one account, no search or type filter, one page.
  // Anything less and a balance carried past a missing line is wrong from that
  // line on. The opening figure is the balance at the end of the day BEFORE the
  // range, the same one reconciliation uses (`getAccountBalanceOn`).
  const completePeriod =
    Boolean(accountId) && !search && type === 'all' && (pagination?.total_pages ?? 1) <= 1;
  const openingBalance =
    accountId && completePeriod
      ? await getAccountBalanceOn(accountId, previousDay(range.start))
          .then((response) => response.data.attributes.current_balance)
          .catch(() => null)
      : null;
  const rateTable = buildRateTable(ratesResult.data);
  const totals = pageTotals(data, connection.primaryCurrency, rateTable, accountId);
  const savedViewsList = await listSavedViews(session.user.id, 'transactions');

  const filtered = Boolean(search) || Boolean(accountId) || Boolean(scopeName) || type !== 'all';

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 space-y-4">
      {/*
        `items-start` and no wrapping. The header used to be
        `flex-wrap items-center justify-between`, which on a phone dropped the
        four controls onto their own line below the title and centred them
        against a two-line heading — the single biggest source of the page's
        clumsiness before any data appeared. The controls are now a shrink-0
        group beside the title, and the subtitle wraps under both.
      */}
      {/*
        The subtitle sits BELOW the row, not beside the buttons.
        Sharing the row meant it was laid out in whatever width the controls
        left over — about 190px on a phone — so "22 matches · This month"
        wrapped onto a second line to say something that fits comfortably on
        one when given the page.
      */}
      <header className="space-y-1">
        <div className="flex items-start justify-between gap-3 max-[359px]:flex-wrap">
          <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight">Transactions</h1>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <HideBalancesToggle defaultHidden={preferences.hideBalances} />
            <DateRangePicker label={range.label} />
            <AddTransactionSheet
              today={range.end > today ? today : range.end}
              currency={connection.primaryCurrency}
              assetAccounts={assetAccounts.data.map((account) => ({
                id: account.id,
                name: account.attributes.name,
              }))}
              label="Add"
            />
            {/* Next to Add, with a label on every screen that has the room: this
                is how most people will first bring a spreadsheet in. */}
            <Button asChild variant="ghost" size="sm" className="max-lg:hidden">
              <Link href="/transactions/rapid">Rapid entry</Link>
            </Button>
            {/* On a phone the same action is a glyph, so the list starts a whole
                band higher; the name stays for screen readers and long-press. */}
            <Button asChild variant="outline" size="sm" className="sm:hidden">
              <Link
                href="/transactions/import"
                aria-label="Import from Excel or CSV"
                title="Import from Excel or CSV"
              >
                <FileSpreadsheet className="text-income size-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="max-sm:hidden">
              <Link href="/transactions/import">
                <FileSpreadsheet className="text-income size-4" aria-hidden="true" />
                Import from Excel
              </Link>
            </Button>
          </div>
        </div>
        {/*
          The page number is no longer here. It is on the pager directly above
          the table and on the one below it, which is where someone who wants to
          move between pages is looking; repeating it up here wrapped the
          subtitle onto a second line on a phone to say it twice.

          The excluded currency IS here, because the totals strip no longer
          carries its own caption and a total that quietly omits a currency is a
          wrong total wearing the clothes of a right one.
        */}
        <p className="text-muted-foreground text-sm">
          {pagination
            ? `${pagination.total.toLocaleString()} match${pagination.total === 1 ? '' : 'es'}`
            : `${data.length} shown`}
          {search
            ? ` · searching “${search}” in ${range.label.toLowerCase()}`
            : ` · ${range.label}`}
          {pinnedAccount ? ` · ${pinnedAccount}` : ''}
          {scopeName ? ` · ${scopeName}` : ''}
          {totals.convertedCurrencies.length > 0
            ? ` · includes ${totals.convertedCurrencies.join(', ')} converted to ${totals.currency}` +
              (totals.unconvertible.length > 0
                ? ` · ${totals.unconvertible.join(', ')} not converted`
                : '')
            : totals.otherCurrencies.length > 0
              ? ` · totals exclude ${totals.otherCurrencies.join(', ')}`
              : totals.unconvertible.length > 0
                ? ` · ${totals.unconvertible.join(', ')} not converted`
                : ''}
        </p>
      </header>

      {/*
        One toolbar row, at every width: search, then three menus that shrink to
        their glyphs on a phone. It previously spent ~800px on chrome before the
        first transaction on a 390px screen; every row removed here is a row of
        data gained.

        The provider wraps the toolbar AND the grid because Export reads the
        same selection the row checkboxes write — see `selection.tsx`.
      */}
      <SelectionProvider>
        <div className="min-w-0">
          <TransactionFilters
            type={type}
            search={search}
            accountId={accountId}
            accountLabel={pinnedAccount}
            scopeLabel={scopeName}
            trailing={
              <>
                <SavedViews
                  views={savedViewsList}
                  currentQuery={{
                    q: search || undefined,
                    type: type === 'all' ? undefined : type,
                    account: accountId,
                  }}
                />
                <ExportMenu
                  transactions={data}
                  rangeLabel={search ? `search-${search}` : range.label}
                  statement={{
                    currency: connection.primaryCurrency,
                    range: { start: range.start, end: range.end, label: range.label },
                    account:
                      accountId && pinnedAccountInfo
                        ? {
                            id: accountId,
                            name: pinnedAccountInfo.name,
                            currency: pinnedAccountInfo.currency,
                            opening: openingBalance,
                          }
                        : null,
                    scopeLabel: scopeName,
                    search: search || undefined,
                    page: pagination?.current_page ?? page,
                    totalPages: pagination?.total_pages ?? 1,
                    locale: session.user.locale,
                    timezone: session.user.timezone,
                  }}
                />
              </>
            }
          />
        </div>

        {data.length === 0 ? (
          <Card>
            <CardContent className="space-y-3 p-12 text-center">
              <p className="text-sm font-medium">
                {filtered
                  ? 'No transactions match these filters.'
                  : `Nothing recorded in ${range.label.toLowerCase()}.`}
              </p>
              <p className="text-muted-foreground text-sm">
                {filtered
                  ? 'Try a wider date range, or clear the filters above.'
                  : 'Pick a different date range, or add the first one.'}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href="/transactions/new">
                    <Plus className="size-4" aria-hidden="true" />
                    New transaction
                  </Link>
                </Button>
                <Button asChild size="sm">
                  <Link href="/transactions/import">
                    <FileSpreadsheet className="size-4" aria-hidden="true" />
                    Import from Excel
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* A Server Component again. It only lived inside the grid so the
                export button could be placed within it, and export is a
                toolbar menu now — so nothing in here holds state. */}
            <PageTotals
              scope={accountId ? 'account' : 'page'}
              native={{
                currency: totals.currency,
                inflow: totals.inflow,
                outflow: totals.outflow,
                net: totals.net,
              }}
              otherCurrencies={totals.otherCurrencies}
              convertedCurrencies={totals.convertedCurrencies}
              unconvertible={totals.unconvertible}
              rateAsOf={totals.rateAsOf}
            />

            <TransactionGrid
              transactions={data}
              timezone={session.user.timezone}
              accountId={accountId}
              /* As data, not as markup: the grid renders the pager twice, above
                 the table and below it. */
              pagination={
                pagination
                  ? {
                      page: pagination.current_page,
                      totalPages: pagination.total_pages,
                      total: pagination.total,
                    }
                  : null
              }
            />
          </>
        )}
      </SelectionProvider>
    </div>
  );
}
