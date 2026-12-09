import 'server-only';
import { detectSubscriptions, type Detected } from '@/lib/agent/subscriptions';
import { addDaysYmd, toIso } from '@/lib/ingest/dates';
import { monthStartBack } from '@/lib/agent/ranges';
import { getAllBills, getRecurrences } from '@/server/firefly/queries';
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
  ].join('|');
  const hit = cache.get(key);
  if (!options.refresh && hit && Date.now() - hit.at < TTL_MS)
    return { ...hit.value, cached: true };

  const from = toIso(monthStartBack(today, options.months));
  const history = await loadHistory(ctx, {
    start: from,
    end: toIso(addDaysYmd(today, 0)),
    type: 'withdrawal',
  });
  const [bills, recurrences] = await ctx.run(() => Promise.all([getAllBills(), getRecurrences()]));
  const detected = detectSubscriptions(
    history.rows
      .filter(({ split }) => split.destination_name)
      .map(({ split }) => ({
        date: split.date,
        amount: split.amount,
        currency: split.currency_code,
        payee: split.destination_name!,
        billId: split.bill_id,
      })),
    bills.data.map((b) => ({ id: b.id, name: b.attributes.name, active: b.attributes.active })),
    {
      today,
      minOccurrences: options.minOccurrences,
      tolerancePercent: options.tolerancePercent,
      recurrences: recurrences.data.map((r) => r.attributes.title),
    },
  );
  const value: Computed = {
    detected,
    computedAt: new Date().toISOString(),
    truncated: history.truncated,
    from,
  };
  cache.set(key, { at: Date.now(), value });
  // Bounded: one entry per agent and setting, dropped after their time.
  for (const [k, v] of cache) if (Date.now() - v.at >= TTL_MS) cache.delete(k);
  return { ...value, cached: false };
}
