import 'server-only';
import { detectSubscriptions, type Detected } from '@/lib/agent/subscriptions';
import { addDaysYmd, toIso } from '@/lib/ingest/dates';
import { monthStartBack } from '@/lib/agent/ranges';
import { toDecimal } from '@/lib/money';
import { cardNames } from '@/lib/agent/liabilities';
import { getAccountsSafe, getAllBills, getRecurrences } from '@/server/firefly/queries';
import type { AgentContext } from './context';
import { loadHistory } from './history';

/**
 * Recurring-charge detection for one agent, kept for a few hours: it reads up to two years of
 * history, and the answer does not change between two questions asked an hour apart.
 */

const TTL_MS = 3 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; value: Computed }>();

export interface Options {
  months: number;
  minOccurrences: number;
  tolerancePercent: number;
  refresh?: boolean;
}

export interface Computed {
  detected: Detected;
  computedAt: string;
  truncated: boolean;
  from: string;
}

export async function loadDetected(
  ctx: AgentContext,
  options: Options,
): Promise<Computed & { cached: boolean }> {
  const today = ctx.today();
  const key = [
    ctx.sourceId,
    toIso(today),
    options.months,
    options.minOccurrences,
    options.tolerancePercent,
    ctx.settings.ignoredPayees.join(','),
    JSON.stringify(ctx.settings.liabilities),
  ].join('|');
  const hit = cache.get(key);
  if (!options.refresh && hit && Date.now() - hit.at < TTL_MS)
    return { ...hit.value, cached: true };

  const from = toIso(monthStartBack(today, options.months));
  const range = { start: from, end: toIso(addDaysYmd(today, 0)) };
  const [history, transfers, bills, recurrences, liabilities] = await Promise.all([
    loadHistory(ctx, { ...range, type: 'withdrawal' }),
    // Loan and mortgage payments are often booked as transfers into the liability.
    loadHistory(ctx, { ...range, type: 'transfer' }),
    ctx.run(() => getAllBills()),
    ctx.run(() => getRecurrences()),
    ctx.run(() => getAccountsSafe({ type: 'liabilities', limit: 300 })),
  ]);
  const cards = cardNames(liabilities.data, ctx.settings.liabilities);
  const owed = new Set(liabilities.data.map((a) => a.attributes.name.trim().toLowerCase()));
  const loanPayments = transfers.rows.filter(({ split }) => {
    const to = (split.destination_name ?? '').trim().toLowerCase();
    return owed.has(to) && !cards.has(to);
  });
  const charges = [...history.rows, ...loanPayments]
    .filter(({ split }) => split.destination_name)
    // A card payment is a settlement of purchases already counted, not a recurring charge.
    .filter(({ split }) => !cards.has(split.destination_name!.trim().toLowerCase()))
    .map(({ split }) => {
      // A charge made in a foreign currency is steady in that currency; in the account's currency
      // it moves with the exchange rate, which hides both the pattern and a price rise.
      const foreign =
        split.foreign_currency_code &&
        split.foreign_amount &&
        !toDecimal(split.foreign_amount).isZero();
      return {
        date: split.date,
        amount: foreign ? split.foreign_amount! : split.amount,
        currency: foreign ? split.foreign_currency_code! : split.currency_code,
        payee: split.destination_name!,
        billId: split.bill_id,
      };
    });
  const detected = detectSubscriptions(
    charges,
    bills.data.map((b) => ({ id: b.id, name: b.attributes.name, active: b.attributes.active })),
    {
      today,
      minOccurrences: options.minOccurrences,
      tolerancePercent: options.tolerancePercent,
      recurrences: recurrences.data.map((r) => r.attributes.title),
      ignore: ctx.settings.ignoredPayees,
    },
  );
  const value: Computed = {
    detected,
    computedAt: new Date().toISOString(),
    truncated: history.truncated || transfers.truncated,
    from,
  };
  cache.set(key, { at: Date.now(), value });
  // Bounded: one entry per agent and setting, dropped after their time.
  for (const [k, v] of cache) if (Date.now() - v.at >= TTL_MS) cache.delete(k);
  return { ...value, cached: false };
}
