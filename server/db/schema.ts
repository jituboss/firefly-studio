import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Firefly Studio — application schema (docs/PROJECT_PLAN.md §3).
 *
 * INVARIANT: this database stores identity, connection credentials, preferences
 * and derived artefacts. It stores NO financial records. Firefly III remains the
 * system of record for every account, transaction, budget and balance.
 */

/** Case-insensitive text, for emails. Requires the `citext` extension. */
const citext = customType<{ data: string }>({
  dataType: () => 'citext',
});

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const userStatusEnum = pgEnum('user_status', ['active', 'suspended', 'deleted']);
/**
 * Who may administer this deployment.
 *
 * Deliberately two values and not a permission system. This is a self-hosted
 * app for a household or a small team: the only distinction anyone has needed
 * is "can see and manage every account on this instance" against "can see their
 * own". A role table with grants would be more machinery than the question
 * deserves, and it is far easier to widen this later than to narrow it.
 */
export const userRoleEnum = pgEnum('user_role', ['user', 'admin']);
export const mfaTypeEnum = pgEnum('mfa_type', ['totp', 'webauthn']);
export const emailTokenPurposeEnum = pgEnum('email_token_purpose', [
  'verify_email',
  'reset_password',
  'change_email',
]);
export const themeEnum = pgEnum('theme', ['light', 'dark', 'system']);
export const densityEnum = pgEnum('density', ['comfortable', 'compact']);

/**
 * Connection health. `pending` is the pre-validation state during onboarding;
 * everything else is set by the validator or the hourly health check (E2-24).
 */
export const connectionStatusEnum = pgEnum('connection_status', [
  'pending',
  'ok',
  'unauthorised',
  'unreachable',
  'version_unsupported',
]);

export const reportRunStatusEnum = pgEnum('report_run_status', [
  'queued',
  'running',
  'succeeded',
  'failed',
]);

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: citext('email').notNull(),
    passwordHash: text('password_hash'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    displayName: text('display_name'),
    avatarUrl: text('avatar_url'),
    locale: text('locale').notNull().default('en-US'),
    timezone: text('timezone').notNull().default('UTC'),
    status: userStatusEnum('status').notNull().default('active'),
    /**
     * `admin` unlocks /admin and every action behind it. Defaults to `user`,
     * including for every account that existed before this column — the
     * migration promotes exactly one of them, the first ever registered, so an
     * upgrade does not leave a deployment nobody can administer. After that it
     * is granted by an existing admin or by `pnpm user:admin`.
     */
    role: userRoleEnum('role').notNull().default('user'),
    onboardingCompletedAt: timestamp('onboarding_completed_at', { withTimezone: true }),
    /**
     * E2-21 — wizard progress, so a reload or a new device resumes where the
     * user left off rather than restarting at step 1. Holds only the in-flight
     * base URL and the step reached; never the token.
     */
    onboardingState: jsonb('onboarding_state').$type<{
      step?: number;
      baseUrl?: string;
      detectedVersion?: string;
    }>(),
    /**
     * E2-26 — a shared, published account for evaluating the app.
     *
     * A column rather than an email convention, because the guards read it on
     * every account-level action and "does this address start with demo@" is
     * the kind of check that is one typo from letting a stranger delete the
     * connection. `lib/demo.ts` lists what it refuses.
     */
    isDemo: boolean('is_demo').notNull().default(false),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('users_email_unique')
      .on(table.email)
      .where(sql`${table.deletedAt} is null`),
    index('users_status_idx').on(table.status),
    // Read on every sign-up ("is there an admin yet?") and on every render of
    // the admin page's user list.
    index('users_role_idx').on(table.role),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Only the hash is stored; the raw token lives in the cookie alone.
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    idleExpiresAt: timestamp('idle_expires_at', { withTimezone: true }).notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    /** Set after a step-up re-auth; gates destructive proxy calls (E23-04). */
    elevatedUntil: timestamp('elevated_until', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('sessions_token_hash_unique').on(table.tokenHash),
    index('sessions_user_idx').on(table.userId),
    index('sessions_expires_idx').on(table.expiresAt),
  ],
);

