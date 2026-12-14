import { z } from 'zod';

/**
 * E1-07 — boot-time environment validation.
 *
 * Imported by every server entry point. A misconfigured deployment fails here,
 * loudly, with the offending variable named — rather than surfacing as a
 * decryption error three screens into onboarding.
 */

const base64Bytes = (expected: number) =>
  z
    .string()
    .min(1)
    .refine(
      (value) => {
        try {
          return Buffer.from(value, 'base64').length === expected;
        } catch {
          return false;
        }
      },
      { message: `must be ${expected} random bytes, base64-encoded` },
    );

const boolish = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const semver = z.string().regex(/^\d+\.\d+\.\d+$/, 'must be a semver string like 6.1.0');

const serverSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: z.url().default('http://localhost:3000'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  DATABASE_URL: z.string().startsWith('postgres'),

  APP_ENCRYPTION_KEY: base64Bytes(32),
  /** Set only while rotating: values sealed with it stay readable (docs/KEY_ROTATION.md). */
  APP_ENCRYPTION_KEY_PREVIOUS: base64Bytes(32).optional(),
  AUTH_SECRET: base64Bytes(32),

  REDIS_URL: z.string().startsWith('redis').optional(),

  FIREFLY_ALLOW_PRIVATE_NETWORKS: boolish.default(false),
  FIREFLY_ALLOW_INSECURE_HTTP: boolish.default(false),
  MIN_FIREFLY_VERSION: semver.default('6.1.0'),
  RECOMMENDED_FIREFLY_VERSION: semver.default('6.2.0'),
  FIREFLY_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(10_000),
  FIREFLY_MAX_RESPONSE_BYTES: z.coerce.number().int().positive().default(26_214_400),

  // E2-28 — mail. `console` keeps the M1 behaviour (links printed to the server
  // log), which is what makes evaluation and local development work with no
  // credentials at all. The two real transports are opt-in, and getEnv()
  // refuses a half-configured one rather than silently falling back to console
  // and swallowing every verification email in production.
  MAIL_TRANSPORT: z.enum(['console', 'smtp', 'resend']).default('console'),
  MAIL_FROM: z.string().default('Firefly Studio <no-reply@localhost>'),
  MAIL_REPLY_TO: z.string().optional(),

  /** Either a full smtp:// or smtps:// URL, or the discrete fields below. */
  SMTP_URL: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().max(65_535).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_SECURE: boolish.optional(),

  RESEND_API_KEY: z.string().optional(),

  // E2-27 — check new passwords against Have I Been Pwned's k-anonymity range
  // API. Off by default: a self-hosted finance app calling a third party on
  // sign-up is the operator's decision, not ours. See server/auth/breach.ts.
  PASSWORD_BREACH_CHECK: boolish.default(false),

  // E2-24 — set to enable /api/cron/health. Left unset the endpoint 404s: an
  // open endpoint that probes every stored Firefly instance on demand would be
  // an outbound-request amplifier.
  CRON_SECRET: z.string().min(16).optional(),

  /**
   * E27 — who drives the notification tick: a timer in this process, an outside
   * cron calling /api/cron/notifications, or nobody.
   */
  SCHEDULER: z.enum(['inprocess', 'external', 'off']).default('inprocess'),

  // E27 — push through Firebase Cloud Messaging. All of these or none.
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  FIREBASE_WEB_API_KEY: z.string().optional(),
  FIREBASE_WEB_APP_ID: z.string().optional(),
  FIREBASE_MESSAGING_SENDER_ID: z.string().optional(),
  FIREBASE_VAPID_PUBLIC_KEY: z.string().optional(),

  // A Firefly III instance this deployment operates on its users' behalf.
  // Setting MANAGED_FIREFLY_URL is what offers the "managed" choice during
  // onboarding; without it the app only ever connects to instances a user
  // supplies. The admin credentials are used to preflight the instance (is
  // registration open?) — provisioning a user does not use them, because
  // Firefly scopes token creation to the session of the user being provisioned.
  MANAGED_FIREFLY_URL: z.string().url().optional(),
  MANAGED_FIREFLY_ADMIN_EMAIL: z.string().email().optional(),
  MANAGED_FIREFLY_ADMIN_PASSWORD: z.string().min(1).optional(),
  MANAGED_FIREFLY_LABEL: z.string().default('Managed Firefly III'),

  // Capture — an instance-wide default language model for reading messages no template
  // recognises. Optional: with none set, Capture reads known bank formats only and sends
  // everything else to the inbox. A user can still bring their own in Capture → Model.
  CAPTURE_AI_PROVIDER: z.enum(['ollama', 'openai', 'anthropic']).optional(),
  CAPTURE_AI_BASE_URL: z.string().url().optional(),
  CAPTURE_AI_MODEL: z.string().min(1).optional(),
  CAPTURE_AI_API_KEY: z.string().min(1).optional(),
  /** Days a message's raw text is kept before it is blanked (the parsed result stays). */
  CAPTURE_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),

  SENTRY_DSN: z.string().optional(),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional(),
  OTEL_SERVICE_NAME: z.string().default('firefly-studio'),
});

