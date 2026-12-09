import 'server-only';
import { ok, refused } from '@/lib/agent/envelope';
import { getCurrencies } from '@/server/firefly/queries';
import type { ToolInput } from '@/lib/agent/tools';
import type { AgentContext } from '../context';
import { done } from './shared';

export async function vocabulary(ctx: AgentContext, input: ToolInput<'vocabulary'>) {
  const ledger = await ctx.ledger();
  const directory = await ledger.directory(true);
  if (!directory) {
    return done(
      refused('firefly_unreachable', 'Firefly did not answer, so the names could not be listed.'),
    );
  }
  const q = input.q?.toLowerCase();
  const pick = (names: Iterable<string>) => {
    const all = [...names]
      .filter((n) => !q || n.toLowerCase().includes(q))
      .sort((a, b) => a.localeCompare(b));
    return { total: all.length, names: all.slice(0, input.limit) };
  };
  const want = (kind: string) => !input.kind || input.kind === kind;
  const data: Record<string, unknown> = {};
  if (want('accounts')) {
    const own = [
      ...[...directory.asset].map((name) => ({
        name,
        kind: directory.card.has(name) ? 'card' : 'asset',
      })),
      ...[...directory.liability].map((name) => ({ name, kind: 'liability' })),
    ].filter((a) => !q || a.name.toLowerCase().includes(q));
    own.sort((a, b) => a.name.localeCompare(b.name));
    data.accounts = { total: own.length, items: own.slice(0, input.limit) };
  }
  if (want('categories')) data.categories = pick(directory.category);
  if (want('budgets')) data.budgets = pick(directory.budget);
  if (want('payees')) data.payees = pick(directory.expense);
  if (want('currencies')) {
    const result = await ctx.run(() => getCurrencies());
    data.currencies = result.data
      .filter((c) => (c.attributes as { enabled?: boolean }).enabled !== false)
      .map((c) => (c.attributes as { code: string }).code);
  }
  return done(ok('These are the names that exist. Use them exactly as written.', data));
}
