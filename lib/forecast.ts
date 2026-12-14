/**
 * E3-15 — where the money is heading: today's balance plus the subscriptions and
 * recurring transactions already scheduled. It knows nothing about day-to-day
 * spending, and the widget says so.
 */
import { add, divide, toDecimal } from '@/lib/money';
import { shiftDays } from '@/lib/notifications/rules';
import type { Bill, Recurrence } from '@/server/firefly/types';

export interface ForecastEvent {
  date: string;
  /** Signed: money in is positive. */
  amount: string;
  label: string;
}

export interface Forecast {
  points: Array<{ date: string; balance: number }>;
  end: string;
  lowest: { date: string; balance: string };
  events: ForecastEvent[];
}

export function buildForecast(input: {
  opening: string;
  events: ForecastEvent[];
  today: string;
  days: number;
}): Forecast {
  const last = shiftDays(input.today, input.days);
  const events = input.events
    .filter((event) => event.date > input.today && event.date <= last)
    .sort((a, b) => a.date.localeCompare(b.date));
  let balance = toDecimal(input.opening);
  let lowest = { date: input.today, balance };
  const points: Forecast['points'] = [];
  for (let offset = 0; offset <= input.days; offset += 1) {
    const date = shiftDays(input.today, offset);
    for (const event of events) {
      if (event.date === date) balance = add(balance, event.amount);
    }
    if (balance.lessThan(lowest.balance)) lowest = { date, balance };
    points.push({ date, balance: balance.toNumber() });
  }
  return {
    points,
    end: balance.toFixed(2),
    lowest: { date: lowest.date, balance: lowest.balance.toFixed(2) },
    events,
  };
}

/**
 * What Firefly already knows is coming, in one currency. A subscription that a
 * recurring transaction pays is counted once, through the recurrence; a
 * transfer between two of the counted accounts moves nothing.
 */
export function scheduledEvents(input: {
  recurrences: Recurrence[];
  bills: Bill[];
  accountIds: ReadonlySet<string>;
  currency: string;
}): ForecastEvent[] {
  const events: ForecastEvent[] = [];
  const paidByRecurrence = new Set<string>();

  for (const { attributes } of input.recurrences) {
    if (!attributes.active) continue;
    for (const split of attributes.transactions) {
      if (split.bill_id) paidByRecurrence.add(String(split.bill_id));
      if ((split.currency_code ?? input.currency) !== input.currency) continue;
      const from = input.accountIds.has(String(split.source_id));
      const to = input.accountIds.has(String(split.destination_id));
      if (from === to) continue;
      const amount = toDecimal(split.amount).abs();
      for (const repetition of attributes.repetitions) {
        for (const occurrence of repetition.occurrences ?? []) {
          events.push({
            date: occurrence.slice(0, 10),
            amount: (to ? amount : amount.negated()).toString(),
            label: attributes.title,
          });
        }
      }
    }
  }

  for (const { id, attributes } of input.bills) {
    if (!attributes.active || paidByRecurrence.has(id)) continue;
    if ((attributes.currency_code ?? input.currency) !== input.currency) continue;
    const expected = divide(add(attributes.amount_min, attributes.amount_max), '2');
    for (const date of attributes.pay_dates ?? []) {
      events.push({
        date: date.slice(0, 10),
        amount: expected.negated().toString(),
        label: attributes.name,
      });
    }
  }
  return events;
}
