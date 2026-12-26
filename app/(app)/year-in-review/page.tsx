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
import { ProgressBar } from '@/components/ui/progress-bar';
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

  const monthly = Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`;
    const point = months.find((m) => m.date.slice(0, 7) === key);
    return point ? Math.abs(point.spent) : 0;
  });
  const cashFlow = buildCashFlow(chart, currency, table).points;
  const peak = Math.max(1, ...cashFlow.map((p) => Math.max(Math.abs(p.earned), Math.abs(p.spent))));
  const yearMonths = Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`;
    const point = cashFlow.find((p) => p.date.slice(0, 7) === key);
    const earnedNum = point ? Math.abs(point.earned) : 0;
    const spentNum = point ? Math.abs(point.spent) : 0;
    const name = monthName(`${key}-01`);
    return {
      key,
      name,
      label: name.slice(0, 1).toUpperCase(),
      earnedPct: (earnedNum / peak) * 100,
      spentPct: (spentNum / peak) * 100,
      earned: money(earnedNum.toFixed(2)),
      spent: money(spentNum.toFixed(2)),
    };
  });
  const average = months.length ? toDecimal(spent).dividedBy(months.length).toFixed(2) : null;
  const keptPositive = !toDecimal(kept).isNegative();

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
          <Card className="from-primary/15 via-primary/5 overflow-hidden bg-gradient-to-br to-transparent">
            <CardContent className="space-y-4 p-6">
              <div className="space-y-1">
                <p className="text-muted-foreground text-sm">
                  {keptPositive ? `You kept` : `You spent more than you earned by`}
                </p>
                <p data-slot="amount" className="text-4xl font-semibold tracking-tight sm:text-5xl">
                  {money(toDecimal(kept).abs().toFixed(2))}
                </p>
                {rate !== null ? (
                  <p className="text-muted-foreground text-sm">
                    {keptPositive
                      ? `${rate}% of everything you earned in ${year}`
                      : `${toDecimal(rate).abs().toFixed(0)}% more than you earned`}
                  </p>
                ) : null}
              </div>
              {rate !== null ? (
                <ProgressBar
                  value={Math.max(0, toDecimal(rate).toNumber())}
                  label={`Share of income kept: ${rate}%`}
                  tone="income"
                  over={!keptPositive}
                />
              ) : null}
              <dl className="grid grid-cols-2 gap-4 pt-2 sm:grid-cols-4">
                {[
                  { label: 'Earned', value: money(earned) },
                  { label: 'Spent', value: money(spent) },
                  ...(average ? [{ label: 'Average month', value: money(average) }] : []),
                  ...(bySpend.length > 1
                    ? [
                        {
                          label: 'Priciest month',
                          value: monthName(bySpend[bySpend.length - 1]!.date),
                        },
                      ]
                    : []),
                ].map((item) => (
                  <div key={item.label} className="min-w-0 space-y-0.5">
                    <dt className="text-muted-foreground text-xs">{item.label}</dt>
                    <dd data-slot="amount" className="text-base font-semibold break-words">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>

          {months.length > 0 ? (
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-medium">Month by month</h2>
                  <p className="text-muted-foreground flex items-center gap-3 text-xs">
                    <span className="flex items-center gap-1">
                      <span className="inline-block size-2 rounded-sm bg-emerald-500" /> Earned
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="bg-primary inline-block size-2 rounded-sm" /> Spent
                    </span>
                  </p>
                </div>
                <div
                  className="grid h-40 grid-cols-12 items-end gap-1 sm:gap-2"
                  role="img"
                  aria-label={`Earned and spent in each month of ${year}`}
                >
                  {yearMonths.map((m) => (
                    <div key={m.key} className="flex h-full min-w-0 flex-col justify-end gap-1">
                      <div className="flex h-full items-end justify-center gap-px">
                        <div
                          className="w-1/2 rounded-t-sm bg-emerald-500/80"
                          style={{ height: `${m.earnedPct}%` }}
                        />
                        <div
                          className="bg-primary/80 w-1/2 rounded-t-sm"
                          style={{ height: `${m.spentPct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="text-muted-foreground grid grid-cols-12 gap-1 text-center text-[10px] sm:gap-2 sm:text-xs">
                  {yearMonths.map((m) => (
                    <span key={m.key}>{m.label}</span>
                  ))}
                </div>
                <table className="sr-only">
                  <caption>Earned and spent by month, {year}</caption>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Earned</th>
                      <th>Spent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearMonths.map((m) => (
                      <tr key={m.key}>
                        <td>{m.name}</td>
                        <td>{m.earned}</td>
                        <td>{m.spent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { title: 'Where it went', rows: topCategories },
              { title: 'Who got the most', rows: topPayees },
            ].map((list) => (
              <Card key={list.title}>
                <CardContent className="space-y-3 p-4">
                  <h2 className="text-sm font-medium">{list.title}</h2>
                  <ol className="space-y-3">
                    {list.rows.map((row, index) => (
                      <li key={row.name} className="space-y-1">
                        <div className="flex justify-between gap-3 text-sm">
                          <span className="truncate">
                            <span className="text-muted-foreground tabular mr-2">{index + 1}</span>
                            {row.name}
                          </span>
                          <span data-slot="amount" className="tabular shrink-0">
                            {money(row.amount)}
                          </span>
                        </div>
                        <ProgressBar
                          value={row.percent}
                          label={`${row.name}: ${Math.round(row.percent)}% of spending`}
                          size="sm"
                        />
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>
            ))}
          </div>
          <ShareCard year={year} highlights={highlights} monthly={monthly} />
        </>
      )}
    </div>
  );
}
