/** E3-15 — the next thirty days of what is already scheduled. */
import { Amount } from '@/components/ui/amount';
import { WidgetCard } from '@/components/dashboard/widgets';
import { fireflyGet } from '@/server/firefly/api';
import type { Account, Bill, Paged, Recurrence } from '@/server/firefly/types';
import { buildForecast, scheduledEvents } from '@/lib/forecast';
import { shiftDays } from '@/lib/notifications/rules';
import { formatDate } from '@/lib/date';
import { add, toDecimal } from '@/lib/money';

const DAYS = 30;

export async function ForecastWidget({
  accounts,
  currency,
  today,
  timezone,
  locale,
}: {
  accounts: Account[];
  currency: string;
  today: string;
  timezone: string;
  locale: string;
}) {
  // Deliberately not `fireflyGetSafe`: a failure here must not replace the
  // whole dashboard with an error, only say that this one card has nothing.
  const end = shiftDays(today, DAYS);
  const data = await Promise.all([
    fireflyGet<Paged<Recurrence>>('/v1/recurrences?limit=200'),
    fireflyGet<Paged<Bill>>(`/v1/bills?start=${today}&end=${end}&limit=50`),
  ]).catch(() => null);

  const counted = accounts.filter(
    (account) =>
      account.attributes.active && (account.attributes.currency_code ?? currency) === currency,
  );
  const leftOut = accounts.filter((account) => account.attributes.active).length - counted.length;

  if (!data || counted.length === 0) {
    return (
      <WidgetCard title="Cash-flow forecast">
        <p className="text-muted-foreground py-6 text-center text-sm">
          {data ? `No ${currency} asset accounts to forecast.` : 'The forecast could not be read.'}
        </p>
      </WidgetCard>
    );
  }

  const [recurrences, bills] = data;
  const forecast = buildForecast({
    today,
    days: DAYS,
    opening: counted
      .reduce((sum, a) => add(sum, a.attributes.current_balance ?? '0'), toDecimal('0'))
      .toString(),
    events: scheduledEvents({
      recurrences: recurrences.data,
      bills: bills.data,
      accountIds: new Set(counted.map((account) => account.id)),
      currency,
    }),
  });

  const values = forecast.points.map((point) => point.balance);
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const line = values
    .map((value, i) => `${(i / DAYS) * 100},${38 - ((value - min) / span) * 36}`)
    .join(' ');
  const day = (date: string) => formatDate(date, { timezone, locale });

  return (
    <WidgetCard title="Cash-flow forecast" href="/recurring">
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-muted-foreground text-xs">In {DAYS} days</p>
          <Amount value={forecast.end} currency={currency} showSign={false} tone="neutral" />
        </div>
        <svg
          viewBox="0 0 100 40"
          preserveAspectRatio="none"
          className="text-primary h-20 w-full"
          role="img"
          aria-label={`Forecast balance over the next ${DAYS} days`}
        >
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="text-muted-foreground flex items-baseline justify-between gap-2 text-xs">
          <span>Lowest, {day(forecast.lowest.date)}</span>
          <Amount
            value={forecast.lowest.balance}
            currency={currency}
            showSign={false}
            tone="auto"
            size="sm"
          />
        </div>
        <ul className="space-y-1">
          {forecast.events.slice(0, 4).map((event, i) => (
            <li key={i} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate">
                <span className="text-muted-foreground text-xs">{day(event.date)} </span>
                {event.label}
              </span>
              <Amount value={event.amount} currency={currency} size="sm" tone="auto" />
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground text-xs">
          Subscriptions and recurring transactions only, not everyday spending.
          {leftOut > 0 ? ` ${leftOut} account(s) in other currencies left out.` : ''}
        </p>
      </div>
    </WidgetCard>
  );
}