export const oauthAccounts = pgTable(
  'oauth_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('oauth_provider_account_unique').on(table.provider, table.providerAccountId),
    index('oauth_user_idx').on(table.userId),
  ],
);

export const emailTokens = pgTable(
  'email_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: emailTokenPurposeEnum('purpose').notNull(),
    tokenHash: text('token_hash').notNull(),
    /** For change_email: the address being moved to. */
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('email_tokens_hash_unique').on(table.tokenHash),
    index('email_tokens_user_purpose_idx').on(table.userId, table.purpose),
  ],
);

export const mfaCredentials = pgTable(
  'mfa_credentials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: mfaTypeEnum('type').notNull(),
    label: text('label'),
    /** TOTP seed / WebAuthn key material, sealed by server/crypto. */
    secretCiphertext: text('secret_ciphertext').notNull(),
    secretNonce: text('secret_nonce').notNull(),
    secretAuthTag: text('secret_auth_tag').notNull(),
    keyVersion: smallint('key_version').notNull().default(1),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [index('mfa_user_idx').on(table.userId)],
);

export const mfaRecoveryCodes = pgTable(
  'mfa_recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [index('mfa_recovery_user_idx').on(table.userId)],
);

// ---------------------------------------------------------------------------
// Firefly connections — the heart of onboarding (E2-14 … E2-22)
// ---------------------------------------------------------------------------

export const fireflyConnections = pgTable(
  'firefly_connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull().default('My Firefly III'),
    /** Normalised origin + optional path prefix, no trailing slash, no /api/v1. */
    baseUrl: text('base_url').notNull(),

    // --- sealed Personal Access Token (AES-256-GCM, see server/crypto) -------
    tokenCiphertext: text('token_ciphertext').notNull(),
    tokenNonce: text('token_nonce').notNull(),
    tokenAuthTag: text('token_auth_tag').notNull(),
    keyVersion: smallint('key_version').notNull().default(1),
    /** Last 4 characters, for display only — never the token itself. */
    tokenHint: text('token_hint').notNull(),

    // --- probed from GET /api/v1/about and /about/user ----------------------
    fireflyVersion: text('firefly_version'),
    apiVersion: text('api_version'),
    phpVersion: text('php_version'),
    osName: text('os_name'),
    driver: text('driver'),
    remoteUserId: text('remote_user_id'),
    remoteUserEmail: text('remote_user_email'),
    remoteUserRole: text('remote_user_role'),
    primaryCurrency: text('primary_currency'),

    status: connectionStatusEnum('status').notNull().default('pending'),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
    lastOkAt: timestamp('last_ok_at', { withTimezone: true }),
    lastError: text('last_error'),
    isDefault: boolean('is_default').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('firefly_connections_user_idx').on(table.userId),
    // At most one default connection per user.
    uniqueIndex('firefly_connections_one_default')
      .on(table.userId)
      .where(sql`${table.isDefault}`),
    index('firefly_connections_status_idx').on(table.status),
  ],
);

// ---------------------------------------------------------------------------
// Preferences and saved artefacts
// ---------------------------------------------------------------------------

