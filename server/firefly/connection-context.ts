import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ActiveConnection } from './api';

/**
 * Run code against a specific Firefly connection instead of the signed-in user's.
 *
 * Everything that reads Firefly for a page (`getAccounts`, the report queries, the exchange
 * rates) finds its connection through `getActiveConnection`, which needs a browser session.
 * An agent has a token, not a session — but it is entitled to exactly the same figures the
 * report pages show. Rather than copy those queries, the agent layer runs them inside
 * `withConnection`, and `getActiveConnection` answers with the connection set here. The numbers
 * then come from the same code the report pages use, so they cannot drift apart.
 *
 * Nothing outside `server/agent/` sets this.
 */
const store = new AsyncLocalStorage<ActiveConnection>();

export const forcedConnection = (): ActiveConnection | undefined => store.getStore();

export function withConnection<T>(connection: ActiveConnection, run: () => Promise<T>): Promise<T> {
  return store.run(connection, run);
}
