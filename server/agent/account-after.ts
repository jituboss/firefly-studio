import 'server-only';
import { searchAccounts, getAccountBalanceOn } from '@/server/firefly/queries';
import { toDecimal } from '@/lib/money';
import { toIso } from '@/lib/ingest/dates';
import type { AgentContext } from './context';

export interface AccountAfter {
  account: string;
  kind: 'asset' | 'liability';
  /** Firefly's signed balance. */
  balance: string;
  currency: string;
  /** For a liability: what is owed, positive. */
  owed?: string;
}

const money = (v: string) => toDecimal(v).toFixed(2);

/**
 * Where an account stands now, so an agent can say "Main now reads 1,200" without another call.
 * Two cheap reads (find the account, read its balance past the cache). Never throws: a failed look-up
 * leaves the answer without it rather than failing a booking that already happened.
 */
export async function accountAfter(
  ctx: AgentContext,
  name: string | null | undefined,
): Promise<AccountAfter | null> {
  if (!name) return null;
  try {
    return await ctx.run(async () => {
      const found = (await searchAccounts(name)).data.find(
        (row) => row.attributes.name.trim().toLowerCase() === name.trim().toLowerCase(),
      );
      if (!found) return null;
      const account = (await getAccountBalanceOn(found.id, toIso(ctx.today()), { noCache: true }))
        .data;
      const a = account.attributes;
      const liability = a.type === 'liabilities' || a.account_role === 'ccAsset';
      if (!liability && a.type !== 'asset') return null;
      const balance = a.current_balance ?? '0';
      return {
        account: a.name,
        kind: liability ? ('liability' as const) : ('asset' as const),
        balance: money(balance),
        currency: (a.currency_code ?? (await ctx.connection()).primaryCurrency).toUpperCase(),
        ...(liability
          ? { owed: money(toDecimal(balance).negated().clamp(0, Infinity).toString()) }
          : {}),
      };
    });
  } catch {
    return null;
  }
}

/** The own account an entry moved money through: where it left from, or arrived at for a deposit. */
export const ownAccountOf = (summary: {
  type: string;
  source: string | null;
  destination: string | null;
}): string | null => (summary.type === 'deposit' ? summary.destination : summary.source);
