<div align="center">

<img src="app/icon.svg" alt="" width="80" height="80">

# Firefly Studio

**A modern web client for [Firefly III](https://firefly-iii.org)** — a real dashboard,
first-class reporting, fast transaction entry, and near-complete coverage of the
Firefly III REST API.

[![Release](https://img.shields.io/github/v/release/jituboss/firefly-studio?label=release&color=1e61c5)](https://github.com/jituboss/firefly-studio/releases)
[![Build](https://github.com/jituboss/firefly-studio/actions/workflows/release.yml/badge.svg)](https://github.com/jituboss/firefly-studio/actions/workflows/release.yml)
[![Docker](https://img.shields.io/docker/pulls/jituboss/firefly-studio?color=1e61c5)](https://hub.docker.com/r/jituboss/firefly-studio)
[![Licence](https://img.shields.io/badge/licence-AGPL--3.0-1e61c5)](LICENSE)

</div>

---

Firefly Studio is **not a fork**. Firefly III remains the system of record; this is a
presentation and workflow layer with its own identity system, so you sign in here and
attach your own Firefly instance with a Personal Access Token. Your ledger never moves,
and you can keep using Firefly III's own UI alongside it.

> **Status: stable (1.x).** Money management, reporting and automation work against your
> own instance, and releases are published as signed-off container images. It has had
> [security self-reviews](docs/SECURITY_REVIEW.md) but no independent audit — see
> [Security](#security). The interface is English-only.

## Try it

**[fs.rezaur.xyz](https://fs.rezaur.xyz)** — sign in with:

|          |                 |
| -------- | --------------- |
| Email    | `me@rezaur.xyz` |
| Password | `demo1234`      |

Three years of invented transactions across current, savings, credit-card and
mortgage accounts, with budgets, subscriptions, piggy banks and tagged
holidays — enough for the reports and the net-worth chart to have something to
say. **Change whatever you like**: the account is shared, everything in it is
fictional, and it is rebuilt on a schedule.

A demo account cannot manage connections, use the danger zone, change its own
credentials or delete itself — `lib/demo.ts` lists exactly what it refuses and
why, which is what makes publishing that password safe. Everything else,
including creating and editing transactions, works normally.

<details>
<summary>Running your own demo</summary>

Point it at a **throwaway** Firefly III instance — the seed destroys and
rebuilds that ledger.

**On a deployed container** (TrueNAS, compose, anywhere the image runs). The
tools ship prebuilt, because the image has no package manager and runs as a
user that cannot write to `/app` — `pnpm` cannot even bootstrap itself in
there. Use `node`, not `pnpm`:

```bash
docker compose exec \
  -e FIREFLY_URL=http://firefly:8080 \
  -e FIREFLY_PAT=<token> \
  -e DEMO_CURRENCY=EUR \
  app node dist/demo-seed.cjs --reset

docker compose exec -e FIREFLY_URL=http://firefly:8080 -e FIREFLY_PAT=<token> \
  app node dist/demo-account.cjs
```

`DATABASE_URL` and `APP_ENCRYPTION_KEY` are already in the container's
environment, so the account step needs nothing else.

**From a checkout**, when you can reach both Firefly and Postgres:

```bash
export FIREFLY_URL=http://firefly:8080        # as the APP will reach it
export FIREFLY_PROBE_URL=http://127.0.0.1:8080 # as YOU reach it, if different
export FIREFLY_PAT=<token>
pnpm demo:seed --reset
pnpm demo:account
```

Then set `DEMO_EMAIL` and `DEMO_PASSWORD` on the app and the sign-in page
offers "Try the demo". Without them the demo does not exist.

`DEMO_CURRENCY` also sets the instance's primary currency and scales the
amounts, so a BDT demo reads like a BDT salary rather than a converted euro
one — and the dashboard finds its figures, which are keyed by that currency.

</details>

## Features

- **Dashboard** — net worth, income, spending and balance with period-over-period deltas, net-worth chart, top categories, upcoming bills, savings goals, budget pacing; reorder or hide any widget, or start from a preset
- **Transactions** — virtualised grid, filters, operator-aware search, saved views, full create/edit/split/duplicate/delete, bulk edit, quick add, CSV export, attachments, transaction links; scheduled payments are matched to the real payment instead of being recorded twice
- **Accounts** — grouped list, per-account detail with balance history and money in/out, statement reconciliation with a running difference and an optional correcting entry, and a payoff schedule for loans and mortgages
- **Budgets, categories, subscriptions, piggy banks** — full CRUD, budget limits, spending pace, annualised cost, savings progress, object groups assignable from each form
- **Reports** — net worth, income vs expense, categories, budgets, accounts, tags, subscriptions, a cash-flow Sankey, and a custom report builder; CSV and PDF export; a ⌘K palette that searches every page, action and transaction
- **Automation** — rule groups with a visual builder, a dry run and Firefly's expression macros with a live preview, recurring transactions with a forecast and manual trigger, tags with a cloud view and bulk tagging
- **Export** — download any of the nine Firefly datasets (transactions, accounts, subscriptions, budgets, categories, piggy banks, recurring, rules, tags) as CSV, with a date range for transactions
- **Currencies** — enable/disable, set the primary currency, manage exchange rates
- **Attachments** — upload, drag/drop/paste, camera capture, lightbox preview, and a manager for everything stored
- **A front door** — the sign-in page doubles as the landing page: it explains what this is to a first-time visitor without making a returning one scroll past it
- **Accounts & auth** — sign-up, email verification, password reset, database-backed sessions, passkeys, TOTP two-factor with recovery codes, active-session management, audit trail, account deletion
- **Connections** — guided onboarding that probes your instance and ends with a short, resumable tour, several instances per account with a switcher, background health checks, and an optional managed instance users can be provisioned onto
- **Settings & admin** — Firefly preferences, an About/diagnostics panel, owner-gated user, user-group and instance-configuration management, and a danger zone behind step-up re-auth
- **Notifications** — bills, budgets, balances and sign-ins in an inbox, by email, and by [push](docs/PUSH.md) if you connect Firebase
- **Operations** — multi-stage non-root image, migrations on boot, health and readiness endpoints, Redis-backed response cache, opt-in Sentry error reporting
- **Phone-first navigation** — a bottom bar with Home, two tabs you choose, a one-tap Add that can repeat a recent entry, and More for everything else
- **Installable** — web manifest and service worker, an offline page, and a cache that deliberately holds no financial data
- **Accessible** — an axe-core gate over every main route in both themes with zero violations, a text alternative for every chart, and a typed error state for every kind of failure

**Not offered:** translations (the interface is English-only), and OAuth sign-in — you
sign in with a password, passkey or two-factor code, and connect Firefly with a Personal
Access Token. Scheduled reports are emailed as a link, not a PDF. Firefly III does not
send `ETag` headers, so responses are cached by this app instead.

## Quick start

### Run the published image

Released versions are on Docker Hub as
[`jituboss/firefly-studio`](https://hub.docker.com/r/jituboss/firefly-studio); `latest`
tracks the newest stable tag.

```yaml
services:
  app:
    image: jituboss/firefly-studio:latest
    ports: ['3000:3000']
    environment:
      APP_URL: http://localhost:3000
      DATABASE_URL: postgresql://firefly_studio:CHANGE_ME@postgres:5432/firefly_studio
      REDIS_URL: redis://redis:6379
      APP_ENCRYPTION_KEY: # 32 random bytes, base64 — see below
      AUTH_SECRET: # 32 random bytes, base64 — see below
      RUN_MIGRATIONS_ON_BOOT: 'true'
    depends_on: [postgres, redis]

  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: firefly_studio
      POSTGRES_PASSWORD: CHANGE_ME
      POSTGRES_DB: firefly_studio
    volumes:
      - pgdata:/var/lib/postgresql/data
      # The schema needs citext and pgcrypto; this creates them on first boot.
      - ./init-db.sql:/docker-entrypoint-initdb.d/init-db.sql:ro

  redis:
    image: redis:7-alpine

volumes:
  pgdata:
```

Copy [`docker/init-db.sql`](docker/init-db.sql) next to that file. Generate the two
secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

[deploy/truenas/](deploy/truenas/) is a complete worked deployment — Firefly Studio,
Firefly III, Postgres and Redis in one file — along with the traps that cost time the
first time.

### Run from source

```bash
corepack enable pnpm
pnpm install
cp .env.example .env

# The two required secrets
node -e "console.log('APP_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64'))" >> .env
node -e "console.log('AUTH_SECRET=' + require('crypto').randomBytes(32).toString('base64'))" >> .env

docker compose up -d postgres redis
pnpm db:migrate
pnpm dev                       # http://localhost:3000
```

Or build and run the whole stack in Docker with `docker compose --profile app up --build`.

### Connect a Firefly instance

You need a Firefly III instance and a Personal Access Token from **Options → Profile →
OAuth** in it. To develop against a throwaway one:

```bash
docker compose --profile firefly up -d    # http://localhost:8080
pnpm firefly:seed                         # realistic multi-account data
```

**No mail provider is configured by default.** Verification and reset links are printed
to the server log, which is enough to finish sign-up while evaluating. See
[Mail](#mail) for real delivery.

### Administrators

**The first account to register becomes the administrator.** It gets an **Admin** section
in the sidebar: every account on the deployment, what the instance is running, and the
security trail for all of it. Nobody's ledger is visible there — Firefly III holds the
financial records, and this app only ever reaches them with the account holder's own
token.

On an instance that already had accounts before this feature existed, the upgrade
promotes the oldest one. Grant and revoke the role from the Users tab, or from a shell
when there is nobody left who can open the page:

```bash
# in a running container
docker compose exec app node dist/user-admin.cjs --list
docker compose exec app node dist/user-admin.cjs grant you@example.com
docker compose exec app node dist/user-admin.cjs revoke someone@example.com

# from a source checkout
pnpm user:admin grant you@example.com
```

It refuses to remove the last administrator unless you pass `--force`, and it will not
promote the shared demo account at all.

## Configuration

Everything is environment variables; [`.env.example`](.env.example) documents all of
them. The ones worth knowing:

| Variable                         | Default     | What it does                                                  |
| -------------------------------- | ----------- | ------------------------------------------------------------- |
| `APP_ENCRYPTION_KEY`             | —           | **Required.** Decrypts every stored Firefly token.            |
| `APP_ENCRYPTION_KEY_PREVIOUS`    | —           | Old key, only while [rotating](docs/KEY_ROTATION.md).         |
| `AUTH_SECRET`                    | —           | **Required.** Signs the two-factor step.                      |
| `DATABASE_URL`                   | —           | **Required.** Postgres connection string.                     |
| `REDIS_URL`                      | unset       | Response cache. Falls back to an in-process map.              |
| `FIREFLY_ALLOW_PRIVATE_NETWORKS` | `false`     | Allow LAN/loopback Firefly URLs. See [Security](#security).   |
| `MAIL_TRANSPORT`                 | `console`   | `console`, `smtp` or `resend`.                                |
| `PASSWORD_BREACH_CHECK`          | `false`     | Check new passwords against Have I Been Pwned.                |
| `CRON_SECRET`                    | unset       | Enables `GET /api/cron/health`; the endpoint 404s without it. |
| `SENTRY_DSN`                     | unset       | Error reporting. Unset sends no telemetry anywhere.           |
| `SCHEDULER`                      | `inprocess` | Notification checks: `inprocess`, `external` (cron) or `off`. |
| `ACCESS_LOG_TRUST_PROXY`         | `false`     | Believe `X-Forwarded-For`. Only behind a proxy that sets it.  |
| `FIREBASE_*`                     | unset       | Push notifications. See [docs/PUSH.md](docs/PUSH.md).         |
| `OTEL_EXPORTER_OTLP_ENDPOINT`    | unset       | Send traces to your collector. Unset sends nothing.           |
| `MANAGED_FIREFLY_URL`            | unset       | Offer a managed instance during onboarding. See below.        |

### Mail

Console is the default so evaluation needs no mail provider. For real delivery set
`MAIL_TRANSPORT=smtp` with `SMTP_URL` (or `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/
`SMTP_PASSWORD`), or `MAIL_TRANSPORT=resend` with `RESEND_API_KEY`. A transport that is
selected but not configured fails at boot rather than silently swallowing every message.

To exercise the real SMTP path locally without owning a mail provider:

```bash
docker compose --profile mail up -d mailpit    # catches everything; UI on :8025
MAIL_TRANSPORT=smtp SMTP_HOST=mailpit SMTP_PORT=1025 \
  docker compose --profile app up -d --build app
```

### A managed Firefly instance

Onboarding normally asks for a URL and a Personal Access Token. If you run Firefly III
yourself alongside this app, setting `MANAGED_FIREFLY_URL`, `MANAGED_FIREFLY_ADMIN_EMAIL`
and `MANAGED_FIREFLY_ADMIN_PASSWORD` adds a second path: the app registers the user on
that instance and mints their token for them, so they never see a token at all.
`MANAGED_FIREFLY_LABEL` names it in the UI, and the instance must have single-user mode
turned **off**.

This drives Firefly's own registration pages, because its API cannot set a user's
password or issue a token on their behalf — so re-verify it after a Firefly upgrade.
`server/managed-firefly` explains the constraint in full.

## Architecture

```
┌─────────────┐   session cookie   ┌──────────────────────┐   Bearer PAT   ┌──────────────┐
│   Browser   │ ─────────────────► │  Next.js + Postgres  │ ─────────────► │ Firefly III  │
│  (no PAT)   │ ◄───────────────── │                      │ ◄───────────── │  instance    │
└─────────────┘    JSON / RSC      └──────────────────────┘    api/v1/*    └──────────────┘
                                      PAT encrypted at rest
```

Next.js 15 (App Router, React 19, TypeScript strict), Tailwind v4, PostgreSQL via
Drizzle, Redis, Recharts. Reads happen in Server Components; writes go through Server
Actions or a guarded proxy route. The app has its own identity system, separate from the
Firefly connection — [ADR-0001](docs/adr/0001-two-tier-identity.md) explains why.

## Security

**The Personal Access Token never reaches the browser.** Every Firefly call is proxied
server-side, and the token is sealed with AES-256-GCM at rest
([ADR-0002](docs/adr/0002-proxy-all-firefly-traffic.md)). The proxy allows only paths
present in the vendored OpenAPI spec, and destructive operations sit behind step-up
re-authentication.

Three things to get right before exposing this:

- **Set `FIREFLY_ALLOW_PRIVATE_NETWORKS=false` on anything internet-facing.** The Firefly
  base URL is supplied by the user, which makes SSRF the primary risk in this design;
  [docs/SECURITY.md](docs/SECURITY.md) describes the guard.
- **Back up `APP_ENCRYPTION_KEY` separately from your database.** It decrypts every stored
  token. Losing it means every user re-enters theirs. It can be
  [rotated](docs/KEY_ROTATION.md) without anyone reconnecting.

- **Set `ACCESS_LOG_TRUST_PROXY=true` only behind a reverse proxy** that overwrites
  `X-Forwarded-For`; otherwise sign-in alerts show the proxy's address, or a visitor can
  choose the address that is recorded.

The [security reviews](docs/SECURITY_REVIEW.md) (1.0, re-checked in 1.2.2) were
self-reviews, not independent audits; they list what was fixed and the gaps that remain.
[docs/SECURITY.md](docs/SECURITY.md) says what is in scope and how to report something
privately.

## Documentation

**Running it**

|                                              |                                                        |
| -------------------------------------------- | ------------------------------------------------------ |
| [docs/user/](docs/user/README.md)            | Install, configure, first sign-in, troubleshooting     |
| [deploy/truenas/](deploy/truenas/)           | A complete single-file deployment, and the traps in it |
| [docs/DEPLOY.md](docs/DEPLOY.md)             | Coolify, Railway and Vercel templates                  |
| [docs/BACKUP.md](docs/BACKUP.md)             | Backup and restore                                     |
| [docs/ROLLBACK.md](docs/ROLLBACK.md)         | Upgrades, migrations and rolling back                  |
| [docs/KEY_ROTATION.md](docs/KEY_ROTATION.md) | Changing the encryption key                            |
| [docs/PUSH.md](docs/PUSH.md)                 | Push notifications and the notification scheduler      |
| [docs/LOADTEST.md](docs/LOADTEST.md)         | The load test and its latest result                    |
| [docs/SECURITY.md](docs/SECURITY.md)         | What is in scope and how to report something privately |
| [CHANGELOG.md](CHANGELOG.md)                 | What changed, by version                               |

**Working on it**

|                                              |                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------- |
| [CONTRIBUTING.md](CONTRIBUTING.md)           | Setup, and the four lint-enforced rules                                   |
| [docs/LEARNING.md](docs/LEARNING.md)         | Start here if you are picking this project up — the "why" and the gotchas |
| [docs/adr/](docs/adr/)                       | Architecture decision records                                             |
| [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) | Plan, API coverage, backlog and the verification logs behind each feature |
| [docs/TESTING.md](docs/TESTING.md)           | Unit, contract, end-to-end and visual tests                               |
| [docs/RELEASING.md](docs/RELEASING.md)       | Cutting and publishing a release                                          |
| [spec/README.md](spec/README.md)             | How the vendored Firefly API spec is maintained                           |

## Development

```bash
pnpm dev              # dev server
pnpm test             # unit tests
pnpm test:e2e         # journeys against a running stack (docs/TESTING.md)
pnpm lint             # includes the four enforced rules
pnpm typecheck
pnpm build
pnpm check:bundle     # per-route gzipped JS against a committed budget
pnpm check:a11y       # axe-core over every main route, light and dark
pnpm storybook        # the design-system primitives (Node 22.12+)
pnpm check:responsive # horizontal-overflow check at 4 widths (needs a session cookie)
pnpm audit            # dependency advisories at moderate and above
                      # load test: docs/LOADTEST.md
```

The full gate, which is what CI runs:

```bash
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Four rules are enforced by lint rather than by convention — money stays a string until
rendered, dates are parsed in the user's timezone, the PAT never reaches the browser, and
the API spec is vendored. Each exists because of a specific bug.
[CONTRIBUTING.md](CONTRIBUTING.md) explains them, and is worth reading before a first
pull request.

## Licence

[GNU Affero General Public License v3.0 or later](LICENSE).

AGPL matches Firefly III's own licence. The practical consequence: if you modify Firefly
Studio and let other people use it over a network, you have to offer them the source of
your modified version — running it as a service counts as distribution under AGPL §13.
Using it unmodified, for yourself or inside your organisation, carries no such
obligation.

Firefly III is a separate project, also AGPLv3; this client only consumes its REST API
and is not affiliated with or endorsed by it.
