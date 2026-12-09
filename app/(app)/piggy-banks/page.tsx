import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Plus, PiggyBank as PiggyBankIcon } from 'lucide-react';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/error-state';
import { getSession } from '@/server/auth/session';
import { getActiveConnection, readFailure } from '@/server/firefly/api';
import { getExchangeRates, getPiggyBanks } from '@/server/firefly/queries';
import { buildRateTable } from '@/lib/budget-currency';
import { convert } from '@/lib/fx';
import type { PiggyBank } from '@/server/firefly/types';
import { parseFireflyDate, now, differenceInCalendarDays } from '@/lib/date';
import { add, subtract, toDecimal } from '@/lib/money';
import { Amount } from '@/components/ui/amount';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { classifyError } from '@/lib/error-taxonomy';

export const metadata: Metadata = { title: 'Piggy banks' };

function piggyStatus(
  p: PiggyBank['attributes'],
  timezone: string,
): { label: string; variant: 'income' | 'expense' | 'warning' | 'secondary' } | null {
  const targetAmount = p.target_amount;
  const targetDate = p.target_date;
  const currentPercent = p.percentage ?? 0;

  if (!targetAmount || !targetDate) return null;
  if (currentPercent >= 100) return { label: 'Target reached', variant: 'income' };

  const today = now(timezone);
  const start = p.start_date ? parseFireflyDate(p.start_date, timezone) : today;
  const end = parseFireflyDate(targetDate, timezone);
  const totalDays = Math.max(1, differenceInCalendarDays(end, start));
  const elapsedDays = Math.max(0, Math.min(totalDays, differenceInCalendarDays(today, start)));
  const expectedPercent = (elapsedDays / totalDays) * 100;

  if (currentPercent >= expectedPercent) return { label: 'On track', variant: 'income' };
  if (currentPercent >= expectedPercent - 10)
    return { label: 'Slightly behind', variant: 'warning' };
  return { label: 'Behind', variant: 'expense' };
}