export type ServerEnv = z.infer<typeof serverSchema>;

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n');
}

let cached: ServerEnv | undefined;

/**
 * Parse and cache the server environment.
 *
 * Throws on the first invalid variable. Never call this from client code —
 * it would leak secret names into the browser bundle. `lib/env.ts` is server-only
 * by convention and guarded by the check below.
 */
export function getEnv(): ServerEnv {
  if (cached) return cached;

  // Docker Compose cannot express "leave this unset": `FOO: ${FOO:-}` with no
  // FOO in the environment arrives as an empty string, which then fails
  // `.optional()` fields that coerce — SMTP_PORT as a number, CRON_SECRET as a
  // min-length string. That made the documented `--profile app` boot path fail
  // for anyone without mail configured. An empty value means absent.
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== ''));
  const parsed = serverSchema.safeParse(raw);

  if (!parsed.success) {
    const message =
      `\nInvalid environment configuration:\n${formatIssues(parsed.error)}\n\n` +
      `Copy .env.example to .env and fill in the missing values.\n` +
      `Generate a key with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"\n`;
    throw new Error(message);
  }

  assertMailConfigured(parsed.data);

  cached = parsed.data;
  return cached;
}

/**
 * A transport that is selected but not configured is worse than no transport:
 * every verification and reset email disappears, and the only symptom is users
 * who cannot sign up. Fail at boot instead.
 */
function assertMailConfigured(env: ServerEnv): void {
  if (env.MAIL_TRANSPORT === 'smtp' && !env.SMTP_URL && !env.SMTP_HOST) {
    throw new Error(
      '\nMAIL_TRANSPORT=smtp requires SMTP_URL, or SMTP_HOST (plus SMTP_PORT/USER/PASSWORD).\n',
    );
  }
  const firebase = [
    env.FIREBASE_SERVICE_ACCOUNT_JSON,
    env.FIREBASE_WEB_API_KEY,
    env.FIREBASE_WEB_APP_ID,
    env.FIREBASE_MESSAGING_SENDER_ID,
    env.FIREBASE_VAPID_PUBLIC_KEY,
  ];
  if (firebase.some(Boolean) && !firebase.every(Boolean)) {
    throw new Error(
      '\nPush needs all five FIREBASE_* variables, or none of them (docs/PUSH.md).\n',
    );
  }
  if (env.MAIL_TRANSPORT === 'resend' && !env.RESEND_API_KEY) {
    throw new Error('\nMAIL_TRANSPORT=resend requires RESEND_API_KEY.\n');
  }
}

/** Test-only: drop the memoised value so a test can swap process.env. */
export function resetEnvCache(): void {
  cached = undefined;
}

export const isProduction = () => getEnv().NODE_ENV === 'production';
export const isDevelopment = () => getEnv().NODE_ENV === 'development';

/**
 * Public (client-visible) configuration. Everything here is inlined into the
 * browser bundle at build time, so it must contain nothing sensitive.
 */
export const publicEnv = {
  sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN ?? '',
  appName: 'Firefly Studio',
} as const;