export const userPreferences = pgTable('user_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  theme: themeEnum('theme').notNull().default('system'),
  density: densityEnum('density').notNull().default('comfortable'),
  numberFormat: text('number_format').notNull().default('en-US'),
  dateFormat: text('date_format').notNull().default('medium'),
  weekStart: smallint('week_start').notNull().default(1),
  defaultDateRange: text('default_date_range').notNull().default('this-month'),
  defaultLandingPage: text('default_landing_page').notNull().default('/dashboard'),
  defaultAccountIds: text('default_account_ids')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  dashboardLayout: jsonb('dashboard_layout').$type<Record<string, unknown>>(),
  /**
   * E2-20 — the product tour. Null means it was never offered (every account
   * that finished onboarding before the tour existed), so it does not ambush
   * people who already know the app. Parsed by `lib/tour.ts`.
   */
  tourState: jsonb('tour_state').$type<Record<string, unknown>>(),
  /** The phone bottom bar's two configurable slots. Parsed by `lib/mobile-nav.ts`. */
  mobileNav: jsonb('mobile_nav').$type<Record<string, unknown>>(),
  hideBalances: boolean('hide_balances').notNull().default(false),
  reducedMotion: boolean('reduced_motion').notNull().default(false),
  highContrast: boolean('high_contrast').notNull().default(false),
  /** Quiet hours, digest time and push privacy. Parsed by `lib/notifications/settings.ts`. */
  notificationSettings: jsonb('notification_settings').$type<Record<string, unknown>>(),
  /** Manual account order and colours, keyed by account id. */
  accountAppearance: jsonb('account_appearance').$type<Record<string, unknown>>(),
  ...timestamps,
});

export const savedViews = pgTable(
  'saved_views',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Which list this view belongs to: transactions, accounts, bills … */
    entity: text('entity').notNull(),
    query: jsonb('query').$type<Record<string, unknown>>().notNull(),
    isPinned: boolean('is_pinned').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (table) => [index('saved_views_user_entity_idx').on(table.userId, table.entity)],
);

export const savedReports = pgTable(
  'saved_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type').notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull(),
    scheduleCron: text('schedule_cron'),
    deliverTo: text('deliver_to').array(),
    isPinned: boolean('is_pinned').notNull().default(false),
    ...timestamps,
  },
  (table) => [index('saved_reports_user_idx').on(table.userId)],
);

