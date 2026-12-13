import 'server-only';
import { classifyLiability } from '@/lib/agent/liabilities';
import type { LiabilityKind } from '@/lib/agent/scopes';
import { withConnection } from '@/server/firefly/connection-context';
import { getAccountsSafe } from '@/server/firefly/queries';
import { buildContext } from './context';

export interface LiabilityAccount {
  name: string;
  /** What Studio takes it to be when the owner has not said. */
  guess: LiabilityKind;
}

/**
 * The accounts the "Cards & loans" editor lists: every active liability, and asset accounts
 * Firefly marks as credit cards. An unreachable Firefly gives an empty list, not an error: the
 * saved profiles are still shown and editable.
 */
export async function liabilityAccounts(
  userId: string,
  connectionId: string,
): Promise<LiabilityAccount[]> {
  try {
    const source = { id: '', userId, connectionId, label: '', settings: {} };
    const ctx = buildContext(source as never, 'UTC', '', '');
    const connection = await ctx.connection();
    const [liabilities, assets] = await withConnection(connection, () =>
      Promise.all([
        getAccountsSafe({ type: 'liabilities', limit: 300 }),
        getAccountsSafe({ type: 'asset', limit: 300 }),
      ]),
    );
    return [
      ...liabilities.data,
      ...assets.data.filter((a) => a.attributes.account_role === 'ccAsset'),
    ]
      .filter((a) => a.attributes.active !== false)
      .map((a) => ({ name: a.attributes.name, guess: classifyLiability(a, {}).kind }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
