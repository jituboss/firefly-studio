import 'server-only';
import { cardNames } from '@/lib/agent/liabilities';
import { withoutCardPayments, type SplitRow } from '@/lib/agent/ledger-math';
import { getAccountsSafe } from '@/server/firefly/queries';
import type { AgentContext } from './context';
import { loadHistory } from './history';

/**
 * The withdrawals in a period, split into spending and card payments.
 *
 * A card purchase counts when it is made, so the withdrawal that later pays the card off would
 * count the same money twice. Payments are the withdrawals whose destination is one of the owner's
 * card liabilities (the owner says which accounts are cards; see `classifyLiability`), plus any
 * category the owner has marked as "not spending". `include` puts them back.
 */
export async function loadSpending(
  ctx: AgentContext,
  range: { start: string; end: string },
  include: boolean,
): Promise<{ kept: SplitRow[]; excluded: SplitRow[]; truncated: boolean }> {
  const [history, liabilities] = await Promise.all([
    loadHistory(ctx, { ...range, type: 'withdrawal' }),
    ctx.run(() => getAccountsSafe({ type: 'liabilities', limit: 300 })),
  ]);
  const rows = history.rows.map((r) => r.split) as SplitRow[];
  if (include) return { kept: rows, excluded: [], truncated: history.truncated };
  const cards = cardNames(liabilities.data, ctx.settings.liabilities);
  const categories = new Set(ctx.settings.paymentCategories.map((c) => c.trim().toLowerCase()));
  const { kept, excluded } = withoutCardPayments(rows, cards, categories);
  return { kept, excluded, truncated: history.truncated };
}