export const reportRuns = pgTable(
  'report_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    savedReportId: uuid('saved_report_id')
      .notNull()
      .references(() => savedReports.id, { onDelete: 'cascade' }),
    status: reportRunStatusEnum('status').notNull().default('queued'),
    filePath: text('file_path'),
    error: text('error'),
    generatedAt: timestamp('generated_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [index('report_runs_report_idx').on(table.savedReportId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Null for Studio's own kinds (security, admin). */
    connectionId: uuid('connection_id').references(() => fireflyConnections.id, {
      onDelete: 'cascade',
    }),
    kind: text('kind').notNull(),
    category: text('category').notNull().default('system'),
    severity: text('severity').notNull().default('info'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    /** Names the event and its period. Once used it never fires again, read or not. */
    dedupeKey: text('dedupe_key'),
    readAt: timestamp('read_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('notifications_user_unread_idx')
      .on(table.userId)
      .where(sql`${table.readAt} is null`),
    index('notifications_user_created_idx').on(table.userId, table.createdAt),
    uniqueIndex('notifications_user_dedupe_unique').on(table.userId, table.dedupeKey),
  ],
);

/** Only what differs from the catalogue's defaults. */
export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    inApp: boolean('in_app').notNull(),
    push: boolean('push').notNull(),
    email: boolean('email').notNull(),
    params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (table) => [primaryKey({ columns: [table.userId, table.kind] })],
);

export const pushDevices = pgTable(
  'push_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Signing out or revoking the session silences the device. */
    sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull().default('web'),
    token: text('token').notNull(),
    label: text('label').notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    lastError: text('last_error'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('push_devices_token_unique').on(table.token),
    index('push_devices_user_idx').on(table.userId),
  ],
);

/** The outbox for push and email, and the log that answers "I never got it". */
export const notificationDeliveries = pgTable(
  'notification_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').references(() => pushDevices.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    status: text('status').notNull().default('queued'),
    notBefore: timestamp('not_before', { withTimezone: true }).notNull().defaultNow(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('notification_deliveries_due_idx').on(table.status, table.notBefore),
    index('notification_deliveries_notification_idx').on(table.notificationId),
  ],
);

/** Detector state per connection, so a change is noticed once. */
export const connectionWatermarks = pgTable('connection_watermarks', {
  connectionId: uuid('connection_id')
    .primaryKey()
    .references(() => fireflyConnections.id, { onDelete: 'cascade' }),
  state: jsonb('state').$type<Record<string, unknown>>().notNull().default({}),
  /** Opt-in Firefly webhook: its id there, and its secret sealed like the token. */
  webhookId: text('webhook_id'),
  webhookSecretCiphertext: text('webhook_secret_ciphertext'),
  webhookSecretNonce: text('webhook_secret_nonce'),
  webhookSecretAuthTag: text('webhook_secret_auth_tag'),
  webhookKeyVersion: smallint('webhook_key_version'),
  ...timestamps,
});

export const jobRuns = pgTable(
  'job_runs',
  {
    job: text('job').notNull(),
    scopeId: text('scope_id').notNull().default(''),
    lastStartedAt: timestamp('last_started_at', { withTimezone: true }),
    lastFinishedAt: timestamp('last_finished_at', { withTimezone: true }),
    lastError: text('last_error'),
  },
  (table) => [primaryKey({ columns: [table.job, table.scopeId] })],
);

/**
 * A spreadsheet import, from upload to undo (server/import).
 *
 * The parsed rows, the user's corrections and the per-row results are JSON on
 * the batch rather than a table of their own: a batch is read and written
 * whole, at most a few thousand rows, by one user. `committed` is the plan
 * frozen at the moment the import started, so a chunked commit that resumes
 * after a closed tab works from the same plan instead of re-deciding it against
 * a ledger it has already half-changed.
 */
export const importBatches = pgTable(
  'import_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => fireflyConnections.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    /** preview → importing → done → undone. */
    status: text('status').notNull().default('preview'),
    tag: text('tag'),
    options: jsonb('options').$type<Record<string, unknown>>().notNull().default({}),
    rows: jsonb('rows').$type<unknown[]>().notNull(),
    overrides: jsonb('overrides').$type<unknown>().notNull().default({}),
    /** Fingerprint → count of matching splits already in the ledger, at upload. */
    ledger: jsonb('ledger').$type<Record<string, number>>().notNull().default({}),
    committed: jsonb('committed').$type<unknown>(),
    results: jsonb('results').$type<Record<string, unknown>>().notNull().default({}),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [index('import_batches_user_connection_idx').on(table.userId, table.connectionId)],
);

// ---------------------------------------------------------------------------
// Security / operational
// ---------------------------------------------------------------------------

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Nullable so failed sign-in attempts against unknown emails still record.
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entity: text('entity'),
    entityId: text('entity_id'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_log_user_idx').on(table.userId, table.createdAt),
    index('audit_log_action_idx').on(table.action, table.createdAt),
  ],
);

/** Proxy response cache. Used only when REDIS_URL is unset (E22-01). */
export const apiCache = pgTable(
  'api_cache',
  {
    cacheKey: text('cache_key').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id').references(() => fireflyConnections.id, {
      onDelete: 'cascade',
    }),
    /** Cache tags for bulk invalidation on write (see §9.6). */
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    payload: jsonb('payload').notNull(),
    etag: text('etag'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('api_cache_user_idx').on(table.userId),
    index('api_cache_expires_idx').on(table.expiresAt),
  ],
);

/** Sliding-window counters. Used only when REDIS_URL is unset (E22-03). */
export const rateLimits = pgTable(
  'rate_limits',
  {
    bucket: text('bucket').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    count: integer('count').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.bucket, table.windowStart] }),
    index('rate_limits_window_idx').on(table.windowStart),
  ],
);

