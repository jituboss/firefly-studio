import 'server-only';
import { isActiveAccount } from '@/server/auth/active';
import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { fireflyConnections, users } from '@/server/db/schema';
import type { agentSources } from '@/server/db/schema';
import { getConnectionToken } from '@/server/connections';
import { resolvePrimaryCurrency, type ActiveConnection } from '@/server/firefly/api';
import { Ledger } from '@/server/ingest/firefly';
import { withConnection } from '@/server/firefly/connection-context';
import { agentSettingsOf, type AgentSettings } from '@/lib/agent/scopes';
import { now } from '@/lib/date';
import type { Ymd } from '@/lib/ingest/dates';

/** Everything a tool needs to know about who is calling and where it acts. Built once per call. */
export interface AgentContext {
  sourceId: string;
  userId: string;
  label: string;
  settings: AgentSettings;
  timezone: string;
  callId: string;
  origin: string;
  /** Today, in the owner's calendar. */
  today(): Ymd;
  connection(): Promise<ActiveConnection>;
  ledger(): Promise<Ledger>;
  /** Run Studio's own read code (the report queries) against this agent's Firefly. */
  run<T>(work: () => Promise<T>): Promise<T>;
}

export class ConnectionGone extends Error {}

export function buildContext(
  source: typeof agentSources.$inferSelect,
  timezone: string,
  callId: string,
  origin: string,
): AgentContext {
  let connection: Promise<ActiveConnection> | null = null;
  let ledger: Promise<Ledger> | null = null;
  return {
    sourceId: source.id,
    userId: source.userId,
    label: source.label,
    settings: agentSettingsOf(source.settings),
    timezone,
    callId,
    origin,
    today() {
      const local = now(timezone);
      return { y: local.getFullYear(), m: local.getMonth() + 1, d: local.getDate() };
    },
    connection() {
      connection ??= (async () => {
        const [credentials, [row]] = await Promise.all([
          getConnectionToken(source.userId, source.connectionId),
          db
            .select()
            .from(fireflyConnections)
            .where(
              and(
                eq(fireflyConnections.id, source.connectionId),
                eq(fireflyConnections.userId, source.userId),
              ),
            )
            .limit(1),
        ]);
        if (!credentials || !row) throw new ConnectionGone('The Firefly connection is gone.');
        return {
          id: row.id,
          baseUrl: credentials.baseUrl,
          token: credentials.token,
          label: row.label,
          primaryCurrency: await resolvePrimaryCurrency(
            row.id,
            credentials.baseUrl,
            credentials.token,
            row.primaryCurrency,
          ),
          fireflyVersion: row.fireflyVersion,
        };
      })();
      return connection;
    },
    async run(work) {
      return withConnection(await this.connection(), work);
    },
    ledger() {
      ledger ??= (async () => {
        const opened = await Ledger.open(source.userId, source.connectionId);
        if (!opened) throw new ConnectionGone('The Firefly connection is gone.');
        return opened;
      })();
      return ledger;
    },
  };
}

export async function ownerOf(
  userId: string,
): Promise<{ timezone: string; isDemo: boolean } | null> {
  const [row] = await db
    .select({ timezone: users.timezone, isDemo: users.isDemo })
    .from(users)
    .where(and(eq(users.id, userId), isActiveAccount))
    .limit(1);
  return row ? { timezone: row.timezone ?? 'UTC', isDemo: !!row.isDemo } : null;
}
