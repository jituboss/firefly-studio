/**
 * Next.js calls this once per server process, before any request is handled.
 * Validating the environment here means a misconfigured deployment fails at
 * boot with a clear message, rather than on the first request that needs a key.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config');
    return;
  }
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  await import('./sentry.server.config');

  // E1-15 — tracing, only when an OTLP collector has been named. Unset, nothing
  // is loaded and nothing is sent.
  if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) {
    const { registerOTel } = await import('@vercel/otel');
    const { scrubTraceValue } = await import('@/lib/trace-scrub');
    registerOTel({
      serviceName: process.env.OTEL_SERVICE_NAME ?? 'firefly-studio',
      spanProcessors: [
        {
          forceFlush: () => Promise.resolve(),
          shutdown: () => Promise.resolve(),
          onStart: () => {},
          onEnd: (span) => {
            (span as { name: string }).name = scrubTraceValue(span.name);
            for (const [key, value] of Object.entries(span.attributes)) {
              if (typeof value === 'string') span.attributes[key] = scrubTraceValue(value);
            }
          },
        },
        'auto',
      ],
    });
  }

  const { getEnv } = await import('@/lib/env');
  const { logger } = await import('@/lib/logger');
  const { initObservability } = await import('@/server/observability');
  const { installAccessLog } = await import('@/server/observability/access-log');

  const env = getEnv();
  initObservability();

  /*
   * E1-16 — before the first request, because it patches the HTTP server that
   * is about to receive them. `register()` is the only hook Next.js gives that
   * is guaranteed to run at that point.
   */
  installAccessLog();

  // Capture: re-read messages that were left half-way, and blank old raw text.
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    (env.NODE_ENV === 'production' || process.env.CAPTURE_SWEEPER === 'true')
  ) {
    const { startCaptureSweeper } = await import('@/server/ingest/sweeper');
    startCaptureSweeper();
  }

  // E27 — the notification tick.
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    env.SCHEDULER === 'inprocess' &&
    (env.NODE_ENV === 'production' || process.env.SCHEDULER === 'inprocess')
  ) {
    const { startScheduler } = await import('@/server/jobs/scheduler');
    startScheduler();
  }

  logger.info(
    {
      nodeEnv: env.NODE_ENV,
      allowPrivateNetworks: env.FIREFLY_ALLOW_PRIVATE_NETWORKS,
      allowInsecureHttp: env.FIREFLY_ALLOW_INSECURE_HTTP,
      minFireflyVersion: env.MIN_FIREFLY_VERSION,
      cache: env.REDIS_URL ? 'redis' : 'postgres-fallback',
    },
    'Firefly Studio starting',
  );
}

export { captureRequestError as onRequestError } from '@sentry/nextjs';