export const featureFlags = pgTable('feature_flags', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  description: text('description'),
  rules: jsonb('rules').$type<Record<string, unknown>>(),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// Inferred types
// ---------------------------------------------------------------------------

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type FireflyConnection = typeof fireflyConnections.$inferSelect;
export type NewFireflyConnection = typeof fireflyConnections.$inferInsert;
export type UserPreferences = typeof userPreferences.$inferSelect;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type ManagedFireflyUser = typeof managedFireflyUsers.$inferSelect;
export type ConnectionStatus = (typeof connectionStatusEnum.enumValues)[number];
export type UserRole = (typeof userRoleEnum.enumValues)[number];
export type UserStatus = (typeof userStatusEnum.enumValues)[number];

/**
 * The permanent link between an app user and their account on the managed
 * Firefly III instance (the one this deployment operates, if MANAGED_FIREFLY_URL
 * is set).
 *
 * This row outlives any connection built from it. A user may switch to their
 * own Firefly instance and back again any number of times; each switch back has
 * to land on the SAME Firefly account, or their managed ledger would be
 * orphaned and silently replaced with an empty one. That is why the mapping is
 * kept even when no connection currently points at it, and why deleting it is
 * not part of disconnecting.
 *
 * The password is stored sealed because Firefly has no API for minting a token
 * on another user's behalf: re-provisioning means logging in as them through
 * Firefly's own login form, which needs the password back in plaintext at that
 * moment. `server/managed-firefly` is the only place that opens it.
 */
export const managedFireflyUsers = pgTable(
  'managed_firefly_users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The instance this mapping belongs to; re-pointing the env invalidates it. */
    baseUrl: text('base_url').notNull(),
    /** Firefly's own user id, read back from /about/user after provisioning. */
    remoteUserId: text('remote_user_id').notNull(),
    remoteEmail: text('remote_email').notNull(),
    passwordCiphertext: text('password_ciphertext').notNull(),
    passwordNonce: text('password_nonce').notNull(),
    passwordAuthTag: text('password_auth_tag').notNull(),
    keyVersion: smallint('key_version').notNull().default(1),
    lastProvisionedAt: timestamp('last_provisioned_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    // One managed account per user per instance.
    uniqueIndex('managed_firefly_users_user_base_url_unique').on(table.userId, table.baseUrl),
    index('managed_firefly_users_user_idx').on(table.userId),
  ],
);

/**
 * Columns safe to select into a render path. The sealed token fields are
 * deliberately absent — only server/crypto, called from the proxy, reads those.
 */
export const connectionPublicColumns = {
  id: fireflyConnections.id,
  userId: fireflyConnections.userId,
  label: fireflyConnections.label,
  baseUrl: fireflyConnections.baseUrl,
  tokenHint: fireflyConnections.tokenHint,
  fireflyVersion: fireflyConnections.fireflyVersion,
  apiVersion: fireflyConnections.apiVersion,
  remoteUserEmail: fireflyConnections.remoteUserEmail,
  remoteUserRole: fireflyConnections.remoteUserRole,
  primaryCurrency: fireflyConnections.primaryCurrency,
  status: fireflyConnections.status,
  lastCheckedAt: fireflyConnections.lastCheckedAt,
  lastError: fireflyConnections.lastError,
  isDefault: fireflyConnections.isDefault,
  createdAt: fireflyConnections.createdAt,
} as const;

// ---------------------------------------------------------------------------
// Capture — automatic transaction capture from SMS, email and statements
// (docs/CAPTURE.md). Messages are stored before they are parsed, so nothing is
// lost while the model or Firefly is down; the raw text is sealed because it
// carries balances and account numbers.
// ---------------------------------------------------------------------------

export const ingestSources = pgTable(
  'ingest_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Where its transactions are booked. */
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => fireflyConnections.id, { onDelete: 'cascade' }),
    /** `sms` today; `email` and `statement` are the same pipeline with a different front door. */
    kind: text('kind').notNull().default('sms'),
    label: text('label').notNull(),
    /** SHA-256 of the bearer token. The token itself is shown once and never stored. */
    tokenHash: text('token_hash').notNull(),
    /** Last 4 characters, for display only. */
    tokenHint: text('token_hint').notNull(),
    /** Booking policy overrides (see lib/ingest/types.ts `Policy`). */
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
    /** `active` books; `paused` stores the message and does nothing else; `dry_run` parses but never books. */
    status: text('status').notNull().default('active'),
    lastReceivedAt: timestamp('last_received_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('ingest_sources_token_hash_idx').on(table.tokenHash),
    index('ingest_sources_user_idx').on(table.userId),
  ],
);

