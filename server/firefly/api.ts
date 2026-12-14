import 'server-only';
import { cache } from 'react';
import { requireSession } from '@/server/auth/session';
import {
  getConnectionToken,
  getDefaultConnection,
  updateConnectionPrimaryCurrency,
} from '@/server/connections';
import { callFirefly, FireflyRequestError } from './client';
import { probePrimaryCurrency } from './probe';
import { cacheGet, cacheSet, invalidateTags, tagsForPath, ttlForPath } from './cache';
import { forcedConnection } from './connection-context';
import { FIREFLY_OPERATIONS } from '@/spec/generated/operations';

/**
 * The read path used by Server Components (§9.2). Calls Firefly directly from
 * the server — no HTTP hop through our own proxy — and caches the result per
 * connection. Writes go through /api/ff/[...path] so the client can do
 * optimistic updates.
 */

export interface ActiveConnection {
  id: string;
  baseUrl: string;
  token: string;
  label: string;
  primaryCurrency: string;
  fireflyVersion: string | null;
}

/**
 * `cache()` dedupes this for the lifetime of one request, so twelve dashboard
 * widgets share a single session lookup and a single token decryption.
 */
/**
 * Cache slot for the resolved primary currency. It is a real Firefly path, so
 * `tagsForPath` files it under `currencies` and any currency write — including
 * this app's own set-primary action — drops it.
 */
const PRIMARY_CURRENCY_PATH = '/v1/currencies/primary';
/**
 * Short, because this is the one value whose staleness is visible everywhere.
 * A change made through this app drops the cache immediately (the write is
 * tagged `currencies`); a change made in Firefly's own interface is only
 * noticed when this expires, so it is kept to minutes rather than the quarter
 * hour the figures themselves can tolerate.
 */
const PRIMARY_CURRENCY_TTL_SECONDS = 300;

/**
 * The primary currency AS IT IS NOW, not as it was at onboarding.
 *
 * `fireflyConnections.primaryCurrency` is a snapshot taken when the connection
 * was created. Change the primary currency in Firefly afterwards and that
 * column keeps the old code, which produced a genuinely confusing split: pages
 * that read `connection.primaryCurrency` reported the stale currency while
 * pages that take the code off the figures themselves reported the real one, so
 * the same ledger showed two different currencies depending on which screen you
 * were on.
 *
 * Resolved through the ordinary Firefly cache, so this costs one request per
 * TTL per connection rather than one per page, and the stored column is healed
 * when it turns out to be wrong. Any failure falls back to the stored value:
 * an unreachable instance should not change what a currency is called.
 */
export async function resolvePrimaryCurrency(
  connectionId: string,
  baseUrl: string,
  token: string,
  stored: string | null,
): Promise<string> {
  const fallback = stored ?? 'EUR';

  try {
    const hit = await cacheGet<string>(connectionId, PRIMARY_CURRENCY_PATH);
    if (hit) return hit;

    const code = await probePrimaryCurrency(baseUrl, token);
    if (!code) return fallback;

    await cacheSet(connectionId, PRIMARY_CURRENCY_PATH, code, PRIMARY_CURRENCY_TTL_SECONDS);
    if (code !== stored) await updateConnectionPrimaryCurrency(connectionId, code);
    return code;
  } catch {
    return fallback;
  }
}

export const getActiveConnection = cache(async (): Promise<ActiveConnection | null> => {
  // An agent call runs against its own source's connection (see connection-context.ts).
  const forced = forcedConnection();
  if (forced) return forced;
  const session = await requireSession();
  const connection = await getDefaultConnection(session.user.id);
  if (!connection) return null;

  const credentials = await getConnectionToken(session.user.id, connection.id);
  if (!credentials) return null;

  return {
    id: connection.id,
    baseUrl: credentials.baseUrl,
    token: credentials.token,
    label: connection.label,
    primaryCurrency: await resolvePrimaryCurrency(
      connection.id,
      credentials.baseUrl,
      credentials.token,
      connection.primaryCurrency,
    ),
    fireflyVersion: connection.fireflyVersion,
  };
});

export async function requireActiveConnection(): Promise<ActiveConnection> {
  const connection = await getActiveConnection();
  if (!connection) throw new Error('NO_CONNECTION');
  return connection;
}

