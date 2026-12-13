# Firefly III Front-End Client — Project Plan & Backlog

> **Working title:** Firefly Studio
> **Document status:** v1.0 — living document, use as the backlog of record
> **Last updated:** 2026-09-30 (at `v0.12.0`) — status summary in §8.0
> **API target:** Firefly III **v6.5.5** API v1 (164 paths / 230 operations, 28 resource groups) — spec generated 2026-03-15
> **Minimum supported Firefly III:** 6.2.0 (degrade gracefully to 6.1.x)

---

## 1. Overview

### 1.1 What we are building

A modern, self-hostable web client for [Firefly III](https://firefly-iii.org) that replaces its stock UI with a
professional personal-accounting experience: a real dashboard, first-class reporting, fast transaction entry, and
complete coverage of the Firefly III REST API.

The client is **not** a fork of Firefly III. Firefly remains the system of record. Our app is a presentation and
workflow layer that owns its own identity system, so a household can sign in to _our_ app and attach _their_ Firefly
instance.

### 1.2 Two-tier identity — the core architectural idea

```
┌─────────────┐   our session cookie   ┌──────────────────────┐   Bearer PAT    ┌──────────────┐
│   Browser   │ ─────────────────────► │  Our Next.js server  │ ──────────────► │ Firefly III  │
│  (no PAT)   │ ◄───────────────────── │  + Postgres          │ ◄────────────── │  instance    │
└─────────────┘      JSON / RSC        └──────────────────────┘   api/v1/*      └──────────────┘
                                          PAT encrypted at rest
```

1. **App identity** — email + password (Argon2id) against our own Postgres. Sessions, MFA, password reset, audit log.
2. **Firefly identity** — after sign-up the user is onboarded to supply their Firefly **base URL** and **Personal
   Access Token**. The PAT is encrypted (AES-256-GCM envelope) and stored in Postgres.
3. **All Firefly traffic is proxied server-side.** The PAT never reaches the browser. This gives us caching, rate
   limiting, audit logging, SSRF protection, and support for Firefly instances that are not publicly reachable or do
   not send CORS headers.

### 1.3 Goals

- **Complete API coverage** — every Firefly III v1 resource group is reachable from the UI (see §7 inventory).
- **Best-in-class UX** — sub-second perceived navigation, keyboard-first transaction entry, command palette,
  responsive down to 375px, light/dark, WCAG 2.2 AA.
- **Reporting that Firefly doesn't have** — net worth trend, cash-flow Sankey, budget burn-down, savings rate,
  subscription forecast, custom report builder, scheduled exports.
- **Safe by default** — encrypted secrets, strict SSRF controls, no PAT in the client bundle or logs.
- **Self-hostable** — single `docker compose up` for the whole stack.

### 1.4 Non-goals (v1)

- Bank aggregation / Open Banking imports (Firefly has the Data Importer for this — we link to it).
- Being a Firefly III replacement or writing directly to Firefly's database.
- Multi-tenant SaaS billing, org/team hierarchies beyond Firefly's own `user_groups`.
- Native mobile apps (PWA only in v1).

### 1.5 Success criteria

| Metric                                             | Target             |
| -------------------------------------------------- | ------------------ |
| Time from sign-up to first populated dashboard     | < 3 minutes        |
| Dashboard TTI on a 1,000-transaction account (p75) | < 1.5 s            |
| Transaction list p95 server response (cached)      | < 200 ms           |
| API resource groups with UI coverage               | 28 / 28            |
| Lighthouse: Perf / A11y / Best practices           | ≥ 90 / ≥ 95 / ≥ 95 |
| Automated test coverage on `lib/` and `server/`    | ≥ 80 %             |

---

## 2. Tech stack (decided)

| Layer           | Choice                                                                                    | Rationale                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Framework       | **Next.js 15**, App Router, React 19, TypeScript `strict`                                 | One repo, one deploy; Server Components let us keep the PAT server-side with no separate API tier |
| Styling         | **Tailwind CSS v4** + **shadcn/ui** (Radix primitives)                                    | Accessible primitives, fully ownable components, fast theming                                     |
| Server state    | **TanStack Query v5**                                                                     | Cache, background refetch, optimistic updates, infinite lists                                     |
| Tables          | **TanStack Table v8** + virtualiser                                                       | 10k-row transaction grids                                                                         |
| Charts          | **Recharts** for standard charts, **D3 (`d3-sankey`, `d3-hierarchy`)** for Sankey/treemap | Recharts covers 90 %; D3 for the two shapes it can't do                                           |
| Forms           | **react-hook-form** + **Zod**                                                             | Shared schemas between client and route handlers                                                  |
| DB              | **PostgreSQL 16**                                                                         | Required by brief                                                                                 |
| ORM             | **Drizzle ORM** + `drizzle-kit` migrations                                                | SQL-first, typed, no codegen daemon                                                               |
| Auth            | **Direct DB sessions** (Argon2id + `sessions` table)                                      | Auth.js forces JWT with Credentials, defeating revocation — see ADR-0004                          |
| Hashing         | **Argon2id** (`@node-rs/argon2`)                                                          | OWASP recommendation                                                                              |
| Cache / queue   | **Redis 7** (optional; Postgres fallback)                                                 | Response cache, rate limits, BullMQ jobs                                                          |
| Background jobs | **BullMQ**                                                                                | Scheduled exports, connection health checks                                                       |
| Validation      | **Zod** schemas generated from the Firefly OpenAPI spec                                   | Single source of truth                                                                            |
| Testing         | **Vitest** (unit), **Playwright** (e2e), **MSW** (API mocks)                              | —                                                                                                 |
| Observability   | **Pino** logs, **OpenTelemetry** traces, **Sentry** errors                                | —                                                                                                 |
| Packaging       | **Docker Compose** (app + postgres + redis), multi-stage build                            | Self-host story                                                                                   |

### 2.1 Repository layout

```
firefly-studio/
├─ app/
│  ├─ (marketing)/                 # public landing, docs
│  ├─ (auth)/                      # sign-in, sign-up, verify, reset
│  ├─ (onboarding)/                # connection wizard
│  ├─ (app)/                       # authenticated shell
│  │  ├─ dashboard/
│  │  ├─ accounts/
│  │  ├─ transactions/
│  │  ├─ budgets/  categories/  bills/  piggy-banks/
│  │  ├─ recurring/  rules/  tags/
│  │  ├─ reports/
│  │  ├─ currencies/  admin/
│  │  └─ settings/
│  └─ api/
│     ├─ auth/[...nextauth]/
│     ├─ ff/[...path]/             # the Firefly proxy
│     └─ health/
├─ server/
│  ├─ db/            # drizzle schema, migrations, queries
│  ├─ auth/          # session, mfa, password policy
│  ├─ crypto/        # envelope encryption, key rotation
│  ├─ firefly/       # typed client, SSRF guard, cache, rate limit
│  └─ jobs/          # BullMQ workers
├─ lib/              # shared pure code: money, dates, formatters, zod schemas
├─ components/       # design system + feature components
├─ spec/             # vendored Firefly OpenAPI yaml + codegen output
├─ tests/            # vitest + playwright
└─ docker/
```

---

## 3. Data model — our Postgres

Firefly owns all financial data. Our database owns **identity, connections, preferences, and derived artefacts only**.

| Table                 | Purpose                            | Key columns                                                                                                                                                                                                                                                                                                                             |
| --------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`               | App identity                       | `id`, `email` (citext, unique), `password_hash`, `email_verified_at`, `display_name`, `locale`, `timezone`, `status`, `created_at`, `deleted_at`                                                                                                                                                                                        |
| `sessions`            | Revocable server sessions          | `id`, `user_id`, `token_hash`, `expires_at`, `ip`, `user_agent`, `last_seen_at`                                                                                                                                                                                                                                                         |
| `oauth_accounts`      | Optional social login              | `provider`, `provider_account_id`, `user_id`                                                                                                                                                                                                                                                                                            |
| `email_tokens`        | Verify + reset, single-use         | `user_id`, `purpose`, `token_hash`, `expires_at`, `consumed_at`                                                                                                                                                                                                                                                                         |
| `mfa_credentials`     | TOTP + WebAuthn                    | `user_id`, `type`, `secret_ciphertext`, `confirmed_at`                                                                                                                                                                                                                                                                                  |
| `mfa_recovery_codes`  | One-time codes                     | `user_id`, `code_hash`, `used_at`                                                                                                                                                                                                                                                                                                       |
| `firefly_connections` | **The heart of onboarding**        | `id`, `user_id`, `label`, `base_url`, `token_ciphertext`, `token_nonce`, `token_auth_tag`, `key_version`, `token_hint` (last 4), `firefly_version`, `api_version`, `primary_currency`, `remote_user_email`, `status` (`pending`/`ok`/`unauthorised`/`unreachable`/`version_unsupported`), `last_checked_at`, `last_error`, `is_default` |
| `user_preferences`    | UI state                           | `user_id`, `theme`, `number_format`, `date_format`, `week_start`, `default_account_ids[]`, `dashboard_layout` (jsonb), `hide_balances`                                                                                                                                                                                                  |
| `saved_views`         | Transaction filter presets         | `user_id`, `name`, `entity`, `query` (jsonb), `is_pinned`, `sort_order`                                                                                                                                                                                                                                                                 |
| `saved_reports`       | Report definitions                 | `user_id`, `name`, `type`, `config` (jsonb), `schedule_cron`, `deliver_to`                                                                                                                                                                                                                                                              |
| `report_runs`         | Generated exports                  | `saved_report_id`, `status`, `file_path`, `generated_at`, `expires_at`                                                                                                                                                                                                                                                                  |
| `notifications`       | In-app inbox                       | `user_id`, `kind`, `payload` (jsonb), `read_at`                                                                                                                                                                                                                                                                                         |
| `audit_log`           | Security trail                     | `user_id`, `action`, `entity`, `entity_id`, `ip`, `user_agent`, `metadata` (jsonb), `created_at`                                                                                                                                                                                                                                        |
| `api_cache`           | Proxy response cache (if no Redis) | `cache_key`, `user_id`, `payload` (jsonb), `etag`, `expires_at`                                                                                                                                                                                                                                                                         |
| `rate_limits`         | Sliding window counters            | `bucket`, `window_start`, `count`                                                                                                                                                                                                                                                                                                       |
| `jobs` / BullMQ       | Background work                    | —                                                                                                                                                                                                                                                                                                                                       |
| `feature_flags`       | Progressive rollout                | `key`, `enabled`, `rules` (jsonb)                                                                                                                                                                                                                                                                                                       |

> **Planned (E27, [`NOTIFICATIONS.md`](NOTIFICATIONS.md) §6):** `notifications` gains `connection_id`, `category`,
> `severity`, `dedupe_key`, `archived_at`, `resolved_at`; new tables `notification_preferences`, `push_devices`,
> `notification_deliveries`, `connection_watermarks` and `job_runs`.

**Invariants**

- No table stores account balances, transaction amounts, or any Firefly financial record. Cached payloads in
  `api_cache` are short-TTL, per-user, and encrypted at rest at the volume level.
- `firefly_connections.token_ciphertext` is never selected into a Server Component render path — only the proxy
  reads it, and only through `server/crypto`.
- Deleting a user cascades to every table and purges their cache namespace.

---

## 4. Security model

### 4.1 Secret handling

- **Envelope encryption.** A 32-byte master key (`APP_ENCRYPTION_KEY`, base64) derives a per-connection DEK via
  HKDF-SHA256 keyed on `connection.id`. PAT is sealed with **AES-256-GCM**; `nonce` and `auth_tag` stored alongside.
- `key_version` column supports rotation: a background job re-wraps all rows when a new master key is introduced.
- The PAT is **write-only from the UI's perspective** — the API returns `token_hint` (`••••4f2a`) and never the value.
- Custom `redact()` Pino serialiser drops `authorization`, `token`, `password`, `cookie` from every log line.

### 4.2 SSRF protection (critical — users supply the base URL)

Self-hosted Firefly instances often live on a LAN, so we cannot simply block private ranges. Instead:

- `FIREFLY_ALLOW_PRIVATE_NETWORKS` env flag (default `false` for hosted, `true` for self-host image).
- Scheme must be `https` unless `FIREFLY_ALLOW_INSECURE_HTTP=true`.
- Resolve DNS once, validate the resolved IP against the policy, then **connect to that pinned IP** with the original
  `Host` header — closes the DNS-rebinding window.
- Redirects are **not** followed. Blocked: `file:`, `gopher:`, credentials in URL, non-standard ports unless
  allowlisted, `169.254.169.254` and cloud metadata ranges (always, regardless of flag).
- Per-connection request timeout (10 s), response size cap (25 MB), max concurrent requests per user.

### 4.3 Proxy policy

- Route: `POST|GET|PUT|DELETE /api/ff/[...path]` → `${base_url}/api/v1/${path}`.
- Injects `Authorization: Bearer <pat>`, `Accept: application/vnd.api+json`, `Content-Type: application/json`.
- Captures Firefly's `X-Trace-Id` into our trace span for cross-system debugging.
- **Path allowlist** derived from the OpenAPI spec. Denied unless explicitly enabled in settings:
  `/v1/data/destroy`, `/v1/data/purge`, `/v1/cron/{cliToken}`, `/v1/users*` (admin-only toggle).
- Destructive operations (`DELETE`, `/data/*`) require a re-auth step-up and write an `audit_log` row.

### 4.4 Application security

- Argon2id (m=19456, t=2, p=1), password min 12 chars, zxcvbn strength meter, HIBP k-anonymity breach check.
- Login rate limit: 5 / 15 min per email + IP, exponential backoff, generic error messages (no user enumeration).
- Session cookie: `HttpOnly`, `Secure`, `SameSite=Lax`, rotating on privilege change; absolute + idle expiry.
- CSRF: double-submit token on all non-GET route handlers.
- Strict CSP with nonces, `frame-ancestors 'none'`, HSTS, `Referrer-Policy: same-origin`, COOP/CORP.
- Optional TOTP + WebAuthn MFA; recovery codes shown once.

---

## 5. UX & design direction

### 5.1 Principles

1. **Numbers first.** Typography is tabular-lining; amounts right-aligned, colour-coded but never colour-only
   (a `+`/`−` glyph and an accessible label always accompany the hue).
2. **Every screen answers one question.** Dashboard = "how am I doing?"; Transactions = "what happened?";
   Reports = "why?".
3. **Keyboard-first.** `⌘K` command palette, `N` new transaction, `/` search, `G then A/T/B` navigation.
4. **Progressive disclosure.** Splits, foreign amounts, and metadata are collapsed until needed.
5. **Never a blank screen.** Skeletons, empty states with a primary action, and optimistic writes.

### 5.2 Design system

- **Colour:** neutral slate base; semantic tokens `income`, `expense`, `transfer`, `warning`, `over-budget`.
  Full light + dark palettes defined as CSS custom properties on `:root`, re-declared under
  `@media (prefers-color-scheme: dark)` and `[data-theme="dark"]` so a manual toggle wins in both directions.
- **Type:** Inter (UI) + a tabular-numeral face for money. Scale 12/14/16/20/24/32/40.
- **Spacing:** 4px base, 8-point rhythm. Density toggle (comfortable / compact) for the transaction grid.
- **Charts:** one categorical palette validated for deuteranopia/protanopia; sequential ramp for heatmaps;
  diverging ramp for over/under-budget.
- **Motion:** 150 ms ease-out for state, 250 ms for layout; all respect `prefers-reduced-motion`.

### 5.3 Information architecture

```
Dashboard
Accounts ──► Account detail (balance chart, transactions, piggy banks, attachments)
Transactions ──► Detail / Split editor / Bulk edit
Budgets ──► Budget detail (limits, spend, transactions)
Categories · Bills (Subscriptions) · Piggy banks · Recurring
Reports ──► Net worth · Income vs Expense · Categories · Budget performance · Cash flow · Tags · Custom
Rules ──► Rule groups, rule builder, test/trigger
Tags · Currencies & rates
Settings ──► Profile · Security (MFA, sessions) · Firefly connections · Preferences · Data · About
Admin (if Firefly user is owner) ──► Users, user groups, configuration, cron
```

---

## 6. Delivery plan — milestones

| #      | Milestone                     | Scope                                                                   | Exit criteria                                                       | Est.  |
| ------ | ----------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------- | ----- |
| **M0** | Foundation ✅                 | Repo, CI, Docker, design tokens, DB migrations, OpenAPI codegen         | `docker compose up` serves a themed shell; migrations run; CI green | 2 wks |
| **M1** | Auth & onboarding ✅          | Sign-up/in, verify, reset, sessions, connection wizard, encrypted PAT   | A new user can sign up and attach a Firefly instance end-to-end     | 2 wks |
| **M2** | Read core ✅                  | Proxy + cache, dashboard v1, accounts, transaction list, search         | Dashboard and transaction list render live Firefly data             | 3 wks |
| **M3** | Write core ✅                 | Transaction create/edit/delete, splits, attachments, bulk ops           | Full transaction lifecycle without touching Firefly's own UI        | 2 wks |
| **M4** | Money management ✅           | Budgets, limits, categories, bills, piggy banks, object groups          | All four resource families CRUD-complete                            | 3 wks |
| **M5** | Reporting ✅                  | Insight + chart endpoints, 8 standard reports, builder, exports         | Reports match Firefly's own figures to the cent — verified, §15     | 3 wks |
| **M6** | Automation & the long tail ✅ | Rules, recurring, tags, currencies, exchange rates, links, admin        | 27/28 API groups covered (webhooks dropped, E17)                    | 3 wks |
| **M7** | Polish 🟡                     | A11y audit, i18n, PWA, perf budget, empty/error states, onboarding tour | Lighthouse targets met; axe clean                                   | 2 wks |
| **M8** | Hardening & launch 🟡         | Pen-test fixes, load test, docs, release image, backup/restore          | v1.0 tagged and documented                                          | 2 wks |

### 6.1 Effort reconciliation

The backlog in §8 totals **338 ideal engineering days** across 219 items
(was 345 across 224; E17 Webhooks was dropped — 5 items, 7 days):

| Slice                              | Ideal days | 1 engineer @ 70 % focus | 2 engineers | 3 engineers |
| ---------------------------------- | ---------- | ----------------------- | ----------- | ----------- |
| **P0 only** (thin but complete v1) | 168 d      | ~48 wks                 | ~24 wks     | ~17 wks     |
| **P0 + P1** (the real v1.0)        | 296 d      | ~85 wks                 | ~42 wks     | ~30 wks     |
| Everything incl. P2                | 338 d      | ~97 wks                 | ~48 wks     | ~33 wks     |

The milestone week-counts above are **calendar durations for a three-engineer team** (one on platform/auth, one on
transactions/accounts, one on reporting/design system), which is the shape this plan assumes. If you are building
this solo, ship **P0 only** and treat P1 as v1.1 — that is roughly 11 months at 70 % focus, or about 5 months if you
cut E10, E11, E17, E19 and E20 entirely and link out to Firefly's own UI for those.

**Recommended solo path:** M0 → M1 → M2 → M3 → M5 (reports are the reason to use this over stock Firefly) → M4 → M7,
deferring M6 wholesale.

---

## 7. Firefly III API coverage inventory

Authoritative list from the v6.5.5 OpenAPI spec. Every row must have a UI home before v1.0 ships.

| Group                     | Paths                                                                                                                                                                                         | Key operations                 | Owning epic      | Milestone |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------------- | --------- |
| `about`                   | `/about`, `/about/user`                                                                                                                                                                       | version + user probe           | E2 Onboarding    | M1        |
| `accounts`                | `/accounts`, `/accounts/{id}`, `/{id}/transactions`, `/{id}/attachments`, `/{id}/piggy-banks`                                                                                                 | CRUD + relations               | E4               | M2/M4     |
| `transactions`            | `/transactions`, `/{id}`, `/{id}/attachments`, `/{id}/piggy-bank-events`, `/transaction-journals/{id}`, `/transaction-journals/{id}/links`                                                    | CRUD, splits, journals         | E5               | M2/M3     |
| `budgets`                 | `/budgets`, `/{id}`, `/{id}/limits`, `/{id}/limits/{limitId}`, `/budget-limits`, `/{id}/transactions`, `/{id}/attachments`, `/budgets/transactions-without-budget`                            | CRUD + limits                  | E6               | M4        |
| `available_budgets`       | `/available-budgets`, `/{id}`                                                                                                                                                                 | read-only envelope totals      | E6               | M4        |
| `categories`              | `/categories`, `/{id}`, `/{id}/transactions`, `/{id}/attachments`                                                                                                                             | CRUD                           | E7               | M4        |
| `bills`                   | `/bills`, `/{id}`, `/{id}/transactions`, `/{id}/rules`, `/{id}/attachments`                                                                                                                   | CRUD + forecast                | E8               | M4        |
| `piggy_banks`             | `/piggy-banks`, `/{id}`, `/{id}/events`, `/{id}/attachments`                                                                                                                                  | CRUD + savings events          | E9               | M4        |
| `object_groups`           | `/object-groups`, `/{id}`, `/{id}/piggy-banks`, `/{id}/bills`                                                                                                                                 | grouping                       | E9               | M4        |
| `recurrences`             | `/recurrences`, `/{id}`, `/{id}/transactions`, `/{id}/trigger`                                                                                                                                | CRUD + manual fire             | E10              | M6        |
| `rules`                   | `/rules`, `/{id}`, `/{id}/test`, `/{id}/trigger`                                                                                                                                              | CRUD + dry-run                 | E11              | M6        |
| `rule_groups`             | `/rule-groups`, `/{id}`, `/{id}/rules`, `/{id}/test`, `/{id}/trigger`                                                                                                                         | CRUD + batch run               | E11              | M6        |
| `tags`                    | `/tags`, `/{tag}`, `/{tag}/transactions`, `/{tag}/attachments`                                                                                                                                | CRUD + cloud                   | E12              | M6        |
| `currencies`              | `/currencies`, `/{code}`, `/enable`, `/disable`, `/primary`, `/currencies/primary`, 7 × `/{code}/{relation}`                                                                                  | CRUD + activation              | E13              | M6        |
| `currency_exchange_rates` | `/exchange-rates` (+ `/{id}`, `/{from}/{to}`, `/{from}/{to}/{date}`, `/by-date/{date}`, `/by-currencies/{from}/{to}`)                                                                         | multi-currency rates           | E13              | M6        |
| `insight`                 | 24 endpoints: `expense                                                                                                                                                                        | income                         | transfer`×`asset | expense   | revenue | category | budget | bill | tag | total`+`no-*` variants | the reporting engine | E14 | M5  |
| `charts`                  | `/chart/account/overview`, `/chart/balance/balance`, `/chart/budget/overview`, `/chart/category/overview`                                                                                     | pre-computed series            | E14              | M5        |
| `summary`                 | `/summary/basic`                                                                                                                                                                              | dashboard KPI tiles            | E3               | M2        |
| `search`                  | `/search/accounts`, `/search/transactions`                                                                                                                                                    | global search                  | E15              | M2        |
| `autocomplete`            | 17 endpoints (accounts, bills, budgets, categories, currencies, object-groups, piggy-banks ±balance, recurring, rule-groups, rules, subscriptions, tags, transaction-types, transactions ±id) | every typeahead in the app     | E5/E21           | M3        |
| `attachments`             | `/attachments`, `/{id}`, `/{id}/download`, `/{id}/upload`                                                                                                                                     | receipts                       | E16              | M3        |
| `links`                   | `/link-types`, `/{id}`, `/{id}/transactions`, `/transaction-links`, `/transaction-links/{id}`                                                                                                 | refunds, reimbursements        | E5               | M6        |
| `data`                    | `/data/export/{9 resources}`, `/data/bulk/transactions`, `/data/destroy`, `/data/purge`                                                                                                       | export + bulk + danger zone    | E19              | M6        |
| `webhooks`                | `/webhooks`, `/{id}`, `/{id}/messages`, `/messages/{messageId}`, `/attempts`, `/{id}/submit`, `/{id}/trigger-transaction/{txId}`                                                              | **out of scope** — see E17     | —                | —         |
| `preferences`             | `/preferences`, `/preferences/{name}`                                                                                                                                                         | Firefly-side prefs             | E18              | M6        |
| `configuration`           | `/configuration`, `/configuration/{name}`                                                                                                                                                     | instance config (admin)        | E20              | M6        |
| `users`                   | `/users`, `/users/{id}`                                                                                                                                                                       | admin only, gated              | E20              | M6        |
| `user_groups`             | `/user-groups`, `/{id}`                                                                                                                                                                       | financial administrations      | E20              | M6        |
| _(misc)_                  | `/batch/finish`, `/cron/{cliToken}`                                                                                                                                                           | batch completion, cron trigger | E18              | M6        |

**API behaviours we must handle globally**

- Auth: `Authorization: Bearer <PAT>` (spec's `local_bearer_auth`). OAuth2 authorization-code flow also exists —
  out of scope for v1, noted as E2-12.
- Content type: `application/vnd.api+json` on `Accept`.
- Pagination: `?page=` with `meta.pagination.{total,count,per_page,current_page,total_pages}` — a shared
  `usePaginatedQuery` hook wraps this once.
- `X-Trace-Id` request header is accepted on most endpoints; we generate one per request and log it.
- Dates are `YYYY-MM-DD`; datetimes are ISO-8601 with offset. **Never** parse in local time — see E21-09.
- Amounts are **strings** to preserve precision. All arithmetic uses `decimal.js`; `Number` is banned in money paths
  by an ESLint rule.

---

## 8. Backlog

Legend — **P0** blocks the milestone · **P1** should ship in the milestone · **P2** nice to have / fast-follow.
Estimates are ideal engineering days.

### 8.0 Status at `v0.12.0` (2026-09-30)

**187 of 228 items done; 41 open.** M0–M6 are complete. Every product P1 is done
(0.12.0, §22). What remains is mostly testing and hardening for launch, some
polish, and P2 nice-to-haves.

**Launch blockers (M8) — the critical path to v1.0:**

- **E24-01…05 test infrastructure**: an MSW mock server from the spec,
  Playwright end-to-end tests (sign-up → onboard → dashboard, the transaction
  lifecycle, budgets), unit tests for `server/firefly` and `server/crypto`, a
  contract test against a real Firefly container, and visual regression.
  **Recommended next**: it is the highest-value gap left, and it would let the
  accessibility check (`check:a11y`) run in CI instead of by hand.
- **E23-05** key rotation for `APP_ENCRYPTION_KEY` (P0).
- **E23-07** OWASP ASVS L2 pass.
- **E25-02** rollback runbook (the migration advisory lock is done).
- **E25-04** backup/restore docs, including the encryption-key caveat.
- **E25-05** user documentation with screenshots.

**Polish (M7):** E21-07/08 translations and locale-aware number formatting,
E22-09 k6 load test, E21-12 reduced motion and high contrast. E22-06 (optimistic
updates) and E21-11 (the responsive table-to-card conversion) are checked but
only partly done; their notes say what is missing.

**Blocked outside the project:** E19-01/02 export centre (every `/data/export/*`
endpoint returns HTTP 500 on 6.5.5), E22-02 ETag pass-through (Firefly sends no
ETag), E2-11/E2-12 OAuth (need registered clients), and E14-13 scheduled reports
(need a job runner — E27-11 in `NOTIFICATIONS.md` plans one).

**P2 nice-to-haves (≈20):** E1-12, E1-15, E2-07, E3-15, E4-09, E5-18, E6-09,
E7-06, E9-06, E10-06, E11-07/08, E12-05, E13-06, E14-14, E18-04/05, E19-04/05,
E22-08, E25-07.

**Planned next epic — E27 Notifications & push** ([`NOTIFICATIONS.md`](NOTIFICATIONS.md), ≈44 d, not
counted in the totals above): an event engine with an in-process scheduler, 36 notification kinds,
a `/notifications` centre and Firebase push. It also fixes two shipped inbox defects (per-kind
dedupe drops a second alert; a read alert is re-created on the next page view) and provides the
job runner E14-13 is blocked on.

**Open decisions (§11):** Q1 hosted as well as self-host, Q3 OAuth2 or PAT only,
Q4 email provider.

**Loose ends, not yet backlog items:**

- `check:responsive` measures page overflow with every overlay closed, so it
  cannot catch a menu or popover that opens off-screen (the 0.11.x bugs, §21.3).
  It needs a step that opens each overlay and checks its bounding box against
  the viewport.
- `scripts/demo-seed.ts` sets `liability_direction: 'credit'` ("I am owed this
  debt") on the demo mortgage, which is backwards for a mortgage. It should be
  `debit`.
- The dev instance's bill 33 has `notes: "x"` left over from probing. Firefly's
  API cannot clear a bill's notes (§22.1), so it has to be fixed in Firefly's
  own UI or by reseeding.

### E1 · Foundation & tooling — M0

**Status: complete** (2026-09-16). Three items were carried out of the milestone rather than cut — they are listed below with new IDs so nothing is lost.

- [x] **E1-01** `P0` `2d` Scaffold Next.js 15 + TS strict + ESLint/Prettier + path aliases
- [x] **E1-02** `P0` `1d` Tailwind v4 setup, design tokens (colour/space/type) as CSS custom properties
- [x] **E1-03** `P0` `1d` shadcn/ui install, theme provider, light/dark/system toggle with no FOUC
- [x] **E1-04** `P0` `2d` Docker Compose: app, postgres:16, redis:7, healthchecks, seed script
- [x] **E1-05** `P0` `1d` Drizzle setup, first migration, `db:generate`/`db:migrate`/`db:studio` scripts
- [x] **E1-06** `P0` `2d` Vendor Firefly OpenAPI yaml into `spec/`; codegen TS types + `spec:update` script with diff report — **Zod schema generation deferred to M2** (see E1-14); the generated `operations.ts` registry covers what the proxy needs now
- [x] **E1-07** `P0` `1d` Env validation with Zod at boot — fail fast on missing `APP_ENCRYPTION_KEY`, `DATABASE_URL`
- [x] **E1-08** `P0` `1d` GitHub Actions: typecheck, lint, unit, build, Docker image on tag
- [x] **E1-09** `P1` `1d` Pino structured logging + redaction serialiser + request-id module
- [x] **E1-10** `P1` `1d` Sentry wiring (opt-in, PII off, headers/cookies/body stripped) + source-map config — **OTLP tracing exporter deferred** (see E1-15)
- [x] **E1-11** `P1` `1d` Error boundary, `not-found`, `error.tsx`, `global-error.tsx`, global toast system
- [ ] **E1-12** `P2` `1d` Storybook for the design system — _deferred; revisit when the primitive set stabilises in M2_
- [x] **E1-13** `P1` `0.5d` `CONTRIBUTING.md`, ADR folder (3 records), PR template

**Carried out of M0:**

- [x] **E1-14** `P1` `2d` Generate Zod request/response schemas from the vendored spec, for runtime validation at the proxy boundary — **done in 0.12.0, requests only.** `pnpm spec:codegen` now also writes `spec/generated/request-schemas.ts` (43 JSON bodies, 80 schemas, via `scripts/spec-zod.ts`) and the proxy refuses a POST/PUT whose body does not match, with a 422 naming each field. Lenient where Firefly is: numeric strings for numbers, `"1"`/`"true"` for booleans, numbers for `*_id`, unknown keys pass, and a PUT only checks what it sends — `BillUpdate` marks `name` required but a PUT without it answers 200 on 6.5.5. **Cut: response validation**, deliberately — LEARNING.md §7 lists the places Firefly's responses contradict the spec, and each would become an outage.
- [ ] **E1-15** `P2` `1d` OpenTelemetry Node SDK + OTLP exporter registered in `instrumentation.ts`
- [x] **E1-16** `P1` `0.5d` HTTP access log on stdout, nginx-style, so `docker logs` answers "who hit what, and did it work" — ip, method, url, status, bytes, duration, user agent, both as a readable line and as structured pino fields. Hooks `node:http` rather than middleware, which cannot do it: middleware runs on the edge (no socket, so no real client address), is excluded from `/api/*` by this app's matcher, and `NextResponse.next()` never resolves to what was sent, so there is no status, size or duration. Resolved via `process.getBuiltinModule`, not `require`/`import`, because those are module specifiers webpack resolves at BUILD time — including for the edge bundle `instrumentation.ts` is compiled into, where `node:http` fails with UnhandledSchemeError and takes the production build down. **Query values are redacted before anything is written**: `/verify-email/confirm?token=…` and `/reset-password?token=…` carry single-use account-takeover credentials, and stdout is the most-forwarded artefact a deployment produces. The referer gets the same treatment — a browser sitting on a reset URL sends it whole on every subresource request. `ACCESS_LOG_TRUST_PROXY` is off by default: with nothing in front, `x-forwarded-for` is client-controlled and believing it lets any visitor write any address into the log.
- [x] **E1-16** `P1` `0.5d` Approve `@sentry/cli` builds in the release job only, and wire `SENTRY_AUTH_TOKEN` so source maps actually upload — **already shipped**, reconciled 2026-09-17: the release workflow owns the upload and sets `SENTRY_AUTH_TOKEN` (commit 7d5da9b)

**What M0 delivered**

| Exit criterion                            | Evidence                                                                                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose up` serves a themed shell | Verified end to end: app + postgres + redis all healthy, migrations applied on boot, non-root uid 1001, `/dashboard` returns 200 |
| Migrations run                            | Applied on container boot under a Postgres advisory lock; 16 tables; `citext` + `pgcrypto` enabled                               |
| CI green                                  | format, lint, typecheck, 43 unit tests (78.6% coverage on `lib/`), migrate-on-clean-db, build, image, spec-drift                 |
| Generated API surface                     | 164 paths / 230 operations / 28 tags from Firefly III v6.5.5, 8 operations auto-guarded                                          |
| Bundle baseline                           | 103 kB shared first-load JS; 340 MB production image                                                                             |

### E2 · Authentication & onboarding — M1

**Status: complete** (2026-09-17). P0 scope delivered and verified against a live Firefly III v6.5.5
instance. P1/P2 items are carried forward with their original IDs — none were silently dropped.

**Our own auth**

- [x] **E2-01** `P0` `2d` `users`/`sessions` schema + database-backed sessions — **implemented directly, not via Auth.js v5**; Auth.js forces JWT sessions with the Credentials provider, which defeats server-side revocation. See [ADR-0004](adr/0004-hand-rolled-sessions-instead-of-authjs.md).
- [x] **E2-02** `P0` `2d` Sign-up: email + password, Argon2id (m=19456, t=2, p=1), 12-char floor, inline strength meter — **zxcvbn and the HIBP breach check were cut** (see E2-27); non-enumerating duplicate-email response
- [x] **E2-03** `P0` `1d` Email verification (single-use SHA-256-hashed token, 24 h expiry, atomic consume) + resend with rate limit
- [x] **E2-04** `P0` `1d` Sign-in with rate limiting (5/15 min per email, 20/15 min per IP) and non-enumerating errors; constant-time dummy hash so response time does not reveal account existence
- [x] **E2-05** `P0` `1d` Password reset request + confirm; revokes every session for the user
- [x] **E2-06** `P1` `2d` TOTP MFA: enrol, QR, verify, recovery codes (shown once) — _schema in place (`mfa_credentials`, `mfa_recovery_codes`), UI deferred_ — TOTP hand-written against the RFC 6238 vectors (`lib/totp.ts`, 20 tests); enrol/QR/confirm on Settings → Security, challenge at `/sign-in/verify`, single-use recovery codes
- [ ] **E2-07** `P2` `2d` WebAuthn/passkey as a second factor and as a login method
- [x] **E2-08** `P1` `1d` Active-sessions list with device/IP/last-seen and remote revoke — _`revokeAllSessions` exists; the UI does not_ — `app/(settings)/settings/security/` — device list, per-session and revoke-all-others, backed by `server/auth/security.ts`
- [x] **E2-09** `P1` `1d` `audit_log` viewer in Settings → Security — _the writer ships and records 9 event types; the viewer does not_ — same page — the audit trail with failed sign-ins called out and a type filter
- [x] **E2-10** `P1` `1d` Account deletion: confirm, cascade, purge cache namespace, tombstone — soft delete behind password re-auth plus a typed DELETE; purges the connection cache namespace first, keeps the tombstone so audit rows stay meaningful
- [ ] **E2-11** `P2` `1d` Optional OAuth sign-in (Google/GitHub) with account linking — **Blocked on external setup:** needs Google/GitHub OAuth client credentials and a registered redirect URI. Nothing to verify against without them.
- [ ] **E2-12** `P2` `3d` Firefly **OAuth2** connection option (authorization-code + refresh) as an alternative to PAT — **Blocked on external setup:** needs an OAuth2 client registered on a Firefly III instance. PAT onboarding covers the same ground today.

**Onboarding journey**

- [x] **E2-13** `P0` `1d` Route guard forces onboarding until a connection is `ok` — edge middleware checks cookie presence, each authenticated layout re-validates against Postgres
- [x] **E2-14** `P0` `2d` **Step 1 — Base URL.** Normalisation (adds scheme, strips trailing `/` and `/api/v1`), SSRF guard, then a reachability probe. **Redefined: `/api/v1/about` requires authentication**, so an unauthenticated 401 with a JSON body is the positive signal that a Firefly III API is present. Named errors for DNS failure, redirect, HTML body, 404 and timeout.
- [x] **E2-15** `P0` `2d` **Step 2 — Personal Access Token.** Inline written instructions plus a deep link to the instance's profile page; validated with `GET /api/v1/about/user`, which also confirms the remote account's email and role
- [x] **E2-16** `P0` `2d` Envelope-encrypt and persist the PAT — AES-256-GCM under an HKDF-SHA256 key derived per connection id, so ciphertext moved between rows will not decrypt; stores `token_hint`, `key_version`, status
- [x] **E2-17** `P0` `1d` **Step 3 — Version gate.** Runs in step 2, not step 1, because reading the version needs a token. Blocks below `MIN_FIREFLY_VERSION`, warns below `RECOMMENDED_FIREFLY_VERSION`
- [x] **E2-18** `P0` `2d` **Step 4 — Personalise.** Number/date format, week start, and featured accounts from `/accounts?type=asset`; handles an instance with zero accounts
- [x] **E2-19** `P1` `1d` **Step 5 — Dashboard preset.** "Everyday spender" / "Saver" / "Investor" / "Blank" layouts — **done in 0.12.0**, as a section of the wizard's last step rather than a step of its own (the wizard has three). Offered on a first run only, so re-running the wizard after removing a connection does not overwrite an arranged dashboard. The same presets are in the dashboard's Customize mode. `lib/dashboard-layout.ts`.
- [x] **E2-20** `P1` `1d` **Step 6 — Done.** First-run product tour (dismissible, resumable from Help) — **done in 0.12.0.** Eight steps anchored to `data-tour` attributes, falling back to a centred card when a target is not on screen (the sidebar on a phone falls back to the menu button). Progress lives in `user_preferences.tour_state` (migration 0005), so it resumes on another device. Offered only to accounts that finish onboarding after it shipped; everyone can start it from the new Help menu in the header. `lib/tour.ts`, `components/product-tour.tsx`.
- [x] **E2-21** `P0` `1d` Wizard is resumable — progress derived from database state (`onboarding_state` jsonb plus connection status), so a reload or a different device resumes at the right step
- [x] **E2-22** `P0` `2d` **Connections manager** in Settings: list, rename, rotate token, set default, test now, delete
- [x] **E2-23** `P1` `2d` Multiple connections + an instance switcher in the app shell — _the data model and service layer already support N connections; only the switcher UI is missing_ — `components/connection-switcher.tsx` in the app shell; `/onboarding?add=1` attaches a second instance
- [x] **E2-24** `P1` `1d` Background health check job (hourly): update `status`, notify on transition to failing — _manual "Test now" ships; the scheduled job does not_ — opportunistic checks from the app shell (fire-and-forget) plus `GET /api/cron/health` behind `CRON_SECRET`. **Cut: BullMQ.** A queue and a worker for one periodic probe is too many moving parts for a single-container self-host; the endpoint is there for real cron.
- [x] **E2-25** `P1` `1d` Global "connection broken" banner with a one-click re-authenticate flow — _the app shell shows a status dot; the banner does not exist_ — `components/connection-banner.tsx` — distinguishes unauthorised from unreachable and links to the matching fix — **plus a retry that works.** The shell re-probes anything older than an hour in the background, so a recovered connection did clear itself, eventually; an hour of a banner saying the ledger is unavailable whose only action is a link to a settings page repeating the same stale word is not a recovery story. "Try again" runs the same probe on demand, with a pending state because the unreachable path runs to a timeout. Not gated on the demo's `manageConnections` refusal: re-checking touches no credential, and a demo user staring at a stuck warning with no way to clear it is the situation it exists to fix.
- [x] **E2-26** `P2` `1d` Demo mode — read-only connection to `demo.firefly-iii.org` for evaluation — **done differently, and better.** Rather than depending on someone else's instance being reachable and handing out a token (which is what blocked this), the deployment runs its own: `pnpm demo:seed` builds three years of invented history on a throwaway Firefly III — current, savings, credit-card and mortgage accounts with an offsetting property, budgets with monthly limits, subscriptions, piggy banks and tagged holidays — and `pnpm demo:account` creates the shared app account that reads it. Hosted at fs.rezaur.xyz. **Not read-only, deliberately:** a demo of an accounting app that cannot record a transaction demonstrates nothing, so ledger writes are allowed and the ledger is rebuilt on a schedule. What IS refused is listed in `lib/demo.ts` and enforced by `server/auth/demo.ts` — connections, the danger zone, credential changes, account deletion and step-up elevation — because the password is published, and those are the things a published password would otherwise put at risk. `DEMO_CURRENCY` sets the instance's primary currency and scales the amounts, since 3,850 is a monthly salary in euros and a takeaway in taka.

**Cut from M1, deliberately:**

- [x] **E2-27** `P1` `1d` Password strength via zxcvbn + HIBP k-anonymity breach check — dropped from E2-02 to avoid an ~800 kB client dependency and an outbound call per sign-up. The 12-character floor and a small common-password list ship instead. — HIBP k-anonymity in `server/auth/breach.ts`, opt-in via `PASSWORD_BREACH_CHECK`, fails open. **Cut: zxcvbn** — ~800 kB of client bundle for a better-calibrated nudge; the shared scorer in `lib/password-strength.ts` covers the floor and now backs both the meter and the server check.
- [x] **E2-28** `P0` `1d` Real email transport. M1 ships a **console transport**: verification and reset links are printed to the server log, which is enough to complete both flows in development and self-host evaluation. Blocked on Q4 (Resend / SES / BYO SMTP). — SMTP (covers SES) and Resend over plain fetch, in `server/mail/index.ts`; console stays the default so evaluation needs no mail provider, and a selected-but-unconfigured transport fails at boot

**What M1 delivered**

| Exit criterion                                                  | Evidence                                                                                                                                                                          |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A new user can sign up and attach a Firefly instance end-to-end | Verified against live Firefly III v6.5.5: URL normalised from `…/api/v1/`, step-1 probe, token accepted as `a@a.com` (role `owner`), version gate passed, currency `EUR` detected |
| PAT never reaches the browser                                   | `0` occurrences of the token in the rendered onboarding, dashboard and connections HTML; `connectionPublicColumns` omits every sealed field                                       |
| Encryption is real                                              | Ciphertext contains no plaintext; decrypt round-trips; decrypting with another connection's id is **rejected**                                                                    |
| Guards hold                                                     | Signed out → `/sign-in?next=…`; signed in without onboarding → `/onboarding`; completed → `/dashboard`, and `/onboarding` bounces back                                            |
| Bad input is refused                                            | Wrong token rejected; `http://` refused unless `FIREFLY_ALLOW_INSECURE_HTTP`; redirects not followed; wrong password rejected                                                     |
| Runs in the container                                           | `docker compose --profile app up`: all 5 services healthy, authenticated pages 200                                                                                                |

### E3 · App shell & dashboard — M2

**Status: complete** (2026-09-17). Verified against a live Firefly III v6.5.5 holding 166 seeded transactions.

- [x] **E3-01** `P0` `2d` App shell: sidebar, top bar, responsive drawer, skip-to-content, active-route state on detail pages
- [x] **E3-02** `P0` `2d` Global date-range picker (7 presets) persisted in the URL and read by every page — **and now any period, not just the last two.** The preset list stopped at "last year", so a three-year-old ledger had most of itself unreachable from the interface. `resolveRangeFromParams` had always handled `?start=&end=`, so the data was never the problem — there was simply no control that produced those parameters, and looking at 2023 meant hand-writing a query string. Presets, then the calendar years the presets do not cover, then an explicit range. Ranges are named the way a person says them (a whole year is "2024", a whole month "March 2024"), computed by string slicing and never by constructing a Date — `new Date('2024-03-01')` is UTC midnight, the previous day west of Greenwich, so a Date-based label would call that range February for half the world. An inverted pair is ordered rather than passed through, because Firefly answers a backwards range with an empty result set instead of an error, which reads as "you had no transactions then".
- [x] **E3-03** `P0` `1d` `⌘K` command palette: live transaction search, navigation, theme; `/` also opens it
- [x] **E3-04** `P0` `2d` KPI tiles from `/summary/basic` — net worth, earned, spent, balance, each with a period-over-period delta
- [x] **E3-05** `P0` `2d` Balance trend chart from `/chart/balance/balance`
- [x] **E3-06** `P0` `2d` Account balance list from `/accounts?type=asset`
- [x] **E3-07** `P0` `1d` Recent transactions widget — _inline category edit deferred to M3 with the rest of the write path_
- [x] **E3-08** `P1` `2d` Budget progress widget with burn-down pacing — **already shipped**, reconciled 2026-09-17: `BudgetProgressWidget` in `app/(app)/dashboard/page.tsx`
- [x] **E3-09** `P1` `1d` Upcoming bills widget from `/bills`, with paid/unpaid state
- [x] **E3-10** `P1` `1d` Piggy-bank progress widget
- [x] **E3-11** `P1` `1d` Top spending categories from `/insight/expense/category`
- [x] **E3-12** `P1` `3d` Draggable dashboard grid persisted to `user_preferences.dashboard_layout` — **done in 0.12.0.** Customize mode: drag to reorder on a pointer device, arrow buttons everywhere (HTML5 drag-and-drop does not fire on touch, and the buttons are the keyboard path too), hide/show, presets, reset, and Cancel as a real undo because nothing saves until Done. A stored layout is untrusted JSON: unknown ids are dropped and a widget added in a later release is appended visible. `components/dashboard/dashboard-grid.tsx`.
- [x] **E3-13** `P1` `1d` Every widget reads through `fireflyGetSafe`, so one failing endpoint degrades that widget alone
- [x] **E3-14** `P1` `0.5d` "Hide balances" privacy toggle, persisted to `localStorage`
- [ ] **E3-15** `P2` `1d` Cash-flow forecast widget
- [x] **E3-16** `P1` `1d` Record a transaction from the dashboard — it was read-only, so the most common reason to open a finance app had the longest path in it. A header button on desktop, a floating button bottom-right on mobile (the header is at the top of a long scrolling page and a thumb is at the bottom), both opening one Sheet: a bottom sheet on phones, a side panel from `sm`. A Sheet rather than an inline form because an inline form pushes the KPI tiles down the moment it opens, moving the figures someone came to read. The asset accounts come from the page's own data, so the common case opens with the right account already chosen and needs no lookup. **KNOWN DEFECT: the submit button can stay on "Adding…".** The transaction is written correctly (200 in ~230ms) but the action's returned state never reaches the client. It reproduces only inside the Sheet — the same action from the inline quick-add resolves in ~570ms, and this form resolves in ~550ms with the Sheet swapped for a plain div. Six hypotheses were deployed and measured against the container and are listed at the top of `components/dashboard/quick-entry.tsx` so the next attempt starts where this one stopped. Not worked around by clearing the form optimistically, which would report success without knowing.

### E4 · Accounts — M2

**Status: complete** (2026-09-17).

- [x] **E4-01** `P0` `2d` Account list grouped by type with per-currency totals
- [x] **E4-02** `P0` `1d` Filters: type, archived; sort by name/balance/last activity — all URL-synced
- [x] **E4-03** `P0` `3d` Account detail: KPIs, balance chart, transactions tab — _piggy-bank and attachment tabs deferred to M4/M3_
- [x] **E4-04** `P0` `2d` Create/edit form, including the liability and credit-card field sets Firefly requires
- [x] **E4-05** `P0` `1d` Delete with a typed confirmation
- [x] **E4-06** `P0` `1d` **Reconciliation** — `/accounts/{id}/reconcile`, reachable from a Reconcile button on any asset account. Pick a statement period (defaults to LAST month, because a statement covers a period that has closed), type the closing balance from the statement, tick the lines that appear on it, and watch the difference work down to zero. The arithmetic runs in the browser on `lib/reconcile.ts` so every tick moves the number in the same frame — reconciling is "tick, look, tick" forty times over, and a server round trip per tick is what makes people go back to Firefly's own screen. The same functions then re-run in the Server Action against UNCACHED, THROWING reads before anything is written, so a stale tab cannot talk the server into a wrong correction. Shift-click ticks a run of rows; the whole row is the label, so the hit target is the row and not a 16px box. **Asset accounts only** — that is Firefly's rule, not ours, and a liability gets an explanation instead of a 404. Below `md` the guidance moves out of the sticky bar into flow: with the correction card inside it the bar came to 379px of a 780px phone screen, and it is 65px now. Where the difference will not close, the page offers to write Firefly's own reconciliation transaction, naming the amount, the direction and the account before you commit — and it says out loud when lines are still unticked, because a correction written over those covers money the books already have. **Firefly's API cannot create the holding account that correction needs** (see §19.1), so when it is missing the page says exactly that and what to do once, rather than surfacing a 500. Verified end to end against 6.5.5: after correcting to a typed statement figure the account balance equalled it to the cent. Zero axe violations at 390px and 1280px, light and dark, across the fresh/ticked/invalid states.
- [x] **E4-07** `P1` `1d` Liability amortisation view — **done in 0.12.0.** An Amortisation tab on liability accounts: payoff month, interest to pay, total to pay and a year-by-year table, with an "extra each month" what-if. The payment defaults to the median of the last six months' payments. **A projection, labelled as one:** Firefly stores a rate and never books interest, so it applies the rate forward from today's balance. Per-period interest is rounded to the cent, so rows add to the totals exactly. `lib/amortisation.ts`.
- [x] **E4-08** `P1` `0.5d` Archive/activate via the `active` flag on the edit form
- [ ] **E4-09** `P2` `1d` Account ordering and custom colours

### E5 · Transactions — M2 (read) / M3 (write)

**M2 read scope and M3 write scope complete** (2026-09-17). The full transaction lifecycle — create, split, edit, duplicate, delete, attach — works without touching Firefly's own UI.

- [x] **E5-01** `P0` `3d` Virtualised transaction grid — one row per split, sticky header, density toggle, server-rendered first screen — **rebuilt in 0.8.0.** The account column was a flat `11rem`, so two account names and an arrow were crushed into 176px and every row truncated both ends while hundreds of pixels sat unused in the description column; the text columns are fractions now and share the width that exists. Amount is semibold and a size up — it was the smallest thing on a line whose description was larger and whose colour it was carrying. Category is a chip, the column gap grows with the breakpoint (at `gap-3` the account flow and the category read as one run-on string), and each row carries a type dot because the three types were otherwise distinguishable only by the colour of a figure at the far right. **The density toggle is gone:** it worked — 56px against 40px, measured — but the row CONTENT did not change with it, so the difference was imperceptible and it cost two words of chrome above a list people came to read.
- [x] **E5-02** `P0` `3d` Filter rail — _date range, type and free-text search ship; amount/category/budget/tag/attachment facets land with M3's filter rail_
- [x] **E5-03** `P0` `1d` URL-synced filter state + pagination over `meta.pagination`
- [x] **E5-04** `P0` `1d` Saved views (`saved_views` table) with sidebar pinning — **already shipped**, reconciled 2026-09-17: `server/saved-views.ts` + `app/(app)/transactions/saved-views.tsx`
- [x] **E5-05** `P0` `2d` Transaction detail — all journal fields, every split, foreign amounts, tags, notes
- [x] **E5-06** `P0` `4d` **Create/edit form** — withdrawal/deposit/transfer tabs, autocomplete account pickers typed by transaction kind, category/budget/bill/tags, date + time, notes, reconciled flag
- [x] **E5-07** `P0` `3d` **Split transaction editor** — add/remove splits, per-split accounts/category/budget/amount, running total, group title
- [x] **E5-08** `P0` `2d` **Foreign-currency support** — foreign amount + currency per split, shown on the detail view
- [x] **E5-09** `P0` `1d` Delete with a typed confirmation — _undo toast deferred; Firefly has no restore endpoint, so undo needs a client-side re-create_
- [x] **E5-10** `P0` `1d` Duplicate — clones every split into a new-transaction form dated today
- [x] **E5-11** `P1` `2d` Multi-select + bulk edit — M3 — selection + bulk set category/budget/tags + bulk delete, in `app/(app)/transactions/grid.tsx`; writes use allSettled and report partial success
- [x] **E5-12** `P1` `1d` Inline edit in the grid — M3 — **done in 0.9.0.** The category cell in the transaction list is the editor. Filing a month previously meant four navigations per row. Reuses `bulkUpdateTransactionsAction` with a single id rather than growing a second write path. Escape and an outside pointer press both cancel; without that, opening a second cell left two live comboboxes in one list.
- [x] **E5-13** `P1` `2d` Quick-add bar — M3 — `app/(app)/transactions/quick-add.tsx` — stays open with the accounts retained for entering a run — **replaced in 0.8.0 by the shared add sheet** (`components/transactions/add-sheet.tsx`, also used by the dashboard). "Quick add" and "New" were two buttons to the same intent; they are one **Add** now, and the panel ends in a control linking to the full form rather than a sentence mentioning one — it deliberately does not grow to cover splits, foreign amounts or receipts, so the way out has to be findable.
- [x] **E5-14** `P1` `2d` Transaction links — shipped with M6 (`server/firefly/link-actions.ts`). Note both ids are JOURNAL ids, not transaction group ids.
- [x] **E5-15** `P1` `1d` Reconciled flag on the edit form and as a per-split action
- [x] **E5-16** `P1` `1d` Export the filtered view to CSV/XLSX — CSV from the rendered rows, one line per split, in the same grid. **Cut: XLSX**, same reasoning as E14-11. 0.11.1 added a PDF statement beside the CSV (`lib/statement.ts`): oldest first, money in/out columns, and opening/running/closing balances when one account is pinned and the page holds its whole period.
- [x] **E5-17** `P1` `2d` One debounced, cached `Combobox` over the `/autocomplete/*` endpoints — accounts (typed by transaction kind), categories, budgets, bills
- [ ] **E5-18** `P2` `2d` Keyboard-only rapid entry — M3
- [x] **E5-19** `P1` `2d` Change a transaction between withdrawal, deposit and transfer — Firefly's own UI has this and ours did not, so fixing a mistyped transaction meant deleting and re-entering it, losing its attachments, its tags and its id. There is no convert endpoint; it goes through `PUT /transactions/{id}` with a changed `type`, and the rules are not in the spec — see §18.2 for the three found by making real calls, two of which shaped the code. UI is a "Change type" menu in the existing action row opening a Dialog that states the effect in plain language, then asks for the other side with the account picker filtered to the kind that type requires. Rules and payload construction are pure and unit-tested in `lib/transaction-convert.ts`.
- [x] **E5-19** `P2` `1d` Attach receipt by drop — M3 — **already shipped** — the drop zone and paste handler in `components/transactions/attachments.tsx`

**What M2 delivered**

| Exit criterion                      | Evidence                                                                                                                                            |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard renders live Firefly data | Net worth €6,255.34, earned €3,850.00, spent €5,473.88 from `/summary/basic`; balance chart, category bars, bills and savings widgets all populated |
| Transaction list renders live data  | 25 rows server-rendered for the period, split group shows both legs with a `split 2` badge, 25 screen-reader money labels                           |
| Proxy enforces the allowlist        | known 200 · unknown 404 · `/data/destroy` 403 · `/users` 403 · unauthenticated 401                                                                  |
| Cache works                         | Redis, namespaced per connection, 16 tag sets; dashboard 150 ms cold → 22 ms warm                                                                   |
| Accounts CRUD                       | List grouped by type with per-currency totals; detail with balance chart; create/edit/delete against the live instance                              |

### E6 · Budgets — M4

**Status: core complete** (2026-09-17). CRUD and per-period limit management verified against a live
Firefly III instance.

- [x] **E6-01** `P0` `2d` Budget list with spent / limit / remaining bars and pacing (% of period elapsed vs. % spent)
- [x] **E6-02** `P0` `2d` Budget CRUD: name, active, auto-budget type (none/reset/rollover), amount, period
- [x] **E6-03** `P0` `2d` Budget-limit management per period: create, edit, delete — _"copy last period" and bulk-set deferred_
- [x] **E6-04** `P0` `2d` Budget detail: limit history, transactions — **`/chart/budget/overview` skipped**: it returns one snapshot bar per budget for the whole range, not a date series, so it does not fit the `AreaTrend` component used everywhere else. Attachments deferred.
- [x] **E6-05** `P1` `1d` `/budgets/transactions-without-budget` view — list page with pagination
- [x] **E6-06** `P1` `1d` Available budgets (`/available-budgets`) — **already shipped**, reconciled 2026-09-17: `app/(app)/available-budgets/page.tsx`, per-currency aggregation
- [x] **E6-07** `P1` `2d` Budget performance report — folded into M5 reporting — **already shipped**, reconciled 2026-09-17: shipped as the M5 budget report, `app/(app)/reports/budgets/page.tsx`
- [x] **E6-08** `P1` `1d` Over-budget warnings in the notification inbox — **already shipped**, reconciled 2026-09-17: `app/(app)/budgets/page.tsx` writes `over_budget` notifications. **Superseded by E27-14** — see `NOTIFICATIONS.md` §2.1 for the defects in the current producer
- [ ] **E6-09** `P2` `2d` Envelope-style drag-to-reallocate

### E7 · Categories — M4

**Status: core complete** (2026-09-17).

- [x] **E7-01** `P0` `1d` Category list with period spend/earn — _sparkline deferred_
- [x] **E7-02** `P0` `1d` Category CRUD + notes
- [x] **E7-03** `P0` `2d` Category detail: transactions, period spend/earn totals — **chart and month-over-month trend skipped**, same `/chart/category/overview` shape mismatch as E6-04. Attachments deferred.
- [x] **E7-04** `P1` `1d` Uncategorised inbox with bulk categorise — **already shipped**, reconciled 2026-09-17: `app/(app)/categories/uncategorised/` incl. `bulk-toolbar.tsx`
- [x] **E7-05** `P1` `1d` Merge categories — **done in 0.9.0.** Firefly has no merge endpoint (`grep -c merge` over the spec: 0), so this re-files every transaction under the source and then deletes it. Verified first: a PUT carrying `{transaction_journal_id, category_name}` moves a split and preserves its amount and description, and `DELETE /categories/{id}` does NOT delete the transactions filed under it. Every split of a group is sent (the array replaces the group) and only the legs actually filed under the source are rewritten, because a split can carry a different category on each leg. The delete runs only if every page re-filed cleanly.
- [ ] **E7-06** `P2` `2d` Suggested category from payee history

### E8 · Bills / Subscriptions — M4

**Status: core complete** (2026-09-17).

- [x] **E8-01** `P0` `2d` Bill list grouped by active/inactive: amount range, repeat frequency, next expected, paid state
- [x] **E8-02** `P0` `2d` Bill CRUD: min/max amount, currency, date, end date, repeat freq, skip, active, notes
- [x] **E8-03** `P0` `2d` Bill detail: matched transactions, payment history — _linked rules deferred to M6 (rules don't exist yet)_
- [x] **E8-04** `P1` `2d` Subscription calendar — **already shipped**, reconciled 2026-09-17: `app/(app)/bills/calendar/page.tsx`
- [x] **E8-05** `P1` `1d` Annualised cost summary / most-expensive ranking — added to subscriptions list
- [x] **E8-06** `P1` `1d` Unpaid/overdue alerts in the notification inbox — **already shipped**, reconciled 2026-09-17: `app/(app)/bills/page.tsx` writes `unpaid_bill` notifications. **Superseded by E27-15** — see `NOTIFICATIONS.md` §2.1
- [x] **E8-07** `P1` `1d` "Create a matching rule from this bill" — **done.** Was marked "Blocked on M6" long after M6 shipped. Both directions: a subscription gets a Rules tab listing what automates it, with a count on the tab and a button that opens the rule builder pre-filled (`description_contains <name>` → `link_to_bill <name>`); a rule's `link_to_bill` action links back to that subscription, and the rules list carries a badge naming it. `description_contains`, not `description_is` — a bank writes "NETFLIX.COM 866-579-7172" where the subscription is called "Netflix", and an exact match produces a rule that matches nothing and reads as a broken feature. Firefly has no reverse lookup (`/bills/{id}` never mentions rules), so the tab reads every rule and filters; the matching is pure and unit-tested in `lib/bill-rules.ts`.

### E9 · Piggy banks & object groups — M4

**Status: core complete** (2026-09-17). Add/remove money mechanism confirmed against a live instance
before implementing — see §13.

- [x] **E9-01** `P0` `2d` Piggy-bank list with progress bars, target date, and per-month savings pace
- [x] **E9-02** `P0` `2d` Piggy CRUD: account, name, target amount, start/target date, notes — _object group assignment deferred (E9-05)_
- [x] **E9-03** `P0` `1d` Add/remove money with the resulting `/piggy-banks/{id}/events` history timeline
- [x] **E9-04** `P1` `1d` Attachments tab; "on track / behind" status — on-track / behind / target-reached badges on list and detail; attachments tab deferred to M3 attachment manager
- [x] **E9-05** `P1` `2d` Object-group management — **done in 0.12.0.** Subscription and piggy-bank forms take a group (existing, or a new title, which Firefly creates). Verified live: an empty `object_group_title` clears the assignment and omitting it keeps it, so the forms' `compact()` could not be used for it (`lib/object-group.ts`). Added the group page the list had always linked to (`/object-groups/[id]`: members, rename, delete), and an `object-groups` cache tag. There was none, so a new group stayed invisible for a full TTL.
- [ ] **E9-06** `P2` `1d` Savings-goal projection chart

### E10 · Recurring transactions — M6

- [x] **E10-01** `P0` `2d` Recurrence list: title, type, next occurrence, repetitions left, active
- [x] **E10-02** `P0` `3d` Recurrence CRUD — the most complex form in the app: type, title, first date, repeat_until / nr_of_repetitions, apply_rules, active, repetition config (daily/weekly/monthly/ndom/yearly + skip + weekend handling), and the nested transaction template (splits, accounts, category, budget, tags, piggy bank)
- [x] **E10-03** `P0` `1d` Generated-transactions tab (`/recurrences/{id}/transactions`)
- [x] **E10-04** `P1` `1d` Manual trigger (`POST /recurrences/{id}/trigger`) with confirmation and result summary
- [x] **E10-05** `P1` `2d` Forecast timeline — next 12 occurrences across all recurrences, with a projected cash-flow impact line
- [ ] **E10-06** `P2` `1d` "Convert this transaction into a recurrence" shortcut

### E11 · Rules & rule groups — M6

- [x] **E11-01** `P0` `2d` Rule-group list, CRUD, reorder, active toggle
- [x] **E11-02** `P0` `4d` **Visual rule builder** — triggers and actions as composable rows, all Firefly trigger/action types, strict/any matching, stop-processing flag
- [x] **E11-03** `P0` `2d` Rule CRUD + reorder within a group
- [x] **E11-04** `P0` `2d` **Test/dry-run** (`GET /rules/{id}/test`) showing the transactions that would match before you commit
- [x] **E11-05** `P1` `1d` Trigger a rule or whole group over a date range (`POST /rules/{id}/trigger`, `/rule-groups/{id}/trigger`) with a progress/result panel
- [x] **E11-06** `P1` `1d` Group-level test (`/rule-groups/{id}/test`)
- [ ] **E11-07** `P2` `2d` Rule templates library (common recipes: auto-categorise by payee, tag subscriptions, flag large expenses)
- [ ] **E11-08** `P2` `1d` Duplicate/export/import a rule as JSON
- [x] **E11-09** `P0` `1d` **Expressions and autocomplete in the rule builder** — two gaps that turned out to be one control. Firefly evaluates any action value beginning with `=` against the transaction's own fields (`='Bill for ' ~ substr(date, 0, 7)`), a feature the OpenAPI spec does not mention at all and which the builder gave no sign of: no field list, no validation, no idea what it would produce. And autocomplete existed on exactly one keyword out of seventeen, so "Set category to" was a spelling test whose only feedback was a rule that quietly did nothing. `RuleValueField` now switches between a picker and an expression editor on the leading `=`, because the two are alternatives — a value starting with `=` is not a category name. The editor lints against the real whitelist (with did-you-mean), lists the five functions Firefly actually registers, and **previews the result** on a sample transaction whose field values were read out of a live instance; the preview refuses rather than approximating anything it does not support. Seventeen keywords gained their `/autocomplete/*` endpoint, with the three `convert_*` actions narrowed by account type. The `_contains`/`_starts`/`_ends` triggers deliberately did not: they match a fragment, and a list of whole names in front of a box that wants "Amaz" is a picker that is wrong about its own job. **It also explains the `\=` escape** (see §20), which is the one failure mode that looks like somebody else's bug. Fixed a pre-existing critical `select-name` violation on every keyword row while here; `/rules/new` is now clean in both themes at 390px and 1280px.

### E12 · Tags — M6

- [x] **E12-01** `P0` `1d` Tag list + tag cloud weighted by usage and spend
- [x] **E12-02** `P0` `1d` Tag CRUD with date, description, and lat/long/zoom-level fields
- [x] **E12-03** `P0` `1d` Tag detail: transactions, attachments, income/expense/transfer totals from the `insight` endpoints
- [x] **E12-04** `P1` `1d` Bulk tag / untag from the transaction grid
- [ ] **E12-05** `P2` `1d` Map view for geotagged tags

### E13 · Currencies & exchange rates — M6

- [x] **E13-01** `P0` `1d` Currency list with enable/disable and set-primary actions
- [x] **E13-02** `P0` `1d` Currency CRUD: code, name, symbol, decimal places
- [x] **E13-03** `P1` `2d` Exchange-rate manager: list, add, edit, delete rates by pair and date; rate-history chart
- [x] **E13-04** `P1` `1d` Bulk rate entry (`/exchange-rates/by-date/{date}`, `/by-currencies/{from}/{to}`)
- [x] **E13-05** `P1` `1d` Multi-currency display toggle — show native amounts, converted amounts, or both — **done in 0.9.0, conversion included.** A page holding EUR and GBP printed the EUR figures and a footnote saying "GBP not included" — honest and useless. Firefly does expose `/exchange-rates`, so `lib/fx.ts` builds a table from them, inverting each pair and chaining ONE hop through a shared base: Firefly anchors rates on the instance's own currency, so GBP→PLN exists only as GBP→EUR→PLN, and without chaining two currencies that both had rates still reported "no rate available". Two hops are deliberately not attempted — compounding two rounding errors produces a figure not worth showing. **Native stays the default and conversion is opt-in**, because a counted figure and an estimated one must not swap places without the reader choosing: the converted view states that it is an estimate and as of when, and names anything the rates could not reach rather than dropping it from the sum. 13 unit tests.
- [ ] **E13-06** `P2` `1d` Currency-drill-down from a currency to its accounts / bills / transactions / budget limits / recurrences / rules

### E14 · Reports & insights — M5 (the differentiator)

- [x] **E14-01** `P0` `2d` Report shell: period selector, account/currency scope, compare-to-previous toggle, print stylesheet — Report shell, period/account/currency scope + compare toggle, all URL-encoded; print stylesheet in `app/globals.css`
- [x] **E14-02** `P0` `3d` **Net worth report** — assets vs. liabilities over time, stacked area + table, per-account contribution — `/chart/account/overview` joined to the account list by NAME (the chart carries no id) for type and the include-in-net-worth flag
- [x] **E14-03** `P0` `3d` **Income vs. Expense** — monthly bars, running net, savings rate, top sources/sinks (`/insight/income/*`, `/insight/expense/*`) — `/chart/balance/balance?period=1M` for the series, insight `total` endpoints for the headline figures so they match Firefly to the cent
- [x] **E14-04** `P0` `3d` **Category report** — treemap + ranked bars + month-over-month table, drill to transactions — Treemap + ranked spend/income tables + a twelve-month grid built from one insight call per month
- [x] **E14-05** `P0` `2d` **Budget report** — planned vs. actual, variance, rollover tracking, 12-month heatmap — `/chart/budget/overview` for planned-vs-actual; `left` taken from Firefly, not recomputed
- [x] **E14-06** `P1` `3d` **Cash-flow Sankey** — income sources → accounts → expense categories (d3-sankey) — Hand-rolled three-layer Sankey (`lib/sankey.ts`), server-rendered SVG, no new dependency; reads raw transactions because no insight endpoint exposes the source→destination pairing
- [x] **E14-07** `P1` `2d` **Tag report** — spend by tag over time, tag combinations — Spend/income by tag, ranked bars + twelve-month grid
- [x] **E14-08** `P1` `2d` **Account report** — per-account income/expense/transfer breakdown (`/insight/*/asset`) — Per-asset-account in/out/transfers; transfers keep their sign
- [x] **E14-09** `P1` `2d` **Bill/subscription report** — recurring cost trend, annualised total, cancelled-vs-active — Annualised from the midpoint of Firefly’s min/max band, divided by skip + 1
- [x] **E14-10** `P1` `4d` **Custom report builder** — pick a metric, dimension, filter set, and chart type; save to `saved_reports`; pin to the dashboard — metric × dimension × chart, saved and pinned (pinned reports render on the dashboard). **Cut:** an arbitrary filter set beyond the shared period/account/currency scope — the six dimensions map onto insight endpoints, which accept no further filters.
- [x] **E14-11** `P1` `2d` Export any report to CSV, XLSX, and a print-quality PDF — CSV (RFC 4180 quoted, UTF-8 BOM so Excel reads it correctly) and, since 0.11.1, a drawn PDF (jsPDF, lazy-loaded, embedded Inter font) with the report's headline figures, native charts and formatted tables — replacing print-to-PDF and the reports' Print button. **Cut: a native XLSX writer.** It needs a zip encoder and a new dependency for a format Excel already opens from the CSV; deferred rather than half-built.
- [x] **E14-12** `P1` `1d` Every chart element drills through to the underlying filtered transaction list — Every breakdown row links through; required adding category/budget/tag scoping to the transaction list, which previously understood only `account`
- [ ] **E14-13** `P2` `2d` Scheduled reports — monthly email with a PDF attached (BullMQ + `report_runs`) — **Blocked on infrastructure:** needs a job runner (BullMQ + worker) and a mail transport. E2-28 now supplies the mail half; the scheduler half is still absent, and the same reasoning as E2-24 applies — a queue and a worker process for one periodic job is a lot for a single-container self-host. **Still planned — not out of scope.** Its greyed-out "Scheduled" nav entry was removed on 2026-09-17: a greyed-out link is a promise, and pointing one at a route that does not exist (`/reports-scheduled`) while the item is blocked on infrastructure advertises something nobody can use. Re-add the entry when the job runner lands, not before.
- [ ] **E14-14** `P2` `3d` **Year in review** — an annual narrative summary with highlights and shareable cards
- [x] **E14-15** `P1` `1d` **Reconciliation test:** an automated check asserting our report totals equal Firefly's own figures to the cent — **done in 0.12.0.** `pnpm check:reconcile` compares `/summary/basic` with the insight totals and five spending and three income breakdowns, run through the report pages' own functions, over this month, last month, this year and last year. 44/44 checks pass against the dev instance. Tags are excluded because they are not a partition (one transaction can carry several). It needs a live instance, so like `check:a11y` it runs on demand. `lib/report-reconcile.ts`.

### E15 · Search — M2

- [x] **E15-01** `P0` `2d` Global search over `/search/transactions` — in the ⌘K palette with keyboard navigation, and as free-text on the transactions page
- [x] **E15-02** `P1` `1d` Firefly search-operator support (`amount_is:`, `category_is:`, `date_after:`, …) with an autocompleting operator hint bar — operator catalogue in `lib/search-operators.ts`, every entry verified against a live instance; autocomplete, keyboard completion and an unknown-operator warning in `app/(app)/transactions/search-bar.tsx`
- [x] **E15-03** `P1` `1d` Recent searches + saved searches — recent searches in localStorage (per-viewer, never synced); named/saved searches are the existing saved views (E5-04)
- [x] **E15-04** `P2` `1d` Search-result → bulk action pipeline — falls out of E5-11 — the bulk toolbar renders on search results, since search and list share one grid

### E16 · Attachments — M3

**Status: core complete** (2026-09-17).

- [x] **E16-01** `P0` `2d` Two-step upload (`POST /attachments` then `/upload`) through a dedicated binary route, with a 25 MB cap
- [x] **E16-02** `P0` `1d` Drag-and-drop zone, paste-from-clipboard, multi-file, delete
- [x] **E16-03** `P0` `1d` Streamed download with the upstream `Content-Disposition` preserved
- [x] **E16-04** `P1` `1d` Inline preview for images and PDFs in a lightbox — lightbox in `components/transactions/attachment-preview.tsx`, images and PDFs only
- [x] **E16-05** `P1` `1d` Attachment manager: list all, filter by attached model, rename, delete — `app/(app)/attachments/` — list, filter by model and name, rename, preview, download, delete
- [x] **E16-06** `P2` `2d` Mobile receipt capture via the camera, with client-side compression before upload — `capture="environment"` on mobile plus canvas downscaling in `lib/image-compress.ts`

### E17 · Webhooks — **dropped from scope** (2026-09-17)

Firefly III's webhook endpoints are not given a UI in this project. All five
items (E17-01 … E17-05, 7 ideal days) are withdrawn, not deferred — there is no
milestone they are waiting for.

**Why:** a webhook is configuration that makes the user's own Firefly instance
POST to an arbitrary URL when something changes. Firefly already has a screen
for that, and it is the right place for it: the delivery log, the retry
attempts and the failure states all live server-side, so a second UI over the
same data would mostly be re-rendering Firefly's own state and could only ever
be a worse copy of it. The proxy also refuses these paths now (§4.3), so the
surface is closed rather than merely unused.

Anyone who wants webhooks configures them in Firefly III directly; they keep
working, because Firefly fires them, not us.

### E18 · Preferences, configuration & misc — M6

- [x] **E18-01** `P1` `1d` Firefly preferences editor (`/preferences`, `/preferences/{name}`) with typed handling of known keys
- [x] **E18-02** `P1` `1d` App preferences page: theme, density, number/date format, week start, default landing page, default date range — `/settings/preferences`. Ships **theme, regional format, row density, landing page, hide-balances default and reduced motion**, each verified to change real output in the container. **Date format, week start and default date range are deliberately NOT on the page:** nothing renders from them, and a control that stores a value nobody reads is worse than no control. They land with E21-08. Two real bugs fixed on the way: (1) `users.locale` was read by sixteen pages and written by nothing, while onboarding wrote `user_preferences.number_format`, which nothing read — so the number format chosen during setup had never once changed what anybody saw; one column is the source of truth now. (2) The middleware redirect for an already-signed-in visitor hardcoded `/dashboard`; it now sends them to `/`, which resolves the preference, because middleware runs on the edge and has no database. **Known limit, stated because the control does not:** the regional format drives `Intl` date formatting only. It does not reach `<Amount>` — none of its ~108 call sites pass a locale, and it renders inside Server Components where a context provider cannot reach it. The control is labelled "dates and chart labels" for exactly that reason. Threading locale into money is E21-08.
- [x] **E18-03** `P1` `1d` About page: our version, Firefly version/OS/PHP/db from `/about`, connection diagnostics, `X-Trace-Id` copy button
- [ ] **E18-04** `P2` `0.5d` `POST /batch/finish` support for batch-aware workflows
- [ ] **E18-05** `P2` `0.5d` Cron trigger (`/cron/{cliToken}`) behind an explicit admin toggle

### E19 · Data, export & danger zone — M6

- [ ] **E19-01** `P1` `2d` Export centre covering all nine `/data/export/*` resources with date-range scoping and progress — **BLOCKED UPSTREAM.** Every one of the nine `/data/export/*` endpoints answers HTTP 500 on Firefly III 6.5.5: `Cannot instantiate abstract class League\Csv\AbstractCsv`. That is a broken `league/csv` dependency inside Firefly, not something this app can work around. Verified against all nine resources on 2026-09-18. `/settings/danger` says so in place of offering a button that cannot work. Re-test after a Firefly upgrade; the UI is the easy part.
- [ ] **E19-02** `P1` `1d` "Export everything" bundle (zip of all nine CSVs) as a background job — blocked on E19-01 for the same reason.
- [x] **E19-03** `P1` `2d` **Danger zone** — `/data/destroy` and `/data/purge` behind step-up re-auth, a typed confirmation phrase, and an audit-log entry
- [ ] **E19-04** `P2` `1d` Link out to the Firefly III Data Importer with a short setup guide
- [ ] **E19-05** `P2` `2d` CSV import mapper that posts through `/data/bulk/transactions`

### E20 · Admin (instance owners) — M6

- [x] **E20-01** `P1` `1d` Detect admin/owner role from `/about/user`; hide the whole section otherwise
- [x] **E20-02** `P1` `2d` User management (`/users`): list, create, edit role, delete — with hard confirmations
- [x] **E20-03** `P1` `2d` User groups / financial administrations (`/user-groups`): list, view, rename
- [x] **E20-04** `P1` `1d` Instance configuration editor (`/configuration`, `/configuration/{name}`)

### E21 · Design system, a11y & i18n — continuous, audited in M7

- [x] **E21-01** `P0` `3d` Core primitives: Button, Input, Select, Combobox, Dialog, Sheet, Popover, Tooltip, Tabs, Table, Badge, Card, Toast, Skeleton — **complete.** The last five landed together, each because something in the app had already hand-rolled it badly. **Sheet**: the mobile nav drawer had a backdrop and an Escape key and nothing else — Tab walked out of the open drawer onto the page behind, so a keyboard user could focus links they could not see. **Popover**: the notification inbox opened on click and could only be closed by clicking the bell again; no Escape, no click-away, no `aria-expanded`. Deliberately not a DropdownMenu, because `role="menu"` announces an item count and promises arrow-key navigation for a panel full of forms. **Tooltip**: hover AND focus, Escape to dismiss (WCAG 1.4.13), and never the only place the information lives — the trigger keeps its `aria-label` and the tooltip is `aria-hidden`, because a phone has no hover at all. **Tabs**: the same markup had been copied into eight detail pages plus the reports layout and the copies had drifted — one had lost its `aria-label`, one its `aria-current`, and none scrolled at 390px, so the later tabs on `/rules/[id]` were unreachable. Links with `aria-current`, not `role="tablist"`: these navigate, and a tablist promises an instant switch. **Table**: absorbs seven hand-typed copies and adds the two things every copy lacked — a focusable scroll region (axe's `scrollable-region-focusable`; a keyboard user could not reach columns past the fold) and an opt-in card transformation below `sm`. Card mode is CSS in `globals.css`, not Tailwind variants: `group-data-[cards]:max-sm:block` compiles to a rule with NO media query — v4 drops the `max-sm` when stacked after an arbitrary `group-data` variant — so every card class applied at every width and the desktop tables collapsed into stacks. Caught by reading the generated CSS, not the source, which reads exactly as intended. The command palette and attachment lightbox were NOT migrated onto Dialog: both already have correct modal semantics after E21-06, and rewriting a working focus trap to prove a point is how you break one.
- [x] **E21-02** `P0` `2d` Money primitives: `<Amount>`, `<Delta>`, `<CurrencyInput>`, `<ProgressBar>`, `<Sparkline>` — tabular numerals, sign glyphs, colour never carries meaning alone — `<Amount>` (M2), `<ProgressBar>` (iteration 7), and now **`<Delta>`** and **`<CurrencyInput>`** (11 money fields, including the transaction split amounts). **`<Delta>` fixed a live bug:** the dashboard computed its change with signed arithmetic while the tile above rendered a magnitude, and Firefly reports spending as negative — so a period where spending FELL displayed "Spent ↑ 48.7%" in green. The arrow disagreed with the colour and both disagreed with the ledger. `compare` and `betterWhen` are now named by the caller, because no arithmetic can work out that spending more is not an improvement. The maths is in `lib/delta.ts` with 11 tests, including the exact figures that exposed it. `<CurrencyInput>` is `type="text" inputMode="decimal"`, never `type="number"`: a number input's scroll wheel changes an amount when someone scrolls a long form, and Firefox and Safari accept `1,5` then return an empty string on read. A `pattern` was tried and removed — it refused a pasted `1,234.56` that the Server Action parses perfectly well. **`<Sparkline>` is not built:** nothing in the app renders one, and a primitive with no call site is a file.
- [x] **E21-03** `P0` `2d` Chart theme layer: shared axis/grid/tooltip/legend components, colour-blind-safe categorical palette, dark-mode variants — `components/charts/theme.ts`. Seven charts had written out the same grid, axis ticks and tooltip card by hand — eleven copies of `var(--border)`, seven `contentStyle` objects — and had already drifted: some tooltips set a cursor fill and some did not, two used a different corner radius, and `balance-trend` kept private copies of all three. Everything now resolves to a CSS custom property, so both themes work without the charts knowing a theme exists. `seriesColor()` replaced five hand-written `var(--chart-N)` expressions and `SEMANTIC_COLORS` the income/expense/net literals. Grepping the chart directory for any of those strings now returns nothing outside the theme module.
- [x] **E21-04** `P0` `1d` Empty states with an illustration and a primary action for every list — `EmptyState` (icon, a line saying _why_ it is empty rather than that it is, and the action that fills it) plus `NoResults` for a list emptied by a filter. Adopted on budgets, categories, bills, piggy banks and tags. **The important half was telling empty from broken:** `fireflyGetSafe` swallows a failed read and returns a fallback, so with the instance stopped `/budgets` rendered "No budgets yet" and offered to create the first one — an empty state that is really an error, which tells somebody their data is gone. A per-request `readFailure()` (React `cache`) now lets a page render the typed error instead, verified by stopping the Firefly container and reloading. The remaining lists (object groups, rules, recurring, available budgets, accounts) still have their hand-written empty states and have not been given the same treatment.
- [x] **E21-05** `P0` `1d` Error states: typed error taxonomy (network / auth / rate-limit / validation / Firefly-down) each with its own recovery affordance — `lib/error-taxonomy.ts` maps any thrown thing to one of nine kinds, each with its own title, explanation, icon and single next step; `components/error-state.tsx` renders it, and the route error boundary uses it in place of "Something went wrong. Try again." — which is the right answer to none of these: retrying a revoked token fails identically forever, and retrying a rate limit extends it. A ninth kind, `config`, was added for an address the server refuses (blocked network, bad scheme), whose fix is neither retry nor reconnect. Two things the container taught that reading could not: an `Error` crossing the RSC boundary keeps its message and **loses its custom fields**, so pages classify on the server and pass the kind; and a stopped instance fails in the **URL guard** as `dns_failure` before any HTTP call, never as the client's `unreachable` — mapping only the client's codes reported a dead instance as "Something went wrong". 11 unit tests pin both.
- [x] **E21-06** `P1` `3d` **Accessibility pass** — axe-core in CI, keyboard traps, focus rings, ARIA on charts (table fallback), colour contrast, screen-reader labels for every amount — `pnpm check:a11y` (`scripts/check-a11y.mjs`) runs axe-core over 19 routes **in both themes** and fails on any WCAG 2.1 A/AA violation; public pages need no account, the app pages take `FS_EMAIL`/`FS_PASSWORD`. Currently **zero violations across 38 page-scans**. What it found and what was fixed: (1) the report heat grid printed amounts on a cell whose tint ran to 100% of `--chart-1`, failing contrast at the busiest month — the ramp is capped at 62%, which costs nothing legible; (2) `text-income` on `bg-income-muted` measured **4.30**, and expense/transfer/warning sat at 4.54/4.51/4.58, i.e. passing by a rounding error — the four muted tints were retuned and now cluster near 4.8. The earlier palette tuning had only ever checked these hues as text on a CARD, never on their own tint; (3) five of seven charts had no text alternative at all — every chart now carries `role="img"` with a spoken summary plus an `sr-only` data table, following the pattern `balance-trend.tsx` and `sankey-flow.tsx` already used; (4) the command palette was a modal with no `role="dialog"`, no `aria-modal` and no name, **and its "ESC" hint had never been wired to anything** — it was openable by keyboard and closable only by clicking the backdrop, which is a trap; Escape now closes it and focus returns to the element that opened it. **Not done: axe in CI.** The check needs a running app, and the authenticated half needs a seeded Firefly instance, so it runs on demand like `check:responsive`. Wiring the public-page subset into `release.yml` is small and worth doing with E24-03's e2e infrastructure.
- [ ] **E21-07** `P1` `2d` i18n scaffold (`next-intl`), extract all strings, English + one additional locale to prove it
- [ ] **E21-08** `P1` `1d` Locale-aware number and currency formatting driven by `Intl` + user preference override
- [x] **E21-09** `P0` `1d` **Date discipline** — all Firefly dates parsed and rendered in the user's chosen timezone, never the browser's implicit local time; one shared `lib/date.ts`; lint rule banning raw `new Date(string)` — shipped in M1/M2 and never ticked. `lib/date.ts` is the only place allowed to parse, and `eslint.config.mjs` enforces it.
- [x] **E21-10** `P1` `1d` `decimal.js` money layer + ESLint rule banning `Number()`/`parseFloat` in money paths — shipped in M2 and never ticked. The rule is not decorative: it caught a `Number()` coercion in a chart data table during the E21-06 work.
- [x] **E21-11** `P1` `2d` Responsive pass: every screen usable at 375px; grid → card transformation for tables — _partial:_ `pnpm check:responsive` gates horizontal overflow at 360/390/768/1440, and it passes. **The grid → card transformation is not systematic:** exactly one table does it (`transactions-without-budget`, and only after its four-column grid was found overlapping its own amounts at 390px). The sibling `categories/uncategorised` still truncates hard at that width, and the other tables have not been checked one by one. — **done for tables in 0.9.0.** The Table primitive's card mode is applied to the four report tables carrying four or more numeric columns, each cell labelled from its own header. Verified at 390px: rows render as blocks with labelled cells and no horizontal overflow. `monthly-grid` keeps its focusable scroll region on purpose — it is a resource × month heat grid whose whole point is the horizontal scan, and stacking it into cards would destroy the comparison it exists to make.
- [ ] **E21-12** `P2` `1d` `prefers-reduced-motion` and high-contrast theme support

### E22 · Performance, caching & offline — M7

- [x] **E22-01** `P0` `2d` Proxy response cache (Redis, per-connection namespace) with per-endpoint TTLs and tag-based invalidation on writes — **landed in M2**, the proxy needed it
- [ ] **E22-02** `P0` `1d` ETag / `If-None-Match` pass-through where Firefly supports it — **BLOCKED UPSTREAM: it supports it nowhere.** Checked on Firefly III 6.5.5 against `/about`, `/accounts`, `/transactions`, `/budgets`, `/summary/basic` and `/currencies`: not one response carries an `ETag`, and every one sends `Cache-Control: no-cache, private`. There is nothing to pass through, and inventing our own ETag over a response we already cache by tag would add a round trip to save a round trip. Re-test after a Firefly upgrade — the item's own wording ("where Firefly supports it") anticipated this answer.
- [x] **E22-03** `P0` `1d` Per-user rate limiting on the proxy (600/min) — **landed in M2**; the concurrency cap is still outstanding
- [x] **E22-04** `P1` `2d` Request coalescing + prefetch on hover/intent for lists and detail pages — done by adding what was missing rather than what the item described. **Measured first: the app prefetched nothing at all.** Every page here is dynamic (it reads cookies, then calls Firefly), and Next's `auto` prefetch fetches a dynamic route only as far as its nearest `loading` boundary — of which there were none anywhere in the app. Hovering a nav link fetched nothing; every navigation started cold. Thirteen `loading.tsx` boundaries over a shared `PageSkeleton` took prefetched app routes from **0 to 22** on one dashboard load, with first visible feedback after a click at **57ms**. The prefetches are cheap and verified so: 5-7 kB each, containing the skeleton markup and **no ledger data**, so they never reach the user's Firefly instance — prefetch-on-hover of a fully dynamic page would have multiplied load on somebody's self-hosted box for pages they may never open. Server-side coalescing already existed: `server/firefly/api.ts` wraps reads in React `cache()`, which dedupes within a render.
- [x] **E22-05** `P1` `1d` Bundle budget in CI (fail the build on regression); route-level code splitting; dynamic-import the chart libraries — `pnpm check:bundle` measures gzipped first-load JS per route against a committed `bundle-budget.json`, with 10% headroom so churn does not redden a pull request but a step change does; `--update` rewrites it, so an intended rise arrives as a reviewable diff. Wired into the verify job. 94 routes, largest 311 kB, mean 156 kB. **The dynamic-import clause turned out to be unnecessary, and that was checked rather than assumed:** Next already splits per route. Loading `/transactions`, `/tags` or `/settings/preferences` downloads no Recharts code at all (grepped the actual response bodies for `ResponsiveContainer`/`CartesianGrid`), while `/dashboard` does. Deferring the chart chunk on pages that need the chart would move bytes later in the same page load, not remove them, and would cost the server-rendered `sr-only` data table those charts carry for screen readers (E21-06).
- [x] **E22-06** `P1` `2d` Optimistic updates with rollback for every mutation — **partially done in 0.9.0.** The inline category editor is optimistic with a real rollback: `useOptimistic` shows the value immediately and reverts if the write is refused, with the error surfaced, because a silent revert reads as a missed click. **Not yet every mutation** — the bulk toolbar, the transaction forms and the piggy-bank adjust still wait for the round trip. The pattern to copy is `components/transactions/inline-category.tsx`.
- [x] **E22-07** `P1` `2d` PWA: manifest, service worker, installable, offline shell with a cached last-known dashboard — manifest at `/manifest.webmanifest` (`app/manifest.ts`), a hand-written service worker in `public/sw.js`, and a static `public/offline.html`. Installable and `display: standalone`. `start_url` is `/`, not `/dashboard`, so the installed icon honours the landing-page preference (E18-02) the browser tab already honours. **The cached last-known dashboard is deliberately NOT built.** It would mean writing somebody's balances into the Cache API, where they outlive signing out, are readable by the next person to open the laptop, and defeat the hide-balances preference in the one situation that preference exists for — to show stale figures to someone with no connection, who cannot act on them anyway. The worker caches content-hashed build output and the icons (public, identical for every user), never touches `/api/*` or an RSC payload, never caches a navigation response, and drops everything on sign-out. Verified in the container: worker active at scope `/`, 32 cache entries and **zero** that required a session, an offline navigation serving the fallback page, and sign-out emptying the cache. No dependency: a service worker is ~80 lines, and the libraries that generate one are a bundler plugin, a config format and a version to keep current.
- [ ] **E22-08** `P2` `3d` Offline transaction queue that replays when the connection returns
- [ ] **E22-09** `P1` `1d` `k6` load test against a seeded 50k-transaction instance

### E23 · Security hardening — M8

- [x] **E23-01** `P0` `2d` SSRF guard implementation + test suite (DNS rebinding, redirect, metadata endpoints, IPv6 literals) — the guard shipped in M1; this added the suite, 17 cases with DNS mocked so a name can be made to resolve anywhere. **It found a real bug on its first run:** `URL.hostname` keeps the brackets on an IPv6 literal and `isIP()` does not accept them, so every IPv6 literal fell past the literal check into a DNS lookup that could only fail — refused, but as `dns_failure` rather than `blocked_address`, with a message sending the user to look at their DNS. Fixed. Redirect-chain following is still untested: the client does not follow redirects, which is why, but that is an assertion nobody has written down yet.
- [x] **E23-02** `P0` `1d` Strict CSP with nonces, HSTS, COOP/CORP, `frame-ancestors 'none'` — HSTS/COOP/CORP/`nosniff`/Permissions-Policy were already in `next.config.ts`; this added the CSP itself. Per-request nonce generated in `middleware.ts`, policy built by `lib/csp.ts` (unit-tested). Two relaxations are load-bearing and commented as such: `style-src 'unsafe-inline'` (Recharts writes inline style attributes, which a nonce cannot cover) and `frame-src blob:` (the PDF lightbox). `upgrade-insecure-requests` is deliberately omitted — it would break LAN http self-hosts. The nonce is passed to next-themes, whose anti-FOUC inline script is otherwise blocked silently.
- [x] **E23-03** `P0` `1d` CSRF double-submit on all non-GET route handlers — token issued by middleware (`fs_csrf`, JS-readable by design), echoed in `x-csrf-token`, compared in constant time by `server/auth/csrf.ts`. Applied to the two handlers that write: the Firefly proxy and the attachment upload. Server Actions are deliberately NOT covered — Next validates Origin against Host for those itself. The origin check here uses `Sec-Fetch-Site` rather than comparing `Origin` to our own origin, because the latter breaks behind a TLS-terminating proxy. Verified in the container: no token 403, wrong token 403, correct token passes through to Firefly, GET unaffected, and both attachment upload and delete still work from the real UI.
- [x] **E23-04** `P0` `1d` Proxy path allowlist (generated from the vendored spec) + step-up gate on destructive operations — **landed in M2**
- [ ] **E23-05** `P0` `1d` Key-rotation job for `APP_ENCRYPTION_KEY` with a zero-downtime re-wrap
- [x] **E23-06** `P1` `1d` Dependency scanning (`npm audit`, Dependabot, Trivy on the image) wired into CI — `pnpm audit --audit-level moderate` is a gate in the verify job, and `.github/dependabot.yml` opens weekly pull requests for npm, GitHub Actions and the Docker base image. `moderate`, not `high`: the one advisory we accept today (GHSA-67mh-4wv8-2f99, an esbuild **dev-server** bug reaching us through a deprecated drizzle-kit chain we only ever invoke as a CLI) is written down in `pnpm-workspace.yaml` with the reasoning, rather than hidden behind a threshold that swallows a whole severity band. **Trivy on the image is NOT done.** Non-publish runs build with `type=cacheonly` and produce no local image to scan, so adding it means restructuring the release pipeline; Dependabot's docker ecosystem covers base-image bumps in the meantime.
- [ ] **E23-07** `P1` `2d` Internal pen-test pass against the OWASP ASVS L2 checklist
- [x] **E23-08** `P1` `1d` Secret-scanning pre-commit hook (gitleaks) — `.gitleaks.toml` extends the default rules with three of our own: the app's base64 `APP_ENCRYPTION_KEY`/`AUTH_SECRET`, a Firefly PAT, and `MANAGED_FIREFLY_ADMIN_PASSWORD`. Installed by `pnpm prepare` via `scripts/install-hooks.mjs` (no husky — the hook is fifteen lines), and run as a hard gate in CI on a pinned image. The hook skips when gitleaks is not installed rather than blocking the commit: a hook that stops work on a machine missing an optional tool gets uninstalled, and then it protects nobody. CI is the enforcement. Writing the config found nothing in 111 commits of history, but only after two fixes it surfaced: the allowlist's `regexTarget` defaults to the captured secret, which with no capture group is the whole `KEY: value` match, so patterns written against the value alone allowlisted nothing (8 false positives); and the managed-password rule had to be scoped by path, because `lib/env.ts` declares that variable name in a Zod schema. **Verified by planting secrets and watching all three rules fire** — a scanner that reports nothing may simply be broken.
- [x] **E23-09** `P1` `1d` `SECURITY.md`, threat model document, responsible-disclosure contact — `docs/SECURITY.md`: private reporting via GitHub advisories, an in-scope table covering the proxy/token storage/SSRF/sessions/auth/cross-tenant, and a **named list of the gaps that are still open** (E23-01/03/05/06/08) so a reporter does not spend time on something already known. Threat-model detail proper still lives in §4.

### E24 · Testing & quality — continuous

- [x] **E24-01** `P0` `2d` MSW mock server generated from the vendored OpenAPI spec, with realistic fixtures — done: `tests/mocks/`; see `TESTING.md`.
- [x] **E24-02** `P0` `3d` Unit tests for `server/crypto`, `server/firefly`, money maths, date handling, pagination — done: crypto, Firefly client and pagination added; money and dates were already covered.
- [x] **E24-03** `P0` `3d` Playwright e2e: sign-up → verify → onboard → dashboard; create/split/delete a transaction; budget lifecycle — done: `tests/e2e/journey.spec.ts`.
- [x] **E24-04** `P1` `2d` Contract test that replays the vendored spec against a real Firefly container in CI — done: `tests/contract/`, parameterless reads only, top-level shape only.
- [x] **E24-05** `P1` `1d` Visual regression on the design system (Playwright snapshots) — done: sign-up and forgot-password in both themes; signed-in screens are not snapshotted.
- [x] **E24-06** `P1` `1d` Seed script that provisions a Firefly container with a realistic multi-year dataset — `pnpm firefly:seed` (`scripts/seed-firefly.ts`), idempotent, shipped in M2 and never ticked.
- [x] **E24-07** `P1` `1d` Coverage gate at 80 % for `lib/` and `server/` — raised from 70 % and now covering four server modules alongside `lib/`: the proxy allowlist (`server/firefly/api.ts`), the cache tags and in-process cache (`server/firefly/cache.ts`), the SSRF guard and the CSRF check. Currently **88.6 % statements / 82.95 % branches / 90.2 % functions / 90.1 % lines**. Deliberately an explicit file list rather than `server/**`: most of `server/` is Server Actions and query wrappers whose behaviour lives in the round trip to Firefly or Postgres, and including them would add thousands of uncovered lines, force the threshold down to a number that gates nothing, and call that progress. The four chosen are where a silent mistake is expensive. 42 new cases, including the in-memory cache fallback that every single-container self-host actually runs and that nobody with Redis configured locally would otherwise exercise.

### E25 · DevOps, docs & release — M8

- [x] **E25-01** `P0` `2d` Production Dockerfile (multi-stage, non-root, distroless-ish) + published compose file — `docker/Dockerfile`, multi-stage on `node:20-alpine`, non-root, standalone output; compose file published and a worked deployment in `deploy/truenas/`.
- [x] **E25-02** `P0` `1d` Migration-on-boot strategy with an advisory lock; rollback runbook — _mostly done:_ `server/db/migrate.ts` runs migrations under a Postgres advisory lock so N replicas booting together cannot race, and `RUN_MIGRATIONS_ON_BOOT` drives it from the image. **Missing: the rollback runbook** — what to do when a migration half-applies, which is the half you need at 2am. — done: `ROLLBACK.md`.
- [x] **E25-03** `P0` `1d` `/api/health` (liveness) and `/api/ready` (DB + Redis + connection probe) — both shipped; `/api/health` also reports the running version and commit.
- [x] **E25-04** `P1` `1d` Backup/restore documentation for Postgres, including the encryption-key caveat — done: `BACKUP.md`, restore rehearsed on a throwaway stack.
- [x] **E25-05** `P1` `2d` User documentation: install, configure, onboarding walkthrough with screenshots, troubleshooting — done: `user/README.md`.
- [x] **E25-06** `P1` `1d` Release automation: changesets, semantic version, GHCR image, signed tags — done differently and deliberately: `pnpm release <version>` (`scripts/release.mjs`) stamps `package.json`, commits and creates an annotated tag; the pipeline refuses a tag that disagrees with `package.json`. **Docker Hub rather than GHCR**, and a hand-written `CHANGELOG.md` rather than changesets — one maintainer writing release notes for humans does not need a changeset per pull request. Tags are annotated, not GPG-signed.
- [x] **E25-07** `P2` `1d` One-click deploy templates (Vercel + Neon, Railway, Coolify) — done: `DEPLOY.md`; not yet run on the platforms.
- [x] **E25-08** `P1` `0.5d` `LICENSE` (AGPL-compatible — note Firefly III is AGPLv3) and attribution — AGPL-3.0-or-later, verbatim from gnu.org; `package.json` carries the SPDX id, and the README states the §13 network-use consequence plainly rather than only naming the licence

---

## 9. Cross-cutting engineering decisions

1. **The typed Firefly client is generated, never hand-written.** `spec/` holds the vendored yaml; `pnpm spec:update`
   regenerates types and Zod schemas and prints a diff so API drift shows up in a PR, not in production.
2. **Server Components for reads, Route Handlers for writes.** Lists render on the server (fast first paint, no PAT
   in the bundle); mutations go through `/api/ff/*` so TanStack Query can do optimistic updates.
3. **One pagination contract.** `usePaginatedQuery` wraps `meta.pagination` everywhere; no component parses it.
4. **Money is a string until it is rendered.** `decimal.js` for arithmetic, `Intl.NumberFormat` for display.
5. **Feature detection over version checks** where possible: probe `/about` once per session, cache the Firefly
   version, and hide features the connected instance is too old to support rather than erroring.
6. **Every write invalidates by tag.** A transaction write invalidates `transactions`, `accounts`, `summary`,
   `budgets`, and `insight` cache tags — defined once in a table, not scattered through components.

---

## 10. Risks & mitigations

| Risk                                                  | Impact   | Mitigation                                                                                     |
| ----------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| **SSRF via user-supplied base URL**                   | Critical | §4.2 — DNS pinning, IP policy, no redirects, metadata ranges always blocked. Owned by E23-01.  |
| **PAT compromise**                                    | Critical | Envelope encryption, never sent to the client, redacted logs, rotation job, audit trail        |
| Firefly API drift between minor versions              | High     | Vendored spec + `spec:update` diff in CI + contract tests against a real container (E24-04)    |
| Slow or fragile self-hosted instances                 | High     | Aggressive caching, concurrency caps, per-widget error boundaries, graceful degradation        |
| Floating-point money bugs                             | High     | `decimal.js` + lint rule (E21-10) + reconciliation test against Firefly's own figures (E14-15) |
| Timezone/date off-by-one in reports                   | High     | Single date module, explicit user timezone, E21-09 + dedicated test suite                      |
| Scope creep from 230 operations                       | Medium   | Milestone gates; the §7 inventory is the definition of done for coverage                       |
| Multi-currency edge cases                             | Medium   | Test dataset with 3 currencies and historical rates in the seed script (E24-06)                |
| Users lose the encryption key and cannot decrypt PATs | Medium   | Documented in E25-04; graceful "re-enter your token" flow rather than a hard failure           |

---

## 11. Open questions

- [ ] **Q1** Hosted SaaS as well as self-host, or self-host only? Affects E2-11, multi-tenancy, and the SSRF default.
- [x] **Q2** Do we support multiple Firefly connections per user in v1 (E2-23), or defer to v1.1? — **Answered by what shipped: yes, in v1.** E2-23 delivered several connections per account with a switcher in the app shell.
- [ ] **Q3** Is Firefly OAuth2 (E2-12) needed for v1, or is PAT sufficient? PAT is simpler and covers self-hosters.
- [ ] **Q4** Email delivery provider for verification and scheduled reports — Resend, SES, or bring-your-own SMTP?
- [x] **Q5** Do we ship a hosted demo instance for evaluation (E2-26)? — **Yes, and it shipped in 0.6.3–0.6.5.** The deployment runs its own rather than depending on `demo.firefly-iii.org` being reachable; `pnpm demo:seed` builds three years of invented history and `pnpm demo:account` creates the shared app account. Hosted at fs.rezaur.xyz. Deliberately not read-only — a demo of an accounting app that cannot record a transaction demonstrates nothing — with the refusals in `lib/demo.ts` covering what a published password would otherwise put at risk.
- [x] **Q6** Licence — **answered 2026-09-20: AGPL-3.0-or-later**, matching Firefly III. `LICENSE` is committed and
      `package.json` declares the SPDX id. We are not obliged to match — this client only consumes Firefly's REST API —
      but AGPL is the one common licence that binds _network_ use, which is the only way this app is ever used: a
      modified copy offered to other people over a network has to offer them its source (§13). Copyright stays with the
      author, so dual-licensing or a commercial hosted offering remains possible. E25-08 is closed by this.

---

## 12. Definition of done (per backlog item)

An item is done when all of the following hold:

- [ ] Works against a real Firefly III instance, not just mocks
- [ ] Loading, empty, and error states implemented
- [ ] Keyboard accessible; axe reports no violations
- [ ] Responsive at 375px and 1440px, correct in both light and dark themes
- [ ] Unit tests for logic; e2e test if it is a primary user flow
- [ ] No PAT, token, or password reachable in the client bundle or in logs
- [ ] Money and dates go through the shared modules
- [ ] Copy reviewed; no placeholder text

---

## 13. M3 verification log

Run against a live Firefly III v6.5.5 on 2026-09-17.

| Step                                          | Result                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| Create a 2-leg split with tags and categories | id 170, group title and both legs persisted with the right categories           |
| Edit amount, description, reconciled          | `99.99`, renamed, `reconciled: true`                                            |
| Attachment upload (two-step)                  | id 1, `receipt.txt`                                                             |
| Download                                      | 200, `content-disposition: attachment; filename="receipt.txt"`, bytes identical |
| Delete                                        | 204, subsequent read 404, detail page 404                                       |
| Cache invalidation on write                   | 15 keys → 10; summary, chart and insight entries dropped                        |
| Autocomplete via the proxy                    | accounts, categories, budgets, bills all return live rows                       |

**Three defects this run exposed, all now fixed:**

1. **A successful DELETE reported failure.** Firefly answers `204 No Content`; `callFirefly` ran
   `JSON.parse('')`, threw, and the proxy returned 502 — while the record really had been deleted.
   Empty bodies now resolve to `undefined`, and the proxy answers 204.
2. **`NextResponse.json(undefined)` throws**, so even after the parse fix the proxy still 502'd.
   It now returns a bodyless 204.
3. **A 404 from Firefly surfaced as 502.** The `not_firefly` code conflated "this address is not a
   Firefly API" (an onboarding concern) with "this record does not exist". Split into `not_found`,
   which the proxy passes through as 404 and onboarding still reports as "no Firefly III API here".

---

## 14. M4 verification log

Run against a live Firefly III v6.5.5 on 2026-09-17.

| Step                                                                  | Result                                                                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Category: create → list → detail → rename → delete                    | id 7, all steps 200/204, confirmed 404 after delete                                |
| Budget: create → add a limit → list → detail (limits tab) → delete    | id 2, limit id 2 (€500.00), confirmed 404 after delete                             |
| Bill: create → list → detail → delete                                 | id 2, confirmed 404 after delete                                                   |
| Piggy bank: create → list → add money → events → history tab → delete | id 2, `current_amount` 0.00 → 250.00, 1 event recorded, confirmed 404 after delete |
| Cache invalidation on write                                           | 20 keys → 19 after a category write                                                |
| Responsive check (11 pages incl. all new M4 routes)                   | no horizontal overflow at 360/390/768/1440px, drawer included                      |
| Regression check on M1–M3 pages                                       | all still 200; signed-out guards still redirect correctly                          |

**Two things this run exposed, both now fixed:**

1. **`server/firefly/types.ts` had three wrong resource shapes.** `BudgetLimit.spent` was typed as
   `string | null`; Firefly returns an array of `{sum, currency_code}` per currency, same as `Budget.spent`.
   `PiggyBankAttributes` had a single `account_name` field; Firefly returns an `accounts` array (a piggy
   bank can span multiple accounts). Both were fixed by querying the live instance before writing the
   types, not after hitting a runtime error.
2. **Piggy-bank creation 422'd**: Firefly requires `transaction_currency_code` (or `_id`) on creation,
   the same requirement discovered and worked around in the M2 seed script — but I had forgotten to carry
   it into `createPiggyBankAction`. Found by exercising the live create call before considering the
   feature done, not by reading the OpenAPI spec (which lists the field as optional at the type level).

**One design note:** `/chart/budget/overview` and `/chart/category/overview` return one snapshot bar per
resource for the whole selected range, not a date series — a different shape from `/chart/balance/balance`
and `/chart/account/overview`, which power `AreaTrend` elsewhere in the app. Rather than force a mismatched
endpoint into that component, both detail pages ship without a chart; spend/earn totals for the period are
shown as plain figures instead. Flagged as deferred in E6-04 / E7-03 rather than silently dropped.

**Add/remove money mechanism (E9-03):** Firefly has no dedicated deposit/withdraw endpoint for a piggy
bank. The mechanism — confirmed against a live instance before writing `adjustPiggyBankAction`, not
assumed from the spec — is `PUT /piggy-banks/{id}` with a new `current_amount` on the relevant entry in
`accounts[]`. Firefly diffs the old and new values server-side and writes the corresponding `+`/`-` row to
`/piggy-banks/{id}/events` itself.

---

## 15. M5 verification log

Run against a live Firefly III v6.5.5 on 2026-09-17, through the Docker Compose
app container (not `pnpm dev`), so what was checked is what ships.

### Reconciliation — the milestone exit criterion

Report totals were compared against the raw `/insight/*` figures the API returns,
across two different periods:

| Period                | Firefly income | Firefly expense | Income vs expense | Accounts | Cash flow |
| --------------------- | -------------- | --------------- | ----------------- | -------- | --------- |
| This year (2026)      | €15,400.00     | €41,090.69      | match             | match    | match     |
| Last month (Aug 2026) | €3,850.00      | €12,028.98      | match             | match    | match     |

The category report reconciles by construction too: €41,085.69 categorised plus
€5.00 uncategorised is exactly the €41,090.69 expense total. The budget report's
€36,195.20 matches `/chart/budget/overview` to the cent, and the subscription
report's €173.88 annualised is exactly (12.99 + 15.99) / 2 × 12.

**This is why the headline figures come from the `insight` `total` endpoints
rather than from summing the chart series.** The charts bucket by period and are
the right source for a series; the insight totals are the numbers Firefly's own
reports print. Using the charts for both would have produced a report that is
internally consistent and quietly disagrees with Firefly.

### Functional checks

| Step                                                            | Result                                                                    |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| All ten report routes render with live data                     | 200, real figures on every one                                            |
| Scope bar: period, account, currency, compare — all URL-encoded | survives navigation between reports; links reproduce the same report      |
| Drill-through: category, budget, tag                            | 46 matches for Groceries, 68 for Everyday spending; scope named in header |
| Custom builder: expense × counterparty × treemap                | €41,090.69 over 7 groups, Rent BV 81%                                     |
| Custom builder: an impossible pair (income × budget)            | falls back to category; budget/subscription marked "(spending only)"      |
| Saved report: list, pin, dashboard widget                       | appears in both places with its description                               |
| Responsive check, 21 routes × 4 widths                          | no horizontal overflow (after the fix below)                              |
| Regression sweep, 17 M1–M4 routes                               | all 200; signed-out guards still redirect                                 |
| Unit tests                                                      | 84 passed, unchanged                                                      |

### Three things this run exposed, all now fixed

1. **A per-account share of 264%.** The net-worth report divided each account's
   closing balance by the side's NET total. An overdrawn current account drags
   the asset total toward — or past — zero, at which point the ratio stops
   meaning anything. It now divides by the sum of magnitudes on that side.
   Only visible because the test ledger happened to be overdrawn; a tidier
   ledger would have shipped this.

2. **Screen-reader text dragging three pages 60px sideways on mobile.**
   `.sr-only` is `position: absolute`, and the `overflow-x-auto` wrapper around
   each report table was not a positioned ancestor — so the hidden label inside
   a right-aligned `<Amount>` resolved against the initial containing block,
   escaped the scroll container and extended the document past the viewport.
   Invisible to the eye (the text is clipped) and invisible to an
   element-by-element overflow scan (nothing is drawn out there); found only by
   scripting an actual `scrollTo(9999, 0)` and reading back `window.scrollX`.
   Making each scroll container `relative` contains them.
   **Worth remembering: any `overflow-x-auto` that can contain an `<Amount>`
   needs `relative`.**

3. **Two `*/` sequences inside block comments** (`` `/insight/*/total` ``)
   silently terminated the comment and produced a cascade of parse errors far
   from the cause. Harmless once spotted, but it cost two debugging cycles.

### Notes on shape, for whoever builds M6

- `/insight/*` returns **one entry per (resource, currency) pair**. A category
  with both EUR and USD spending appears twice with the same `id`. Summing the
  array adds euros to dollars. Every aggregate in `lib/reports.ts` works within
  one currency and reports the excluded ones back so the UI can disclose them.
- Expenses arrive **negative**; reports show magnitudes. Normalised once, in
  `lib/reports.ts`, not at each call site.
- `/insight/transfer/asset` additionally carries `in`/`out` fields alongside
  `difference`, which the other insight endpoints do not.
- `/chart/balance/balance?period=1M` is the only endpoint that yields a monthly
  income/expense series. Without `period` it returns a single bucket.
- The **month grids call one insight endpoint per month** — those endpoints
  only ever report a single total for the range given, so there is no other way
  to get a series from them. Capped at twelve buckets.

---

## 16. M0–M5 backlog pass — verification log

Run against a live Firefly III v6.5.5 on 2026-09-17, through the Docker Compose
app container. **In progress** — branch `feat/m0-m5-backlog`, not merged.

Started from an audit of every open item in the M0–M5 epics. **Nine were already
built and simply unchecked** (the drift LEARNING.md §10 warned about): the budget
progress widget, saved views, available budgets, the uncategorised inbox, the
subscription calendar, both notification producers, the Sentry source-map upload,
and the budget report M5 absorbed. E5-19 turned out to be shipped too. Those are
now checked with the file that proves each, so nobody rebuilds them.

### Shipped in this pass

| Items                  | What landed                                                   |
| ---------------------- | ------------------------------------------------------------- |
| E2-28, E2-27           | SMTP + Resend transports; HIBP breach check                   |
| E2-08, E2-09, E2-10    | Settings → Security: sessions, audit trail, account deletion  |
| E2-06                  | TOTP two-factor with recovery codes                           |
| E2-23, E2-24, E2-25    | Instance switcher, health checks, broken-connection banner    |
| E5-11, E5-13, E5-16    | Bulk edit, quick add, CSV export                              |
| E15-02, E15-03, E15-04 | Search operators, typo warning, recent searches               |
| E16-04, E16-05, E16-06 | Attachment lightbox, manager, camera capture                  |
| —                      | Navigation progress bar; transactions list rebuild; docs move |
| E17                    | **Dropped from scope** — see the epic for why                 |

### What the live instance taught us this time

1. **An unrecognised search operator does not error.** Firefly treats
   `catagory_is:Food` as literal search text, which matches nothing — so a typo
   returns a confident empty result set indistinguishable from "you have no food
   spending". A nonsense operator and a real operator with no matches both
   return 0, so the count cannot tell them apart. Every operator in
   `lib/search-operators.ts` was verified by finding a query that returns
   non-zero; the hint bar warns on anything outside that set.

2. **A search value containing a space must be quoted.**
   `budget_is:Everyday spending` → 0 hits. `budget_is:"Everyday spending"` → 68.
   Unquoted, the space ends the operator and the remainder becomes free text.

3. **HIBP's range API works exactly as documented** — "Password1234" came back
   with 321,223 breaches, a random 20-character string with 0 — and `Add-Padding`
   inflates the response to ~2,190 lines so its size reveals nothing.

4. **Attachment writes invalidated no cache.** There was no `attachments` tag in
   `tagsForPath`, so a rename kept rendering the old title for a full TTL.
   Found by renaming and watching Firefly agree while the page did not.

### Bugs found and fixed while verifying

- **Settings was unreachable before onboarding.** The `(app)` layout redirects to
  `/onboarding` until a connection exists, which is right for every ledger view
  but meant someone who abandoned the wizard could never reach Settings →
  Security to delete their own account. Settings moved to its own route group.
- **The bulk-action confirmation vanished.** The result message lived inside the
  selection toolbar, which unmounts when a successful action clears the
  selection. Hoisted out.
- **`requestMeta` was being shared out of a `'use server'` file**, where every
  export becomes a publicly callable endpoint. Moved to its own module.
- **A `server-only` module was imported by a Client Component** (the audit
  filter). The pure label helpers moved to `lib/audit-labels.ts`.
- **The range picker collided with typed date operators.** `date_after:` from the
  picker was appended to every search, and Firefly ANDs terms, so a user's own
  `date_after:` was silently narrowed and appeared to do nothing.

### Verification method

Every item was exercised against the running stack, not just typechecked:
Playwright drove the real forms for anything behind a Server Action (sign-up,
MFA enrolment and challenge, account deletion, bulk edit, quick add, search,
attachment rename/delete), and the result was confirmed in Firefly's own API or
in Postgres afterwards. Test rows created along the way were deleted.

`pnpm check:responsive` now covers 23 routes; the suite is green at
360/390/768/1440 px.

### After the checkpoint

Three more pieces landed before the release:

- **A navigation progress bar.** How to drive it took two wrong attempts, both
  settled by measurement: `history.pushState` fires _after_ an App Router
  navigation resolves, so a bar driven by it never appeared for programmatic
  `router.push` at all. The RSC request — `RSC: 1` without
  `Next-Router-Prefetch` — is the signal that works.
- **The transactions list was rebuilt twice**, the second time only after
  screenshotting it. Every numeric check had passed while day labels sat 24px
  right of the descriptions they labelled and the mobile bulk bar stacked its
  Delete button on top of the category picker. Measurement is not inspection.
- **`position: sticky` had never worked anywhere in the app.**
  `overflow-x-hidden` on the shell root makes the other axis compute to `auto`,
  turning it into a scroll container, so every sticky element was measured
  against a scrollport that never moves. The app header had been declaring
  `sticky top-0` and scrolling off screen since M0.

### Coverage

The pass shipped seven `lib/` modules with no tests at all, and CI caught it:
40 % statements against the 70 % gate. 106 tests were added afterwards, taking
`lib/` to ~95 % statements and ~85 % branches. Unit tests: **216 passing**.

That divergence is closed: the one `release.yml` pipeline runs `test:cov` on
every trigger, so a coverage regression now blocks a release as well as a merge.

---

## 17. M6 verification log

Everything below was exercised against a live Firefly III 6.5.5 in the compose
stack (`docker compose --profile firefly --profile app up -d`), driven through
the running container rather than a dev server. Server Actions cannot be
curled, so each write was driven with Playwright; each read was also checked
with `curl` against the same instance.

### 17.1 What shipped

| Epic | Items          | Where                                                                |
| ---- | -------------- | -------------------------------------------------------------------- |
| E10  | 01–05          | `/recurring`, `server/firefly/recurrence-actions.ts`                 |
| E11  | 01–06          | `/rules`, `lib/rule-vocabulary.ts`, `server/firefly/rule-actions.ts` |
| E12  | 01–04          | `/tags`, `server/firefly/tag-actions.ts`                             |
| E13  | 01–04          | `/currencies`, `/currencies/rates`                                   |
| E18  | 01, 03         | `/settings/firefly`                                                  |
| E19  | 03             | `/settings/danger`                                                   |
| E20  | 01–04          | `/settings/firefly` (owner-gated)                                    |
| E5   | 14             | `server/firefly/link-actions.ts`                                     |
| E23  | 04 (completed) | `elevateSessionAction` — the half that was missing                   |

### 17.2 API behaviours found by making real calls

Each of these cost a debugging session and is now pinned in a comment beside
the code that depends on it. Added to the list in LEARNING.md §7.

1. **`GET /rules/{id}/test` returns 0 matches unless `accounts[]` is supplied.**
   The spec calls the parameter optional and says it "limits" the test. Omitting
   it tests nothing and answers `200` with an empty array, so a rule matching 22
   transactions reports 0 — a dry run that looks like it works and declares
   every rule useless. Supplying the asset/liability account ids returns the 22,
   with or without a date range.
2. **A recurrence must have exactly one of `nr_of_repetitions` or
   `repeat_until`.** Neither and both produce the same 422. There is therefore
   no "runs forever" recurrence to offer.
3. **`POST /recurrences/{id}/trigger` takes a single `date`.** A `start`/`end`
   pair returns a 500 (`Call to a member function format() on null`), which
   reads as a broken endpoint rather than a bad request.
4. **`POST /exchange-rates` wants `from` and `to`** — not the
   `from_currency_code`/`to_currency_code` the GET response uses. Echoing back
   the field names you just read gives "The from field is required".
5. **`/configuration` returns a bare array**, with no `data` envelope, unlike
   every other endpoint — and its `value` is genuinely `unknown`: several
   entries hold objects and arrays.
6. **`PUT /transactions/{id}` replaces a split's `tags` array**, it does not
   merge. Proved by setting `[probeA,probeB]`, sending `[probeC]` alone, and
   watching the first two disappear. Bulk tagging must read-modify-write.
7. **Tags name themselves `tag`, not `name`.** Sending `name` is ignored rather
   than rejected, so the mistake shows up as a blank row, not a 422.
8. **`POST /rules/{id}/trigger` answers 204 with an empty body** — the
   `JSON.parse('')` trap from M3, handled centrally in `client.ts`.
9. **Rule triggers have `prohibited` (the NOT modifier); actions do not.**
10. **A rule's `trigger` is its firing mode**, a different thing from its
    `triggers` (the conditions). One letter apart, unrelated meanings.
11. **All nine `/data/export/*` endpoints answer HTTP 500** —
    `Cannot instantiate abstract class League\Csv\AbstractCsv`. Upstream bug;
    E19-01/02 cannot be built against 6.5.5.
12. **The Firefly API cannot set a user's password.** The User schema has no
    password field, and Passport scopes token creation to the session of the
    user the token belongs to, so there is no API path from admin credentials to
    a usable token for someone else. This is why `server/managed-firefly` drives
    Firefly's registration form instead — see the module comment.

### 17.3 Bugs caught by verifying rather than assuming

- The rule dry-run silently matched nothing (item 1 above) and would have
  shipped as a working-looking feature that declared every rule useless.
- The recurrence form defaulted to an end mode Firefly rejects, so every
  submission 422'd.
- `/settings/firefly` rendered `[object Object]` for several configuration
  entries because `ConfigurationEntry.value` was typed as a scalar. It compiled
  cleanly; only a real instance showed it.
- The managed-instance card matched "connected" on base URL alone, so attaching
  the same server with a token of your own reported you as still managed and
  hid the way back.
- Reconnecting to the managed instance created a second connection row and left
  the old one default, so the switch appeared to work while every page still
  read the previous ledger.
- `elevateSession` had no caller, making every guarded operation permanently
  unreachable.

### 17.4 What is deliberately not done

- **E19-01 / E19-02** — blocked upstream, see §17.2 item 11.
- **P2 items** across E10–E13, E18–E19 (rule templates, rule import/export, tag
  map view, currency drill-down, cron trigger, batch finish, CSV import mapper,
  convert-to-recurrence shortcut). None blocks the milestone.
- **Rule and rule-group reordering** is read-only: the lists render in Firefly's
  `order`, but there is no drag to change it. Firefly assigns a sentinel
  (`31337`) on create and reorders on write, so this needs its own pass.

---

## 18. M7 pass verification log — primitives, linking, conversion, logging

Written 2026-09-21, released as 0.7.0. Everything below was verified against
Firefly III 6.5.5 running in the compose stack and against the app running in
its own container, not a dev server — see §18.4 for why that distinction cost
an hour.

### 18.1 What shipped

| Item                                            | Epic            |
| ----------------------------------------------- | --------------- |
| Sheet, Popover, Tooltip, Tabs, Table primitives | E21-01 (closes) |
| Subscriptions ↔ rules, both directions          | E8-07           |
| Change a transaction's type                     | E5-19           |
| Record a transaction from the dashboard         | E3-16           |
| Any date range, not just the last two years     | E3-02           |
| HTTP access log on stdout                       | E1-16           |
| Retry a failing connection from the banner      | E2-25           |

### 18.2 API behaviours found by making real calls

Four more for the list in §17.2 and docs/LEARNING.md §7. The first two are the
dangerous kind: a successful response that is silently wrong.

- **Converting a transaction by sending `type` alone is a silent no-op.**
  `PUT /transactions/{id}` with `{transaction_journal_id, type:'transfer'}` on a
  withdrawal answers **200 OK** with the transaction unchanged — still a
  withdrawal, no error, no warning. Each type demands a different kind of
  account on the far side (withdrawal `asset→expense`, deposit `revenue→asset`,
  transfer `asset→asset`), so the counter-account has to change too. Anything
  that trusts the 200 reports success over an unchanged record, which is why
  `conversionApplied()` re-checks the returned type.

- **Omitting a split from a `PUT` DELETES it.** Converting one split of a
  two-split group by sending only that split left the group with one split and
  destroyed the other — silently, with a 200. The `transactions` array replaces
  the group. Every split must be sent; fields left off a split that IS sent are
  preserved, so each entry needs only its journal id, the new type and the
  accounts. Above one split Firefly also demands `group_title` or 422s with
  "A group title is mandatory when there is more than one transaction."

- **`link_to_bill` takes the subscription's NAME, and survives renames.**
  Posting the bill's id returns 422 "This value is invalid for the selected
  action", and so does any name that does not exist — which is why the rule
  builder renders a picker rather than a text box, since free text's only
  feedback would be a 422 after save. Renaming the subscription afterwards is
  **safe**: Firefly stores the id internally and rewrites the action's value to
  follow the rename. This was tested expecting the opposite, and a warning about
  renaming was written and then deleted — it would have been confidently wrong.

- **An inverted date range returns an empty result set, not an error.**
  `?start=` after `?end=` is trivially produced by editing a shared link, and
  Firefly answers it with zero matches, which reads as "you had no transactions
  then" rather than "that range is backwards". `resolveRangeFromParams` orders
  the pair.

### 18.3 Bugs found in our own code, by running it

- **A revoked token was classified `unreachable`.** `checkConnectionHealth`
  regex-matched the error MESSAGE, and the message a 401 throws is "Firefly III
  rejected that token" — containing neither "401" nor "unauthor". So every
  expired PAT was filed as unreachable and the banner sent the user to check a
  server that was answering perfectly. The thrown `FireflyRequestError` had
  carried `code: 'unauthorised'` the whole time; nothing read it.

- **The focus trap re-stole focus on every render.** `useFocusTrap` listed
  `onClose` in its dependency array, and every overlay is opened with
  `onClose={() => setOpen(false)}` — a new function identity each render. The
  effect therefore tore down and re-ran on EVERY render, and its first act is to
  move focus to the panel's first control. Any re-render inside an open overlay
  silently yanked focus off whatever the user was using. Dialog carried the same
  pattern inline and was immune only because every dialog in this app ends its
  action in a `redirect()`. Both now share one hook that installs per OPEN.

- **A stale session cookie caused an infinite redirect loop.** Reproduced at
  nineteen hops before Chrome gave up with ERR_TOO_MANY_REDIRECTS:
  `/dashboard → /sign-in` (the layout validates and rejects),
  `/sign-in → /` (middleware: a cookie exists, so "already signed in"),
  `/ → /dashboard`. `hasSession` in middleware is the PRESENCE of a cookie,
  never a valid session — the edge runtime cannot reach Postgres — so it was
  answering a question it has no way to answer. The decision moved to `/sign-in`,
  which can validate. Nothing about this was specific to deploying; a deploy is
  simply when many long-idle tabs reload at once, so that is when it is noticed.

- **The date-range button had no accessible name below `sm`.** Its visible
  label is `hidden sm:inline` and both icons are `aria-hidden`, so a screen
  reader announced "button" for the one control every figure on the page depends
  on. Found by driving the picker at 390px.

- **Tailwind v4 drops `max-sm` when stacked after an arbitrary `group-data`
  variant.** `group-data-[cards]:max-sm:block` compiles to a rule with NO media
  query, so the Table primitive's card mode applied at every width and desktop
  tables would have collapsed into stacks of cards. The class name reads exactly
  as intended. Caught by reading the generated CSS, never by reading the source.

### 18.5 The 0.9.0 pass — two silent wrongs, and a diagnosis corrected

- **A failed read rendered as a zero.** `fireflyGetSafe` swallows a failure and
  returns a fallback, so with the instance unreachable the DASHBOARD showed
  "Net worth €0", "Spent €0" and "No transactions yet" — telling someone their
  money is gone, in the typography of a real figure. §7a of docs/LEARNING.md
  had recorded this for `/budgets`; the dashboard still had it, and it matters
  more there because it is the page people open first. Every tile comes from
  one connection, so one failed read invalidates all of them: it renders the
  typed error now.

- **Bulk edit silently did nothing to split transactions.**
  `PUT {transactions:[{category_name}]}` with no `transaction_journal_id`
  applies on a single-split transaction and is a NO-OP on a split one —
  verified on 6.5.5: 200, both splits intact, nothing applied. So bulk-editing
  a category over a selection containing any split reported "Updated 12" and
  changed fewer, with no way to tell which. It reads each group and sends every
  split with its id now, at the cost of a GET per transaction. (It does not
  DELETE the other splits; that trap needs a journal id in the array, §18.2.)

- **The "Adding…" hang: cause found, and it was never the Sheet.** The panel's
  Server Action called `revalidatePath`, which makes Next append the re-rendered
  current route to the action's POST response. On /transactions the browser
  applied it — 192 DOM mutations, the new row appears. On /dashboard it applied
  31 and stopped: 200 in ~230ms, a clean server log, and the browser then
  aborted the response body, so the action's return value never arrived. The
  action no longer revalidates; the panel calls `router.refresh()` once the
  result has been applied.

  **Measuring mutations during the SUBMIT is what found it.** Every earlier
  measurement had been taken on OPEN, which showed nothing, because nothing was
  wrong then. Eight hypotheses had been wrong before it, and §18.4 recorded for
  two releases that the hang happened "only inside a Sheet" — which was never
  true, and was only disproved by running the same component on a second page.

### 18.4 What is deliberately not done

- **The dashboard quick-add's pending state can stick** — _resolved in 0.9.0,
  see §18.5; kept for the record of how it was misdiagnosed._ The diagnosis
  recorded here in 0.7.0 was WRONG. It said the hang reproduces "only inside a
  Sheet". 0.8.0 put the identical sheet, with the identical action, on
  /transactions, where it resolves in ~450ms at both 1400px and 390px while
  still hanging on /dashboard. So the Sheet is not the cause; something about
  the dashboard's own re-render is, and the Sheet is only a condition.

  Eight hypotheses have now been deployed and measured against the container,
  all negative: the action wrapper; revalidating the current route; the focus
  trap re-stealing focus (a real bug, fixed separately, hang unchanged); the
  service worker; the fetch patch in NavigationProgress; a server-side error; a
  scroll-lock layout shift (0px — this machine has overlay scrollbars); and a
  ResizeObserver render loop from the dashboard's charts (mutations stop after
  11). The list lives in `components/transactions/add-sheet.tsx`.

- **Two `sr-only` chart tables were left as raw markup.** A visually-hidden
  focusable scroll region is a tab stop that goes nowhere.

- **A measurement lesson worth more than the bug it came from.** Twice during
  the above, a fix was declared before it had been tested, and once "it resolves
  in dev and in a local production build" was reported as a finding. It was not:
  outside the compose network the app cannot reach `http://firefly:8080`, so the
  action failed validation and returned early. Two green runs, both measuring the
  error path. **Anything timed outside the container is timing a different
  program.**

## 19. E4-06 reconciliation — verification log

Firefly documents none of this. The spec carries `reconciliation` in the
`TransactionTypeProperty` enum and stops there — no endpoint, no field, no note.
Everything below was read out of Firefly's own PHP inside the running container
(`Http/Controllers/Account/ReconcileController`,
`Http/Controllers/Json/ReconcileController`,
`Repositories/Account/AccountRepository::getReconciliation`,
`Validation/Account/ReconciliationValidation`, `config/firefly.php`) and then
confirmed by posting real transactions against 6.5.5 and re-reading the balances.

### 19.1 What Firefly actually does

| Question                            | Answer, and how it was established                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Which accounts can be reconciled?   | **Asset only.** `expected_source_types` allows `reconciliation` between a Reconciliation account and an Asset account and no other pair; `getReconciliation()` throws `"%s is not an asset account"` for anything else. There is no liability reconciliation to build.                                                                                       |
| What is the opening balance?        | The balance at the **end of the day before** the range (`$start->subDay()->endOfDay()`). `GET /accounts/{id}?date=YYYY-MM-DD` answers with the balance at 23:59:59 on that date — measured: 47,460.57 at 2026-06-30, 50,646.51 at 2026-08-31.                                                                                                                |
| How is the difference computed?     | Firefly writes it as `(startBalance − endBalance) + clearedAmount + amount`, which rearranges to **`(opening + cleared) − statementClosing`**. `cleared` is signed from the account's point of view: `processJournal` adds the journal amount when the account is the source (negative in the collector) and negates it when the account is the destination. |
| Which way does a correction go?     | A **positive** difference means our books claim MORE than the statement, and the correction is `source = asset, destination = holding`, which LOWERS the balance. Measured both ways on account 104: 50,646.51 → 50,636.51 on a drain of 10.00, and back to 50,646.51 on the mirror.                                                                         |
| What does the correction look like? | `type: reconciliation`, dated the range end, description `Reconciliation (<from> to <to>)`, `reconciled: true` — the same shape Firefly's own `createReconciliation()` builds, so a correction written from here is indistinguishable from one written there.                                                                                                |

### 19.2 Three ways the API refuses to cooperate

- **Both account ids are mandatory on the correction.** `ReconciliationValidation`
  explicitly treats a null source (or destination) as valid so that
  `reconciliationSanityCheck()` can fill in the holding account. Both shapes are broken on
  6.5.5. Omitting the destination: `422 Internal exception: Created zero transaction
journals`. Omitting the source: `500 Attempt to read property "type" on null`, because
  the validator sets an empty `new Account()` as the source and the journal factory then
  reads `->accountType->type` off it. Passing both ids works first time.
- **The holding account cannot be created over the API.** `POST /accounts` validates
  `type` against `config('firefly.subTitlesByIdentifier')` —
  asset/expense/revenue/cash/liability/liabilities — so `reconciliation` returns "The
  selected type is invalid". It also returns "This account name is already in use" for a
  name that demonstrably is not; that is the uniqueness rule scoping itself by a type it
  could not resolve, and it is a red herring worth recognising rather than chasing.
  Firefly's own web UI creates the account lazily on the first reconciliation that needs
  one. **A client can use a holding account and can never make one.** The app therefore
  detects its absence (`GET /accounts?type=reconciliation`, matched on the generated name
  `"<account> reconciliation (<CUR>)"`) and says what to do once, instead of posting
  something it knows will 500.
- **Firefly's own reconcile screen widens the window by ±3 days** and then excludes those
  rows from the running total. Deliberately not copied: the extra rows are genuinely
  useful for a cheque that cleared late, and the arithmetic around them in Firefly's own
  JS is confusing enough that "the range means the range" is the more defensible answer.
  Widening the date range does the same job without a second set of rules.

### 19.3 A shipped defect this found, which destroyed data

`PUT /transactions/{id}` whose `transactions` array **omits** a split deletes that split.
This was already recorded for bulk edit (§18.2), but `setReconciledAction` had been
sending a single-split payload since E5-15. Ticking "Reconciled" on one line of a split
transaction silently deleted its siblings. Measured directly: a two-leg group worth 10.00
and 20.00, PUT with only the 20.00 leg's `transaction_journal_id`, answered 200 and came
back holding one leg with the 10.00 one gone. Fixed by reading the group and resending
every split. **Any write that touches one split must resend all of them** — and note that
the rows on a reconcile screen only cover legs that touch the account being reconciled, so
even they are not a safe basis for the payload; `planReconciledWrites` returns intent and
the action applies it over what Firefly actually holds.

### 19.4 Bugs in our own code, caught by measuring

- **The sticky bar was 379px of a 780px phone screen** — half the viewport, permanently,
  over the list it exists to help you read. Found by measuring the bar's rect at 390×780,
  not by looking at a desktop screenshot. Moving the correction card into normal flow took
  it to 65px.
- **Un-reconciling reported itself as reconciling.** Unticking a month and saving answered
  "Reconciled 12 transactions" for a submit that did the exact opposite. The write was
  correct and the sentence describing it was not, which on a page about making the books
  true is the wrong place to be loose. `countChanges` now splits the two directions and
  both the button and the banner name what will actually happen.
- **The page would have rendered a dead Firefly as a full-period difference.**
  `getAccountTransactions` is `fireflyGetSafe`, which answers `{data: []}` on failure. On
  a list that reads as "no transactions"; here it would read as an opening balance, a
  difference the size of the whole statement, and a button offering to write that
  difference into the ledger — the dashboard-zeros defect with a money write on the end of
  it. The reconciliation reads throw, and the page shows the failure as a failure.
- **The action re-checked the arithmetic against a cached copy of the same data.** Reads
  are cached for 30s (transactions) and 60s (accounts), so re-deriving the difference
  server-side would have reproduced exactly the staleness that re-deriving it exists to
  catch — including a transaction the user just edited in Firefly's own UI in the other
  tab. The action's reads are `noCache`, and so is the holding-account lookup, whose
  answer decides what advice the page gives.
- **A statement figure is pasted from a bank, and `toDecimal` answers 0 for anything it
  cannot read.** 0 is a plausible balance, so a pasted `1.234,56` would have become a
  €1,234.56 difference and then a correction for money that never moved.
  `parseStatementInput` resolves separators by position rather than locale and refuses
  what it cannot read, with 23 cases pinned in tests.

## 20. E11-09 rule expressions — verification log

Firefly's rule actions have a macro language. The OpenAPI spec mentions it
nowhere; the only way to find it is to read `Models/RuleAction.php`. Everything
below was read out of the container's PHP and then confirmed by writing rules on
a live 6.5.5 instance, creating transactions that matched them, and reading back
what got written.

### 20.1 How it works

|              |                                                                                                                                                                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Trigger      | An action value where `str_starts_with($v, '=') && strlen($v) > 1`. Triggers are never evaluated — `RuleAction::getValue()` is the only caller.                                                                                                                                                                    |
| Engine       | Symfony ExpressionLanguage, via `CustomExpressionLanguage`.                                                                                                                                                                                                                                                        |
| Functions    | `min`, `max`, `substr`, `strlen`, `strpos`. **That is the complete list** — `registerFunctions()` overrides Symfony's and never calls the parent, so `strtolower`, `str_replace`, `date` and everything else are absent. `constant()` resolves but is deliberately neutered by `ActionExpressionLanguageProvider`. |
| Variables    | The 40 names whitelisted in `ActionExpression::$NAMES`.                                                                                                                                                                                                                                                            |
| Validation   | `IsValidActionExpression` lints on save and returns a precise 422: _"Variable \"nonexistent_field\" is not valid around position 1"_. A bad expression cannot be stored.                                                                                                                                           |
| Feature flag | `firefly.feature_flags.expression_engine`, hard-coded `true` in 6.5.5.                                                                                                                                                                                                                                             |

### 20.2 The escape, which is the trap

A value beginning with `\=` is a literal, and `getValue()` returns
`substr($value, 1)` — so Firefly writes the rest of it verbatim **including the
equals sign**. An action stored as `\='Bill for ' ~ substr(date, 0, 7)` sets the
description to the string `='Bill for ' ~ substr(date, 0, 7)`, which is
indistinguishable from an expression that silently failed to run. Confirmed by
storing exactly that and reading the transaction back.

It matters because Firefly puts the prefix there itself.
`upgrade:600-rule-actions` walks every rule action on upgrade and rewrites any
value starting with `=` to `\=`, so that pre-expression-engine rules keep their
old literal behaviour. A rule written before an instance moved onto the engine
therefore arrives on the other side escaped, still looking correct in every UI
that renders its value. The builder detects the prefix, explains it and offers
one click to undo it.

### 20.3 Three field values that are not what their names suggest

Read off a real withdrawal by setting the description to each field in turn:

- **`amount` is signed and carried to twelve places** — `-12.500000000000`, not
  `12.50`. Anyone writing `=amount` into a description gets that.
- **`date` is a datetime** — `2026-08-14 00:00:00`. Hence `substr(date, 0, 7)`
  for the month and `0, 10` for the day.
- **`transaction_type_type` is capitalised** — `Withdrawal`, not `withdrawal`.

And one that is worse than surprising: **`tags` is an array, and touching it in
an expression throws `Array to string conversion`, which fails the whole
transaction with a 500** — not just the rule, the write. `POST /transactions`
was rejected outright. The builder refuses to preview it and says so in the
field list.

### 20.4 The preview, and why it refuses

`previewExpression` implements the part of the grammar people use — literals,
field names, `~`, arithmetic and the five functions — and returns a REASON
instead of a value for anything else. A preview that is confidently wrong about
what a rule will do to a ledger is worse than no preview, so a ternary, a
`matches`, or a comparison all come back as "no preview, Firefly will check it
when you save" rather than an approximation.

Its answers were checked against Firefly rather than reasoned out: fourteen
expressions were written into a real rule in turn, a matching transaction
created for each, and the description read back. All fourteen matched. The two
worth recording because the obvious assumption is wrong both times:

- `substr(date, 0, -9)` is `2026-08-14` — a negative length counts back from the
  end, PHP-style.
- `'' ~ 1 + 2` is `3`, not `12`. `~` binds LOOSER than `+`, which is the opposite
  of reading it left to right.

## 21. 0.10.0 – 0.11.8 — admin, PDF, budget currencies, mobile overlays

Released 2026-09-23 to 2026-09-30. Most of it was fixes and additions outside
the §8 backlog. The only checkbox it touched is the PDF half of E14-11, already
noted on that item. The per-release detail is in `CHANGELOG.md`.

### 21.1 What shipped

| Release       | Change                                                                                                    | Backlog             |
| ------------- | --------------------------------------------------------------------------------------------------------- | ------------------- |
| 0.10.0        | Transaction list chrome cut from five bands to two. Filters/Views/Export menus, pagination top and bottom | E5 polish           |
| 0.10.1        | Firefly Studio administrator role, `/admin` (Users, Overview, Activity), `pnpm user:admin`                | new — not in §8     |
| 0.11.0        | Admin user list stops clipping its row menu. Popover flips above its trigger when it doesn't fit below    | E21-11 (responsive) |
| 0.11.1        | PDF beside CSV on every export. The transactions PDF is a statement with running balance                  | E14-11, E5-16       |
| 0.11.2–0.11.4 | Budgets: per-currency limit matching, then real conversion to primary currency (`lib/budget-currency.ts`) | E6 correctness      |
| 0.11.3        | Minor/patch dependency bumps. Sentry 11 and build-push-action 7 deferred                                  | —                   |
| 0.11.5        | Inactive accounts hidden from the dashboard widget and the add sheet. Accounts search usable on mobile    | E3, E21-11          |
| 0.11.6–0.11.8 | Dropdown `collisionPadding`. Popover clamps itself into the viewport by measuring                         | E21-11              |

The administrator role is separate from E20. E20 administers the connected
**Firefly** instance through its API. The 0.10.1 role administers **this
deployment's** accounts and never grants access to anyone's ledger.

### 21.2 Bugs found in our own code

- **A horizontal scroll container is also a vertical one.** `overflow-x-auto`
  on the admin table clipped the last row's menu to 4px of 115px. This is the
  same CSS rule as LEARNING.md §5 rule 7.
- **The first budget-currency fix hid money instead of converting it.** 0.11.2
  skipped a spent entry whose currency had no matching limit, so USD spending
  against a BDT budget disappeared. 0.11.4 converts it at Firefly's own rates
  and discloses the conversion.
- **Centring a popover on its wrapper centres it on the wrong box.** 0.11.7's
  `left-1/2 -translate-x-1/2` fallback was relative to a narrow wrapper, not the
  viewport. 0.11.8 measures the rendered panel and shifts it by pixels.
- **The audit label map had drifted from the events recorded.** It named three
  events nothing writes and missed eleven that fire. A test now pins the two
  lists together.

### 21.3 Not covered by a gate

`check:responsive` measures page-level horizontal overflow with every overlay
closed. An off-screen popover or menu only exists once it is opened, and the app
shell's `overflow-x-clip` would hide its overflow anyway. So the gate did not
catch the 0.11.x overlay bugs and won't catch a regression. It needs a step that
opens each overlay and asserts its bounding box against the viewport.

## 22. 0.12.0 — the product P1s

Released 2026-09-30. Closes E1-14, E2-19, E2-20, E3-12, E4-07, E9-05 and
E14-15; the backlog stands at 187 of 228. Each item's note in §8 says what
shipped and what was cut. This section records what the live instance taught
us, because all of it contradicts the spec or an obvious assumption.

### 22.1 API behaviours found by making real calls

- **`object_group_title` has three states.** A title assigns the group,
  creating it if no group has that title. `""` and `null` both clear the
  assignment. Omitting the field keeps it. The forms' `compact()` drops empty
  strings, so it had to be bypassed for this field, or clearing the field
  would silently do nothing.
- **`PUT` is partial.** `BillUpdate` marks `name` required, but a PUT carrying
  only `object_group_title` answers 200. The generated validator therefore
  checks types, not presence, on a PUT.
- **A bill's `notes` cannot be cleared.** Both `""` and `null` answer 422
  "must be at least 1 characters".
- **Tags are not a partition of spending.** Over 2026 to date, tagged plus
  untagged spending came to 28,682.30 against total spending of 26,642.01,
  because one transaction can carry several tags. Every other breakdown
  (category, budget, subscription, payee, asset account; income by category,
  source and asset account) sums to the total to the cent, in four ranges.
- **`/summary/basic` sends `monetary_value` as a string**, not the number
  `BasicSummaryEntry` declares.
- **Firefly never books interest on a liability.** The dev mortgage's
  `current_balance` is exactly the opening balance minus the payments
  (−184,000.00 + 36 × 742.18 = −157,281.52) at 3.4 % a year. So the
  amortisation view projects forward from today and says so, rather than
  pretending to reconstruct a history Firefly does not have.

### 22.2 Bugs found in our own code

- **Object groups had no cache tag.** Writes to `/object-groups` invalidated
  nothing, so a new group stayed off the list for a full TTL, and a group
  rename left every member showing the old title.
- **The object-groups list linked to a page that did not exist.** Every row
  went to `/object-groups/{id}`, which 404'd. It exists now.

### 22.3 Not covered by a gate

`check:reconcile` needs a live instance, so it is on-demand like `check:a11y`.
The dashboard's drag-and-drop is checked by hand; the pure layout operations
underneath it (`lib/dashboard-layout.ts`) are unit-tested, and so is every
move the arrow buttons make.
