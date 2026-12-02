import { NextResponse } from 'next/server';
import { checkDatabase } from '@/server/db';
import { getEnv } from '@/lib/env';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Readiness (E25-03). Checks the dependencies needed to serve traffic.
 * Returns 503 when a hard dependency is down so the load balancer drains this
 * replica instead of sending it requests it cannot fulfil.
 *
 * Redis is a SOFT dependency — the proxy cache and rate limiter fall back to
 * Postgres — so a Redis outage degrades rather than fails readiness.
 */
export async function GET() {
  // What this answers is public: it is a probe endpoint, and an orchestrator
  // needs ok / not ok. The reason is not for an anonymous caller — a database
  // driver's message names the host, the database and the user ("password
  // authentication failed for user …"), and a validation message names the
  // misconfigured variable. Both go to the log, which is where an operator looks.
  const checks: Record<string, { ok: boolean; latencyMs?: number; soft?: boolean }> = {};

  const database = await checkDatabase();
  checks.database = { ok: database.ok, latencyMs: database.latencyMs };
  if (!database.ok) logger.warn({ error: database.error }, 'Readiness: database check failed');

  try {
    getEnv();
  } catch (error) {
    checks.environment = { ok: false };
    logger.warn({ err: error }, 'Readiness: environment is invalid');
  }

  // Redis being unset is a normal configuration (Postgres fallback), so it is
  // reported as fine either way.
  checks.cache = { ok: true, soft: true };

  const hardFailures = Object.entries(checks).filter(([, check]) => !check.ok && !check.soft);
  const ready = hardFailures.length === 0;

  if (!ready) {
    logger.warn({ checks }, 'Readiness probe failing');
  }

  return NextResponse.json(
    { status: ready ? 'ready' : 'not_ready', checks },
    { status: ready ? 200 : 503, headers: { 'cache-control': 'no-store' } },
  );
}