/** GET a Firefly path, cached. `path` starts with `/v1/…`. */
export async function fireflyGet<T>(path: string, options: { noCache?: boolean } = {}): Promise<T> {
  const connection = await requireActiveConnection();

  if (!options.noCache) {
    const hit = await cacheGet<T>(connection.id, path);
    if (hit) return hit;
  }

  const result = await callFirefly<T>({
    baseUrl: connection.baseUrl,
    token: connection.token,
    path,
  });

  if (!options.noCache) {
    await cacheSet(connection.id, path, result, ttlForPath(path));
  }

  return result;
}

/**
 * A read that must never break the page. Dashboard widgets use this so one
 * failing endpoint degrades to an empty widget instead of blanking the
 * dashboard (E3-13).
 */
/**
 * E21-04/E21-05 — per-request memory of a swallowed read failure.
 *
 * `fireflyGetSafe` exists so one dead widget does not take a page down with
 * it, and that is right. What was wrong is that the page could not tell the
 * difference afterwards: with the instance stopped, `/budgets` rendered "No
 * budgets yet" and offered to create the first one. An empty state that is
 * really an error is worse than an error, because it tells somebody their data
 * is gone.
 *
 * `cache()` gives one object per request, so a page can ask whether any read
 * behind it failed and show the typed error instead of the empty state.
 */
const readFailureStore = cache(() => ({ error: undefined as unknown }));

export function recordReadFailure(error: unknown): void {
  const store = readFailureStore();
  // The first failure is the interesting one; later ones are usually the same
  // instance being unreachable several times over.
  if (store.error === undefined) store.error = error;
}

/** Whatever the first swallowed failure of this request was, if any. */
export function readFailure(): unknown {
  return readFailureStore().error;
}

export async function fireflyGetSafe<T>(path: string, fallback: T): Promise<T> {
  try {
    return await fireflyGet<T>(path);
  } catch (error) {
    recordReadFailure(error);
    return fallback;
  }
}

/**
 * E21-04/E21-05 — a read whose failure the page can SEE.
 *
 * `fireflyGetSafe` swallows everything and hands back the fallback, which on a
 * list page renders as "No budgets yet." when the truth is that the instance
 * is unreachable or the token was revoked. An empty state that is really an
 * error is worse than an error: it tells someone their data is gone.
 *
 * Use this wherever the whole page is that one read. Keep `fireflyGetSafe` for
 * a widget that can reasonably render as absent.
 */
export type FireflyResult<T> = { ok: true; data: T } | { ok: false; error: unknown };

export async function fireflyGetResult<T>(path: string): Promise<FireflyResult<T>> {
  try {
    return { ok: true, data: await fireflyGet<T>(path) };
  } catch (error) {
    return { ok: false, error };
  }
}

export async function fireflyWrite<T>(
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: unknown,
): Promise<T> {
  const connection = await requireActiveConnection();

  const result = await callFirefly<T>({
    baseUrl: connection.baseUrl,
    token: connection.token,
    path,
    method,
    body,
  });

  // §9.6 — a write invalidates every tag family the path touches, plus the
  // derived aggregates that silently depend on it.
  const tags = tagsForPath(path);
  if (tags.includes('transactions') || tags.includes('accounts')) {
    tags.push('summary', 'insight', 'charts');
  }
  await invalidateTags(connection.id, tags);
  const { afterLedgerWrite } = await import('@/server/notifications/after-write');
  await afterLedgerWrite(connection.id, method, path, result);

  return result;
}

export { FireflyRequestError, invalidateTags };

/** E23-04 — the proxy allowlist, derived from the vendored spec. */
const GUARDED = new Set(
  FIREFLY_OPERATIONS.filter((operation) => operation.guarded).map(
    (operation) => `${operation.method.toUpperCase()} ${operation.pattern}`,
  ),
);

export function isGuardedPath(method: string, path: string): boolean {
  for (const entry of GUARDED) {
    const [guardedMethod, pattern] = entry.split(' ') as [string, string];
    if (guardedMethod === method.toUpperCase() && new RegExp(pattern).test(path)) return true;
  }
  return false;
}

/** `..%2F` is one segment to the patterns but may be two to the server behind them. */
function hasHiddenDotSegment(path: string): boolean {
  try {
    return decodeURIComponent(path).split(/[\\/]/).includes('..');
  } catch {
    return true;
  }
}

/** Is this path in the spec at all? Anything unknown is refused. */
export function isKnownPath(method: string, path: string): boolean {
  if (hasHiddenDotSegment(path)) return false;
  return FIREFLY_OPERATIONS.some(
    (operation) =>
      operation.method.toUpperCase() === method.toUpperCase() &&
      new RegExp(operation.pattern).test(path),
  );
}