export const ingestMessages = pgTable(
  'ingest_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => ingestSources.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // --- the message as received, sealed (server/crypto) ---------------------
    rawCiphertext: text('raw_ciphertext'),
    rawNonce: text('raw_nonce'),
    rawAuthTag: text('raw_auth_tag'),
    keyVersion: smallint('key_version').notNull().default(1),
    sender: text('sender'),
    /** SHA-256 of the normalised text, for exact-duplicate detection. */
    contentHash: text('content_hash').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    /** received → processing → booked | skipped | duplicate | needs_input | failed | held */
    status: text('status').notNull().default('received'),
    skipCode: text('skip_code'),
    reason: text('reason'),
    /** `template:<id>` or `model`. */
    parser: text('parser'),
    candidate: jsonb('candidate').$type<Record<string, unknown>>(),
    trace: jsonb('trace').$type<unknown[]>(),
    fireflyGroupId: text('firefly_group_id'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('ingest_messages_source_received_idx').on(table.sourceId, table.receivedAt),
    index('ingest_messages_user_status_idx').on(table.userId, table.status),
    index('ingest_messages_hash_idx').on(table.sourceId, table.contentHash),
    index('ingest_messages_retry_idx')
      .on(table.nextAttemptAt)
      .where(sql`${table.status} in ('received', 'failed')`),
    // halves of a pair waiting for their partner; the sweeper looks for the ones whose time ran out
    index('ingest_messages_held_idx')
      .on(table.nextAttemptAt)
      .where(sql`${table.status} = 'held'`),
  ],
);

// ---------------------------------------------------------------------------
// Agents — a general API so other programs can record, correct and query money
// (docs/AGENTS.md). Deliberately separate from Capture: an agent is not an inbox source, has
// its own tokens and its own tables, and never shows up in Capture's pages. Like Capture, none
// of this is financial data — Firefly stays the system of record; these rows remember who
// created what, and what was asked.
// ---------------------------------------------------------------------------

/** One connected agent: a name, a token (stored hashed), what it may do, and the Firefly it acts on. */
export const agentSources = pgTable(
  'agent_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => fireflyConnections.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    /** SHA-256 of the bearer token. The token itself is shown once and never stored. */
    tokenHash: text('token_hash').notNull(),
    tokenHint: text('token_hint').notNull(),
    /** active | paused. Paused is the kill switch: every call is refused until it is switched back. */
    status: text('status').notNull().default('active'),
    /** Scopes, window, ceiling, plain notes, rate limit, default account (see lib/agent/scopes.ts). */
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('agent_sources_token_idx').on(table.tokenHash),
    index('agent_sources_user_idx').on(table.userId),
  ],
);

/** What each agent created in Firefly, so only that agent can revise or undo it. */
export const agentEntries = pgTable(
  'agent_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => agentSources.id, { onDelete: 'cascade' }),
    /** The call that created it, for the trace. */
    callId: uuid('call_id'),
    /** Firefly's transaction group id. */
    groupId: text('group_id').notNull(),
    /** `record` | `adjust`. */
    kind: text('kind').notNull().default('record'),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull(),
    /** active → undone (the agent took it back) | gone (deleted in Firefly behind our back). */
    state: text('state').notNull().default('active'),
    revisions: integer('revisions').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index('agent_entries_source_created_idx').on(table.sourceId, table.createdAt),
    uniqueIndex('agent_entries_source_group_idx').on(table.sourceId, table.groupId),
  ],
);

/**
 * Every call an agent made: the audit trail the Agents page shows, and the store behind
 * `Idempotency-Key` (the same key and body replays the first answer; a different body is a
 * conflict). A row is written when the call starts, so two identical calls racing cannot both run.
 * The request text is not kept — only what Studio answered.
 */
