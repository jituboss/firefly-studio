import 'server-only';
import { ok } from '@/lib/agent/envelope';
import type { ToolInput } from '@/lib/agent/tools';
import type { AgentContext } from '../context';
import { loadDetected } from '../detected';
import { done } from './shared';

export async function subscriptions(ctx: AgentContext, input: ToolInput<'subscriptions'>) {
  const found = await loadDetected(ctx, {
    months: input.months,
    minOccurrences: input.min_occurrences,
    tolerancePercent: input.tolerance_percent,
    refresh: !!input.refresh,
  });
  const { series, changes, missed, untracked } = found.detected;
  const active = series.filter((s) => s.status !== 'stopped');
  const meta = {
    computed_at: found.computedAt,
    from_cache: found.cached,
    history_from: found.from,
    ...(found.truncated ? { truncated: true } : {}),
    settings: {
      months: input.months,
      min_occurrences: input.min_occurrences,
      tolerance_percent: input.tolerance_percent,
    },
  };
  const note = found.truncated ? ' (Only the newest part of a very long history was read.)' : '';

  switch (input.what) {
    case 'changes':
      return done(
        ok(
          (changes.length
            ? `${changes.length} recurring charge${changes.length === 1 ? '' : 's'} changed price: ${changes
                .slice(0, 3)
                .map(
                  (c) =>
                    `${c.payee} ${c.old_amount} → ${c.new_amount} (${c.percent > 0 ? '+' : ''}${c.percent}%)`,
                )
                .join('; ')}.`
            : 'No recurring charge changed price.') + note,
          { ...meta, changes },
        ),
      );
    case 'missed':
      return done(
        ok(
          (missed.length
            ? `${missed.length} expected charge${missed.length === 1 ? '' : 's'} did not arrive: ${missed
                .slice(0, 3)
                .map((m) => `${m.payee} (expected ${m.expected_on})`)
                .join('; ')}.`
            : 'No expected charge is missing.') + note,
          { ...meta, missed },
        ),
      );
    case 'untracked':
      return done(
        ok(
          (untracked.length
            ? `${untracked.length} recurring charge${untracked.length === 1 ? '' : 's'} not yet a bill in Firefly: ${untracked
                .slice(0, 5)
                .map((s) => `${s.payee} ${s.typical_amount} ${s.currency} ${s.cadence}`)
                .join('; ')}.`
            : 'Every recurring charge is already tracked.') + note,
          { ...meta, untracked },
        ),
      );
    case 'all':
      return done(
        ok(
          (active.length
            ? `${active.length} recurring charge${active.length === 1 ? '' : 's'} found; ${untracked.length} not tracked as a bill.`
            : 'No recurring charges found.') + note,
          { ...meta, subscriptions: series },
        ),
      );
  }
}