/** E9-01 / E9-04 — piggy bank list with progress rings, required-per-month, and on-track status. */
export default async function PiggyBanksPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const connection = await getActiveConnection();
  if (!connection) redirect('/onboarding');

  const result = await getPiggyBanks();

  // Anything behind schedule first, then by how far along it is. Alphabetical
  // put the goal you are failing at wherever its name happened to fall.
  const URGENCY = { Behind: 0, 'Slightly behind': 1, 'On track': 2, 'Target reached': 3 };
  const piggies = [...result.data].sort((a, b) => {
    const left = piggyStatus(a.attributes, session.user.timezone)?.label;
    const right = piggyStatus(b.attributes, session.user.timezone)?.label;
    const rank = (label?: string) => (label ? (URGENCY[label as keyof typeof URGENCY] ?? 4) : 4);
    return (
      rank(left) - rank(right) ||
      (b.attributes.percentage ?? 0) - (a.attributes.percentage ?? 0) ||
      a.attributes.name.localeCompare(b.attributes.name)
    );
  });

  // Totals in the connection's currency; a goal in another currency is converted when a rate
  // exists, and left out (and said so below) when it does not.
  const currency = connection.primaryCurrency;
  const rateTable = buildRateTable((await getExchangeRates()).data);
  const leftOut = new Set<string>();
  let totalSaved = toDecimal(0);
  let totalTarget = toDecimal(0);
  for (const piggy of piggies) {
    const code = (piggy.attributes.currency_code ?? currency).toUpperCase();
    const toPrimary = (value: string): string | null =>
      code === currency.toUpperCase() ? value : convert(value, code, currency, rateTable);
    const saved = toPrimary(piggy.attributes.current_amount ?? '0');
    const target = toPrimary(piggy.attributes.target_amount ?? '0');
    if (saved === null || target === null) {
      leftOut.add(code);
      continue;
    }
    totalSaved = add(totalSaved, saved);
    totalTarget = add(totalTarget, target);
  }
  const stillToSave = subtract(totalTarget, totalSaved);

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Piggy banks</h1>
          <p className="text-muted-foreground text-sm">
            {piggies.length} goal{piggies.length === 1 ? '' : 's'}
            {piggies.length > 0
              ? ` · ${piggies.filter((piggy) => (piggy.attributes.percentage ?? 0) >= 100).length} reached`
              : ''}
          </p>
        </div>
        <Button asChild size="sm">
          <Link href="/piggy-banks/new">
            <Plus className="size-4" aria-hidden="true" />
            New
          </Link>
        </Button>
      </header>

      {piggies.length > 0 && !totalTarget.isZero() ? (
        <section className="grid min-w-0 gap-4 sm:grid-cols-3">
          <GoalTile label="Saved" value={totalSaved.toString()} currency={currency} tone="income" />
          <GoalTile label="Target" value={totalTarget.toString()} currency={currency} />
          <GoalTile
            label={stillToSave.isNegative() ? 'Past target by' : 'Still to save'}
            value={stillToSave.abs().toString()}
            currency={currency}
            tone={stillToSave.isNegative() ? 'income' : 'neutral'}
          />
        </section>
      ) : null}
      {leftOut.size > 0 ? (
        <p className="text-muted-foreground -mt-3 text-xs">
          {[...leftOut].sort().join(', ')} goals are not in these totals — no exchange rate.
        </p>
      ) : null}

      {piggies.length === 0 ? (
        readFailure() ? (
          <ErrorState kind={classifyError(readFailure())} />
        ) : (
          <EmptyState
            icon={PiggyBankIcon}
            title="No piggy banks yet"
            description="A piggy bank earmarks part of an account for a goal — a deposit, a holiday, a new boiler — without moving the money anywhere."
            action={{ label: 'Create your first piggy bank', href: '/piggy-banks/new' }}
          />
        )
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {piggies.map((piggy) => {
            const p = piggy.attributes;
            const rowCurrency = p.currency_code ?? connection.primaryCurrency;
            const percent = Math.min(100, Math.max(0, p.percentage ?? 0));
            const status = piggyStatus(p, session.user.timezone);

            return (
              <li key={piggy.id}>
                <Link href={`/piggy-banks/${piggy.id}`}>
                  <Card className="hover:bg-accent/30 min-w-0 transition-colors">
                    <CardContent className="min-w-0 space-y-3 p-5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{p.name}</span>
                        <div className="flex shrink-0 items-center gap-2">
                          {status ? <Badge variant={status.variant}>{status.label}</Badge> : null}
                          <span className="text-muted-foreground tabular text-xs">
                            {percent.toFixed(0)}%
                          </span>
                        </div>
                      </div>
                      <ProgressBar
                        value={percent}
                        tone="income"
                        label={`${p.name} savings progress`}
                      />
                      <div className="flex items-center justify-between text-sm">
                        <Amount
                          value={p.current_amount}
                          currency={rowCurrency}
                          showSign={false}
                          tone="neutral"
                        />
                        <span className="text-muted-foreground">
                          of{' '}
                          <Amount
                            value={p.target_amount}
                            currency={rowCurrency}
                            showSign={false}
                            tone="neutral"
                            size="sm"
                          />
                        </span>
                      </div>
                      {p.save_per_month && !p.save_per_month.startsWith('-') ? (
                        <p className="text-muted-foreground flex flex-wrap items-center gap-1 text-xs">
                          Save
                          <Amount
                            value={p.save_per_month}
                            currency={rowCurrency}
                            size="sm"
                            showSign={false}
                            tone="neutral"
                          />
                          a month to reach your target
                        </p>
                      ) : null}
                      {status?.label === 'Behind' || status?.label === 'Slightly behind' ? (
                        <p className="text-xs">
                          {status.label === 'Behind' ? (
                            <span className="text-expense">
                              Behind schedule — increase monthly savings or extend the target date.
                            </span>
                          ) : (
                            <span className="text-warning">Slightly behind schedule.</span>
                          )}
                        </p>
                      ) : null}
                    </CardContent>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function GoalTile({
  label,
  value,
  currency,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  currency: string;
  tone?: 'neutral' | 'income';
}) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardContent className="min-w-0 p-4">
        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</p>
        <div className="mt-1.5 min-w-0">
          <Amount
            value={value}
            currency={currency}
            size="xl"
            compact
            showSign={false}
            tone={tone}
          />
        </div>
      </CardContent>
    </Card>
  );
}
