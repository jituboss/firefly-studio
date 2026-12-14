import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/session';
import { getActiveConnection, readFailure } from '@/server/firefly/api';
import { getExchangeRates } from '@/server/firefly/queries';
import {
  getCashFlowChart,
  getExpenseByCategoryScoped,
  getExpenseByDestination,
  getExpenseTotal,
  getIncomeTotal,
} from '@/server/firefly/report-queries';
import { buildBreakdown, buildCashFlow, insightTotal } from '@/lib/reports';
import { buildRateTable } from '@/lib/budget-currency';
import { subtract, toDecimal, formatMoney } from '@/lib/money';
import { now, toApiDate } from '@/lib/date';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/error-state';
import { classifyError } from '@/lib/error-taxonomy';
import { ShareCard } from './share-card';

export const metadata: Metadata = { title: 'Year in review' };

/** E14-14 — one calendar year, told in a few figures. */
export default async function YearInReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const connection = await getActiveConnection();
  if (!connection) redirect('/onboarding');

  const today = toApiDate(now(session.user.timezone), session.user.timezone);
  const thisYear = Number.parseInt(today.slice(0, 4), 10);
  const asked = Number.parseInt(String((await searchParams).year ?? ''), 10);
  const year = asked >= 1970 && asked <= thisYear ? asked : thisYear;
  const scope = { start: `${year}-01-01`, end: year === thisYear ? today : `${year}-12-31` };

  const [income, expense, categories, payees, chart, rates] = await Promise.all([
    getIncomeTotal(scope),
    getExpenseTotal(scope),
    getExpenseByCategoryScoped(scope),
    getExpenseByDestination(scope),
    getCashFlowChart(scope),
    getExchangeRates(),
  ]);

  const table = buildRateTable(rates.data);
  const currency = connection.primaryCurrency;
  const earned = insightTotal(income, currency, table);
  const spent = insightTotal(expense, currency, table);
  const kept = subtract(earned, spent).toFixed(2);
  const topCategories = buildBreakdown(
    categories,
    currency,
    { limit: 5, rollUp: false },
    table,
  ).rows;
  const topPayees = buildBreakdown(payees, currency, { limit: 5, rollUp: false }, table).rows;
  const months = buildCashFlow(chart, currency, table).points.filter((point) => point.spent !== 0);
  const bySpend = [...months].sort((a, b) => Math.abs(a.spent) - Math.abs(b.spent));

  const locale = session.user.locale;
  const money = (value: string) => formatMoney(value, { currency, locale });
  const monthName = (date: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(
      Date.UTC(year, Number.parseInt(date.slice(5, 7), 10) - 1, 1),
    );
  const rate = toDecimal(earned).greaterThan(0)
    ? toDecimal(kept).dividedBy(earned).times(100).toFixed(0)
    : null;

  const highlights = [
    { label: 'Earned', value: money(earned) },
    { label: 'Spent', value: money(spent) },
    { label: 'Kept', value: rate === null ? money(kept) : `${money(kept)} (${rate}%)` },
    ...(topCategories[0] ? [{ label: 'Biggest category', value: topCategories[0].name }] : []),
    ...(bySpend.length > 1
      ? [
          { label: 'Most expensive month', value: monthName(bySpend[bySpend.length - 1]!.date) },
          { label: 'Lightest month', value: monthName(bySpend[0]!.date) },
        ]
      : []),
  ];

  return (
    <div className="mx-auto w-full max-w-3xl min-w-0 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{year} in review</h1>
          <p className="text-muted-foreground text-sm">
            {year === thisYear ? 'So far this year' : 'The whole year'}, in {currency}
          </p>
        </div>
        <nav aria-label="Year" className="flex gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/year-in-review?year=${year - 1}`}>{year - 1}</Link>
          </Button>
          {year < thisYear ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/year-in-review?year=${year + 1}`}>{year + 1}</Link>
            </Button>
          ) : null}
        </nav>
      </header>

      {readFailure() ? (
        <ErrorState kind={classifyError(readFailure())} />
      ) : toDecimal(earned).isZero() && toDecimal(spent).isZero() ? (
        <p className="text-muted-foreground py-10 text-center text-sm">
          Nothing recorded in {year}.
        </p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {highlights.map((item) => (
              <li key={item.label}>
                <Card className="h-full">
                  <CardContent className="space-y-1 p-4">
                    <p className="text-muted-foreground text-xs">{item.label}</p>
                    <p
                      data-slot="amount"
                      className="text-base font-semibold break-words sm:text-lg"
                    >
                      {item.value}
                    </p>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { title: 'Where it went', rows: topCategories },
              { title: 'Who got the most', rows: topPayees },
            ].map((list) => (
              <Card key={list.title}>
                <CardContent className="space-y-2 p-4">
                  <h2 className="text-sm font-medium">{list.title}</h2>
                  <ol className="space-y-1">
                    {list.rows.map((row) => (
                      <li key={row.name} className="flex justify-between gap-3 text-sm">
                        <span className="truncate">{row.name}</span>
                        <span data-slot="amount" className="tabular shrink-0">
                          {money(row.amount)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>
            ))}
          </div>
          <ShareCard year={year} highlights={highlights} />
        </>
      )}
    </div>
  );
}