export const agentCalls = pgTable(
  'agent_calls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => agentSources.id, { onDelete: 'cascade' }),
    tool: text('tool').notNull(),
    idempotencyKey: text('idempotency_key'),
    /** SHA-256 of the canonical input, to tell a replay from a different request under one key. */
    requestHash: text('request_hash').notNull(),
    /** `running` until it finishes, then the envelope status. */
    status: text('status').notNull().default('running'),
    errorCode: text('error_code'),
    httpStatus: integer('http_status'),
    message: text('message'),
    envelope: jsonb('envelope').$type<Record<string, unknown>>(),
    /** How Studio read it, step by step (the same trace Capture shows). */
    trace: jsonb('trace').$type<Record<string, unknown>[]>(),
    /** `rest` | `mcp`. */
    via: text('via').notNull().default('rest'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('agent_calls_source_created_idx').on(table.sourceId, table.createdAt),
    index('agent_calls_user_created_idx').on(table.userId, table.createdAt),
    uniqueIndex('agent_calls_idempotency_idx')
      .on(table.sourceId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
  ],
);

/**
 * A step the agent has to confirm: an entry above the source's amount ceiling, or a balance
 * correction. The token is shown once and stored hashed; it is good for one use, for fifteen minutes.
 */
export const agentDrafts = pgTable(
  'agent_drafts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => agentSources.id, { onDelete: 'cascade' }),
    /** `record` | `adjust`. */
    kind: text('kind').notNull(),
    tokenHash: text('token_hash').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('agent_drafts_token_idx').on(table.tokenHash)],
);

/**
 * Studio's own record of a transaction's versions. Firefly stays the system of record; its audit
 * log has no API, so these are the states Studio has seen, for showing and restoring.
 */
export const transactionVersions = pgTable(
  'transaction_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => fireflyConnections.id, { onDelete: 'cascade' }),
    groupId: text('group_id').notNull(),
    /** `original`, `edited`, `reviewed`, `converted`, `reconciled`, `restored`, `outside`. */
    action: text('action').notNull(),
    /** `you`, `agent:<name>`, or empty when Studio did not make the change. */
    actor: text('actor').notNull().default(''),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('transaction_versions_group_idx').on(
      table.userId,
      table.connectionId,
      table.groupId,
      table.createdAt,
    ),
  ],
);

/** The user's capture configuration: account mappings, rules, aliases, ignores, budgets. */
export const ingestMappings = pgTable(
  'ingest_mappings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    pattern: text('pattern').notNull(),
    value: jsonb('value').$type<Record<string, unknown>>().notNull().default({}),
    enabled: boolean('enabled').notNull().default(true),
    ...timestamps,
  },
  (table) => [index('ingest_mappings_user_kind_idx').on(table.userId, table.kind)],
);

/**
 * A language model the user has chosen to read messages no template recognises. The key is sealed
 * like a Firefly token. `provider` is `ollama`, `openai` (any OpenAI-compatible endpoint) or
 * `anthropic`; no row means the instance default, and no instance default means no model.
 */
export const userAiSettings = pgTable('user_ai_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  baseUrl: text('base_url'),
  model: text('model').notNull(),
  keyCiphertext: text('key_ciphertext'),
  keyNonce: text('key_nonce'),
  keyAuthTag: text('key_auth_tag'),
  keyVersion: smallint('key_version').notNull().default(1),
  keyHint: text('key_hint'),
  /** Send the account balance to the provider. Off by default: reading a transaction does not need it. */
  sendBalance: boolean('send_balance').notNull().default(false),
  enabled: boolean('enabled').notNull().default(true),
  dailyLimit: integer('daily_limit').notNull().default(200),
  ...timestamps,
});

/** E2-07 — passkeys. Only a public key is held, so there is nothing to seal. */
export const passkeys = pgTable(
  'passkeys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    credentialId: text('credential_id').notNull(),
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull().default(0),
    transports: text('transports').array(),
    name: text('name').notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('passkeys_credential_unique').on(table.credentialId),
    index('passkeys_user_idx').on(table.userId),
  ],
);

/** One-time: a challenge is deleted by whoever answers it. */
export const webauthnChallenges = pgTable('webauthn_challenges', {
  id: uuid('id').primaryKey().defaultRandom(),
  challenge: text('challenge').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
