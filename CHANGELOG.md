# Changelog

Notable changes to Firefly Studio. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[semantic versioning](https://semver.org/), with `-alpha.N` / `-beta.N` /
`-rc.N` suffixes for prereleases.

Each released version is published to Docker Hub as
[`jituboss/firefly-studio`](https://hub.docker.com/r/jituboss/firefly-studio).

## [1.4.3] - 2027-01-01

Dependency updates. No database migration and no new settings.

### Changed

- Firefly III image in the compose files: 6.7.23 → 6.7.24.
- Dev-tooling patch updates (Storybook's Vite plugin, Vite).
- `nodemailer` 10 → 11 (SMTP mail). Studio's calls are unchanged and were
  exercised against the new version.

### Not included

- TypeScript 7 and `@opentelemetry/resources` 3 were tested and left out: ESLint
  does not run under TypeScript 7 yet, and `@vercel/otel` still requires
  resources below 3.

## [1.4.2] - 2027-01-01

### Added

- Bulk edit on Transactions can now set the **payee**. Pick "Payee" in the field
  list, choose or type an account, and confirm. Withdrawals get the new
  destination and deposits the new source; transfers and reconciliations are
  skipped and counted, because renaming their other side would move money
  between your own accounts. Like category changes, a corrected payee teaches
  Capture a payee rule.

## [1.4.1] - 2027-01-01

### Fixed

- Transactions and the dashboard's recent list no longer show "Nothing recorded"
  for a period that has transactions. Firefly's dated list endpoint
  (`/v1/transactions?start=&end=`) was answering an empty page for any range
  while its search endpoint returned the data (December 2026: 168 transactions
  by search, none by list). An empty first page for a dated range is now re-read
  through search, clipped back to the requested dates, so last month and last
  year show again. The Agents API `list` tool uses the same fallback.

### Changed

- Patched `glob`, `minimatch`, `js-yaml` and one helper (transitive, via Sentry and
  ESLint) to clear four advisories published on 1 January. No code or setting
  changes.

## [1.4.0] - 2026-12-30

### Fixed

- Accounts page: when some accounts have a colour, the colour dot no longer
  pushes the name to the right of the detail line or the "Off net worth" badge.
  The dot now has its own column, so name, badges and details share one left
  edge.

## [1.3.7] - 2026-12-26

Routine library updates. No database migration and no new settings.

### Changed

- Patch updates to the telemetry and table libraries.
- One version override is written as `<0.25.0` instead of `<=0.24.2`, which
  GitHub's dependency graph appears not to read.

## [1.3.6] - 2026-12-26

Routine library updates. No database migration and no new settings.

### Changed

- Minor updates to the error reporting, table, data and icon libraries and to
  the build and test tools.

## [1.3.5] - 2026-12-26

Repository housekeeping. Nothing in the app behaves differently; no database
migration and no new settings.

### Security

- The four code scanning findings that are not real faults are now dismissed by
  a comment at each line that says why.
- Dependabot may again update `uuid`, `glob`, `minimatch` and `esbuild`.
- The dependency audit also runs when a change to the packages reaches `main`.

## [1.3.4] - 2026-12-26

Security fixes. No database migration and no new settings. 1.3.3 was tagged but
not published, so this release also carries its move to Firefly III 6.7.23.

### Security

- `esbuild`, `uuid` and `minimatch` move to patched versions, and the dependency
  audit no longer ignores any advisory.
- Two-factor recovery codes are drawn without a bias towards some characters.
  Existing codes keep working.
- Account colours and import overrides treat every id and name as plain data.
- The service worker ignores messages from another origin.

## [1.3.3] - 2026-12-26

A newer bundled Firefly III. No database migration and no new settings.

### Changed

- The bundled and TrueNAS example stacks move to Firefly III 6.7.23.

## [1.3.2] - 2026-12-26

Year in review: the download card works, and the page says more. No database
migration and no new settings.

### Fixed

- **"Download a card" did nothing in Firefox and Safari.** The link was not in
  the page when it was clicked and the file URL was released straight away. It
  also produced an SVG, which phones cannot save to the gallery or share. The
  card is now a PNG, and a failure shows a message instead of nothing.

### Security

- `es-toolkit` (used by the charts) moves to 1.54.0, which fixes a code-injection
  advisory in its `template` helper. The project's pinned pnpm moves to 12.31.0.

### Added

- A **Share** button on the card where the browser can share image files
  (phones and tablets).
- Year in review has a headline "You kept…" card with a savings-rate bar, the
  average and priciest month, a month-by-month income and spending chart (drawn without a chart library, so
  the page stays light), and a
  share bar on each of the top categories and payees.
- The card now has a spending-by-month strip, shown only when "Include
  amounts" is ticked.

## [1.3.1] - 2026-12-21

Security and dependency updates. No database migration and no new settings.

### Security

- **npm is no longer in the published image.** The app never used it, but it
  arrived with the Node base image and carried a copy of `tar` with 22
  high-severity advisories.
- The bundled Firefly III moves from 6.7.17 to 6.7.21. 6.7.18 fixes a rule engine
  flaw that could lead to system access, and problems in user registration;
  6.7.21 fixes a preference filter. **If you run your own Firefly III, upgrade it
  too:** updating Firefly Studio does not change the version you run.
- The CodeQL scan moves to v4 of its GitHub Action.

### Changed

- Updated Next.js to 15.5.31, Sentry, Firebase, ioredis, nodemailer, the
  dropdown menu and other libraries to their latest minor or patch release.

## [1.3.0] - 2026-12-21

No database migration and no new settings.

### Added

- **A layout for the iPhone Duo, folded.** Installed to the Home Screen, the app
  used to draw underneath the clock and battery strip at the side, which covered
  the notification bell and the header buttons. Everything now stays clear of the
  strip, and the bottom bar moves into it, below the clock, so a short screen
  keeps its full height for content. Your two chosen tabs are kept.
- **A layout for the inner display, unfolded.** An always-visible icon rail in
  place of the menu button, four summary tiles in a row, and a two-column
  dashboard in landscape with the gap on the fold. Other foldables of a similar
  size get it too.
- Folding or unfolding keeps an open panel and whatever was typed in it.
- `pnpm check:responsive` covers the Duo's four screens and fails if a control or
  an amount is under the strip.

### Changed

- On any iPhone held sideways, pages keep clear of the camera area.

### Fixed

- The date-range menu no longer runs off the bottom of a short screen.

### Security

- `semver` 6.3.2 and 7.8.6, which fix a slow-pattern advisory
  (GHSA-rfgr-cjwv-66j6) in two indirect dependencies.

## [1.2.4] - 2026-12-15

### Changed

- `terser` 5.51.4, which fixes the source-map leak advisory; its entry in the
  accepted-advisories list is removed, so the audit is stricter by one.
- Dependabot no longer retries `uuid`, `glob`, `minimatch` and `esbuild`:
  they are held back by `exceljs`, `drizzle-kit`, eslint and Sentry, the
  advisories are already accepted and explained, and its update runs failed every
  time.

## [1.2.3] - 2026-12-15

### Changed

- Firefly III 6.7.17 is the version the bundled compose files run (was 6.7.15).
  The end-to-end journey passes against it. The vendored API spec stays at
  6.5.5: nothing newer is published yet.
- `@simplewebauthn/server` and `@simplewebauthn/browser` 14.2, `@sentry/nextjs`
  11.27, `postcss` 8.5.35, and the `trivy-action` and `dependency-review-action`
  workflow actions.

### Fixed

- The Firefly upgrade workflow never started (`startup_failure`). It now runs on
  a schedule, from the default branch, and refuses a pull request that changes
  more than the two compose files.
- The Security workflow's dependency review no longer turns every pull request
  red while the repository's dependency graph is switched off.

### Security

- `undici` stays on 6.x, and Dependabot no longer proposes its majors. 8.x
  cannot be used as the dispatcher for Node's built-in `fetch`: every outbound
  Firefly call failed to connect, which would have taken the SSRF guard's
  connections down with it.

## [1.2.2] - 2026-12-15

No database migration and no new settings.

### Added

- **Export centre:** Settings → Danger zone downloads any of nine datasets as
  CSV (transactions with an optional date range, accounts, subscriptions,
  budgets, categories, piggy banks, recurring transactions, rules and tags).
  Firefly III's export endpoints failed on 6.5.5 and work on 6.7.15. Each
  download is rate limited and recorded in the security trail.
- **Firefly III upgrades arrive as pull requests.** Dependabot opens one when a
  new image is out, and a workflow adds the refreshed API spec and regenerated
  client to it, with the spec diff and check results in a comment. Nothing
  merges by itself. See `docs/FIREFLY_UPGRADES.md`.
- **Vulnerabilities are tracked automatically.** A daily workflow audits the
  dependencies and scans the published image, and keeps one issue open per
  problem until it clears; pull requests get a dependency review; CodeQL
  analyses the source. Dependabot's security-update pull requests complement
  them. `docs/SECURITY.md` lists what to switch on in the repository settings.
- A k6 load test and a script to seed a large ledger (`scripts/loadtest`), with
  the method and the latest result in `docs/LOADTEST.md`.

### Changed

- **Tab bars on a phone** (reports, settings, capture and every section with
  tabs) open on the current tab, fade at an edge that has more behind it, and
  no longer show a scrollbar.
- **Accounts:** "Show archived" and "Arrange" are matching buttons on one line.
- Larger tap targets for the colour swatches and tab labels.
- The README, security policy, user guide and plan are brought up to date,
  including what is deliberately not built (OAuth sign-in, Firefly OAuth2,
  translations).

### Fixed

- The notifications button's accessible name now says "9+" when the badge does, so
  it contains the text it shows (the accessibility scan flagged it past nine unread).
- Audit records for adding a connection and for destroying data took the client
  address from a header the client can set. They now use the same trusted-proxy
  rule as the rest of the app.

## [1.2.1] - 2026-12-15

No database migration and no new settings.

### Changed

- **Accounts on a phone:** the buttons sit beside the title, Net worth has a row
  to itself with Assets and Liabilities side by side, "Show archived" shares a
  line with Arrange, account names line up whether or not they have a colour,
  and long names wrap instead of being cut off.
- Report tiles show their full notes, and the names in report tables are easier
  to tap.
- Session and activity lines on the security page, and long subscription names,
  wrap instead of being cut off.
- Larger colour swatches on an account, and larger back links on the "new" pages.

### Fixed

- Accessibility scan now passes: the notifications and hide-balances buttons
  carry the text they show, and the sign-in footnote has enough contrast.

## [1.2.0] - 2026-12-14

No database migration and no new settings.

### Added

- A payment already scheduled as a recurring transaction is no longer recorded
  twice when it also arrives by SMS, an agent, an import or by hand. With the
  same amount, account and payee within four days, the two are folded into the
  scheduled entry, which keeps its history, and you are notified. An amount
  within 20%, or an entry with attachments, links or a reconciliation, is only
  flagged. This runs with the five-minute scheduler.

### Changed

- **Phones:** the transaction list starts higher (Excel import is a header icon,
  totals are one strip, page arrows stay in the list header) and long text wraps
  instead of being cut off.
- Budget names are no longer squeezed by the amounts, account figures are compact
  rows, and summary tiles leave no gap.
- Back links and view switches are easier to tap.

### Fixed

- **New recurring transaction**, including **Make recurring**, showed "Something
  went wrong" since 1.1.0.
- Schedules read "14th" instead of "14(st/nd/rd/th)".

## [1.1.2] - 2026-12-14

No database migration and no new settings.

### Changed

- A failed push now shows Google's reason, not only the status number, such as
  that the Cloud Messaging API is switched off or the keys come from different
  projects.
- On phones and tablets the page no longer zooms, by pinch, double tap or
  focusing a field, and taps and scrolling behave more like an installed app.
- Updated `@opentelemetry/instrumentation` to 0.302.

## [1.1.1] - 2026-12-14

No database migration and no new settings.

### Changed

- **Notifications page:** filters answer at once, opening an item no longer
  reloads the app, and rows are more compact with larger tap targets. On a touch
  screen, swipe right to mark read or unread, left to archive or restore.
- Notification settings line "In app", "Push" and "Email" up in columns, with
  Save kept within reach.
- Year in review shows two tiles to a row on a phone.
- Updated dependencies, including Node 24.24.0 in the image.

### Fixed

- The unread count could stay stale after marking notifications read, until the
  next page change.
- A failed passkey setup always blamed HTTPS. It now says why, for example that
  the device already has the passkey.

## [1.1.0] - 2026-12-14

**This release migrates the database.** Back up before upgrading
([docs/BACKUP.md](docs/BACKUP.md)); going back to 1.0.0 afterwards means restoring
that backup. No new setting is required. Notification checks now run inside the app
every few minutes by default (`SCHEDULER`).

### Added

- **Notifications:** an inbox and bell for upcoming and overdue bills, budgets,
  low balances, large transactions, sign-ins and more, with per-kind settings,
  quiet hours, weekly and monthly summaries and email with one-click unsubscribe.
  Optional push to your devices ([docs/PUSH.md](docs/PUSH.md)) and optional
  instant updates through a Firefly III webhook.
- **Passkeys**, to sign in or in place of a two-factor code. They need HTTPS and a
  hostname (or `localhost`).
- **Change password** under Settings → Security.
- Cash-flow forecast widget, savings projection, year in review, tag map and a
  currency's "used by" list.
- Rapid entry for expenses, with entries made offline sent when you reconnect.
- Rule templates, and rule duplicate, export and import.
- Move money between budgets; arrange and colour accounts; suggested category from
  the payee's history; turn a transaction into a recurring one; email a saved
  report on a schedule (as a link, not a PDF).
- High-contrast option, a Firefly cron trigger for instance owners, an importer
  guide, and optional OpenTelemetry tracing (`OTEL_EXPORTER_OTLP_ENDPOINT`).

### Changed

- Amounts follow your regional format. Choose it under Settings → Preferences.
- A new "Cash-flow forecast" widget appears at the end of your dashboard. Hide it
  under Customize.

### Security

- Turning on two-factor asks for your password again.
- Request bodies on the Capture, agent and MCP endpoints are cut off at their limit
  instead of being read in full first.

## [1.0.0] - 2026-12-13

The first stable release. Upgrading from 0.24.x needs no database migration and no new setting.

### Added

- **Encryption key rotation** without reconnecting anyone: `APP_ENCRYPTION_KEY_PREVIOUS` and
  `node dist/rotate-key.cjs` ([docs/KEY_ROTATION.md](docs/KEY_ROTATION.md)).
- A [security review](docs/SECURITY_REVIEW.md) against OWASP ASVS Level 2. It was a self-review,
  not an independent audit.

### Security

- Suspended and deleted accounts can no longer be used through Capture or agent tokens.
- Deleting an account now erases its stored Firefly tokens and other credentials.
- Outbound requests are checked as the connection is made, closing a DNS rebinding gap in the
  SSRF guard.
- A two-factor code or recovery code works once.
- Sign-up no longer reveals whether an address is registered.
- CSV exports neutralise spreadsheet formulas.
- Smaller fixes to rate limits, reset links, verification links, proxy paths and IPv6 blocking.

### Changed

- **Deleting an account is now final for its data in Studio:** connections, Capture sources,
  agents and history are removed. Your ledger in Firefly III is untouched. Accounts deleted
  before 1.0.0 keep their old rows, though their tokens no longer work.
- A two-factor code just used to sign in or enrol must change before it is accepted again.

### Fixed

- The default keys in `docker-compose.yml` were not valid, so the development stack needed a
  `.env` to work.

## [0.24.1] - 2026-12-13

No change to the app itself.

### Added

- **Documentation:** a user guide, backup and restore, and a rollback runbook.
- **Deployment templates** for Coolify, Railway and Vercel. They have not yet been run on those
  platforms.
- **Tests:** a mock Firefly III built from the API spec, end-to-end journeys, a contract test
  against a real Firefly III and visual snapshots, run by a new CI job that does not block releases.

## [0.24.0] - 2026-12-13

### Added

- **Card interest from statements** (off by default, per Capture source). When a statement says
  more is due than Firefly has on the card, the difference is booked and flagged for review.

### Fixed

- The account form had a liability's direction backwards: "I owe it" told Firefly the money was
  owed to you. Liabilities created or saved with the old form keep what was stored; check their
  direction.

## [0.23.0] - 2026-12-13

### Added

- **Transaction history.** The transaction page lists every version Studio has seen, with what
  changed, who changed it, and buttons to restore a version or duplicate from it. Firefly III has
  no API for its own edit log, so history starts with this release; changes made elsewhere are
  noticed the next time the transaction is opened.
- **Learning from review.** Correcting a flagged booking adds an exact payee rule for the name
  Capture or the agent heard, shown on the page with Undo and under Capture → Rules. A second
  correction of the same transaction updates that learned rule. Rules you wrote are never changed.

### Changed

- Saving, categorising or budgeting a flagged transaction removes its `needs-review` tag.
- A rule that duplicates one you already have is refused.

### Fixed

- Saving an edit no longer sometimes stays on "Saving…" after the change was made.
- Bulk category and budget changes now reach split transactions.

## [0.21.2] - 2026-12-09

### Fixed

- **Saving an agent's settings now shows what was saved.** The form is uncontrolled, and React resets it after the save;
  a dropdown or checkbox then went back to the old value until the page was reloaded. The form remounts with the saved
  values.

### Added

- **Balance corrections: autocomplete.** "Deposit from" suggests your revenue accounts, "withdraw to" your expense
  accounts and "Category" your categories as you type. A new name is still accepted.

## [0.21.1] - 2026-12-09

### Fixed

- **A bill paid early is no longer reported overdue.** The payment window now opens two weeks before the due date
  (was one), so a utility paid ten days ahead of its expected date is that cycle's payment.
- **Subscriptions: a pause or a lump sum no longer hides a charge that is running again.** When the whole history
  does not fit a rhythm, the newest few charges are judged on their own. Finds a monthly charge that resumed after months off
  (and reports it overdue when the next one has not come), and a loan paid monthly after a one-off lump sum to the same account.

### Added

- `me` shows `adjust_mode` (`plug` or `reconcile`), so an agent can tell how its balance corrections will be booked.
- `report` `compare` takes `same_span`: a month in progress is compared with the same number of days of the other period
  (1–9 Dec against 1–9 Nov) instead of the whole of it.

## [0.22.0] - 2026-12-13

**The agent page is easier to use.** It was one long page; it is now three tabs. No API or data changes.

### Changed

- **Activity, Settings and Connect tabs** on an agent's page, with its status and Pause always in the header.
- **Activity** shows the last 24 hours at a glance and filters calls to those needing review or refused.
- **Settings** are grouped into sections with a side menu on wide screens. A save bar appears only when something
  has changed, with Discard; a refused save keeps what you typed.
- **Cards & loans** is a row per account from Firefly (type, credit limit, due day) instead of a text box. Saved
  settings carry over.
- Category and payee lists are searchable chips. A name containing a comma is now kept whole.
- The plug accounts for balance corrections are shown only in plug mode.

## [0.21.0] - 2026-12-09

**Agent reports now match what the owner means.** Found by running the Agents API side by side with an
independent computation on a real ledger; each affected report now agrees with it. Additive within `/v1`;
no migration; the MCP endpoint keeps working.

### Fixed

- **Card payments no longer count as spending.** `spending`, `top_payees`, `cashflow`, `compare` and `monthly`
  leave out withdrawals to one of the owner's cards (and any category the owner marks as not spending), because the
  purchases already counted. The answer says what was left out; `include_card_payments` counts them. `top_payees`
  no longer lists the owner's cards.
- **`cashflow` agrees with `income` and `spending`**, to the cent. Anything that could not be converted is
  listed with its amount instead of being dropped.
- **Cards are no longer classed as loans.** The owner says what each liability is (card, loan, mortgage, other),
  with a credit limit and due day; otherwise Studio goes by Firefly's type and the word “card”. `liabilities`
  lists every active liability (cards with owed, limit, available and due day; loans apart); `dues` is now card
  payments due, with `bills_due` alongside. `balances` is asset balances only, split spendable and savings.
- **`budgets` includes every budget with a limit**, including one with no spending, and counts its limit.
- **Subscriptions:** found loan and mortgage payments, interest that changes a little each month, and a price rise on
  a foreign-currency charge; charges that stopped are reported sooner; three payments two weeks apart are no longer a
  fortnightly subscription (weekly needs 6, fortnightly 4); the owner can ignore a payee.
- **Alerts:** an overdue bill that was paid (matched by payee, amount and date) is not reported; `unusual_spend`
  reports the largest ratio per payee and skips catch-all payees the owner lists; amounts are formatted with the
  currency symbol and thousands separators.
- `usage` and `percent` figures are rounded to one decimal; `bills` returns `repeat_freq` and `next_expected`
  (YYYY-MM-DD) in snake_case.

### Added

- `external_id` on an entry in `record` and `record_many`: stored on the Firefly transaction and used first for
  duplicate detection.
- Agent settings: cards and loans, categories that are not spending, payees never reported as recurring,
  payees never reported as unusual. The older “card: due day” setting still reads.

## [0.20.0] - 2026-12-09

**Agents can write everything, too.** Balance corrections work without Firefly's reconciliation account, a
statement can be recorded in one call, and every write tells the agent the balance it left behind. Additive
within `/v1`; no migration; the MCP endpoint keeps working.

### Added

- **`adjust` plug mode.** The owner can choose, per agent, to book a balance correction as a deposit from a
  revenue account (balance goes up) or a withdrawal to an expense account (goes down), instead of Firefly's
  reconciliation account. Works for cards and loans: the agent states what is owed and Studio picks the
  direction. The category defaults to “Reconciliation” and never gets a budget. Accounts are never created:
  a missing setting or account is refused with a clear reason. The draft → `confirm_token` flow is unchanged.
  New settings under Capture → Agents → Balance corrections.
- **`record_many`.** Up to 50 structured entries in one call, each through the same pipeline and gates as
  `record`, with its own status. Rows already in the ledger are skipped and say what they matched; one
  idempotency key replays the whole batch.
- **`account_after`.** `record`, `record_many`, `revise`, `undo` and `adjust` return the account's balance
  after the write (`{account, kind, balance, currency, owed?}`).

### Changed

- Duplicate detection for `record` now also compares the accounts (same day, same amount and the same
  accounts), and each existing entry can be matched only once.

## [0.19.0] - 2026-12-09

**Agents can now read everything.** The Agents API grows from "record and correct" to a complete read side, so an
agent needs no Firefly credential of its own: more reports, a real search, recurring-charge detection and a daily
"what needs attention" feed. Additive within `/v1`; no migration; the MCP endpoint keeps working.

### Added

- **Six new reports** (`report`): `liabilities` (cards and loans, with due days), `networth` (assets less what is
  owed, per account, with what is included), `compare` (one period against another, with the biggest movers),
  `monthly` (month by month, or each card's balance owed per month), `annual` (what recurring charges cost a
  month and a year) and `inactive` (what stopped, and what that saves).
- **Filters and grouping** on `spending`, `income` and `top_payees`: `category`, `payee`, `budget`, `account`,
  and `group_by` category / payee / budget / account / month. Names resolve through your Capture nicknames and
  aliases; the figures agree with the unfiltered ones to the cent. `budgets` now has `limit` and `auto_budget`.
- **More periods**: `today`, `this-week`, `last-week`, `last-7/30/90-days`, `month:YYYY-MM`, `year:YYYY`.
- **`list` filters, sort and totals**: `account`, `payee`, `category`, `budget`, `tag`, `min_amount`,
  `max_amount`, `description_contains`, `range`, `sort`, and `totals` for the whole matching set.
- **`subscriptions`**: recurring charges found in the history (weekly to yearly), which changed price, which were
  missed and which are not yet a bill in Firefly. Deterministic, tunable, cached for three hours.
- **`alerts`**: bills due, card payments due, budgets running ahead, unusual spending. Every threshold and each
  card's payment day is a setting on the agent (Capture → Agents → _Daily money check_).

### Fixed

- A payee that was created in Firefly a moment ago is no longer sent to the fallback account (and mistaken for
  a duplicate) by an agent's `record`: the names are re-read once when a payee is not in the cached list.

## [0.18.2] - 2026-12-09

**Dependency updates.** No behaviour changes.

### Changed

- Production dependencies (minor/patch): `@radix-ui/react-dropdown-menu` 2.2.2, `@radix-ui/react-slot` 1.5.1,
  `@sentry/nextjs` 11.23.0, `@tanstack/react-query` 5.108.5, `@tanstack/react-virtual` 3.14.32, `ioredis` 6.1.1,
  `lucide-react` 1.88.0, `nodemailer` 10.6.3, `recharts` 3.11.3, `tailwind-merge` 3.7.3.
- Dev dependencies: `@vitejs/plugin-react` 6.3.1, `playwright` 1.65.2, `postcss` 8.5.34, `prettier` 3.10.2.

## [0.18.1] - 2026-12-09

**Transfers and account names, fixed.** Found by dry-running a real setup against the Agents API; the
fixes are in the shared Capture pipeline, so bank messages get them too. No migration.

### Fixed

- **A transfer resolves both ends.** The receiving account now goes through the same lookup as the
  sending one (your account nicknames, then exact account names), and is booked under the account's own
  spelling. Before, a nickname there fell back to the sending account (a transfer to itself) or was
  booked as written. An unknown receiving account is refused (`unknown_account`; `needs_review` for
  text) and a transfer from an account to itself is never booked.
- **Credit card → wallet or bank is a deposit.** A transfer from a card (liability) into an asset is
  booked as a deposit into the asset with the card as the source, with a reason saying it was read as
  a card cash advance or top-up. Asset → card stays a transfer. One shared rule for messages and agents.
- **Plain notes no longer drop an account.** "…with gold" uses the nickname; an account-like phrase that
  matches nothing ("…using unknowncard") returns `needs_review` instead of booking to the main account.
- **Account nicknames: the most specific wins**, independent of import order (`nb visa usd` over
  `nb visa` over `nb`), and an account's exact name beats a shorter nickname inside it ("NB Home Loan"
  is not "nb"). Names come back in the account's own spelling. `revise` resolves nicknames too.

## [0.18.0] - 2026-12-09

**Agents: a general API so other AI agents can record, correct and read your money.** One migration adds three tables;
nothing existing changes, and Capture is untouched.

### Added

- **Agents** (Capture → Agents, `/capture/agents`): connect an assistant or script with its own token (shown once; an existing token can be adopted),
  per-agent scopes (record, correct its own entries, read, balance corrections), an optional amount ceiling, a change
  window, a requests-per-minute limit, a pause switch, rotate/revoke, "send a test", and a log of every call with how
  Studio read it.
- **The agent API** (`/api/agent/v1`): `me`, `vocabulary`, `record`, `revise`, `undo`, `list`, `report`, `adjust`, one
  answer shape for all of them, `Idempotency-Key`, generated `openapi.json` and tool manifest, and the same tools over
  MCP at `/api/mcp` (the only address the Agents page gives out). See `docs/AGENTS.md`.
- Agents use the rules and account mappings from Capture (read-only) and pass through the same gates.
- A structured/pre-read entry path in the Capture pipeline (`preRead`) that skips reading but not policy.

## [0.17.1] - 2026-12-09

**Capture shows up in the phone's More menu.** Upgrading from 0.17.0 needs no action.

### Fixed

- The mobile More sheet had no Capture entry (only the sidebar did), so on a phone it was reachable only by typing
  `/capture`.

## [0.17.0] - 2026-12-09

**Capture: bank texts, turned into Firefly transactions.** A phone forwards each SMS to Firefly Studio, which reads it,
matches it to your accounts and books it — or leaves it in an inbox when it is unsure. Upgrading from 0.16.0 runs two
migrations (the Capture tables, then an index); nothing existing changes.

### Added

- **Capture** (`/capture`): sources (one per phone, with a token shown once), an inbox with a step-by-step trace for every
  message, a Playground that reads pasted text without booking anything, and rules. Endpoint: `POST /api/capture/sms`
  (also reachable as `/webhook/sms`, so an existing phone Shortcut keeps working; a source can adopt that Shortcut's
  token). Setup guide for iOS Shortcuts and Android forwarders. See `docs/CAPTURE.md`.
- **Packs, rules and profiles.** The engine knows no bank, shop or region. _Packs_ hold facts about a part of the world
  (message templates, well-known payees, skip rules); this release ships a Bangladesh pack and a global English one.
  _Rules_ are yours (cards, shops, categories, budgets) and live per user. A _profile_ is the JSON export of your rules
  and settings; start a source from one, from a preset, or from scratch.
- **Two-message events.** A loan installment announced as interest then principal is booked as one transaction with two
  splits; a card bill paid in another currency is booked once the bank's debit and the card's foreign-currency credit
  have both arrived, optionally through an exchange account. A half whose partner never comes is booked on its own after
  its window (3 and 15 minutes).
- **Optional language model** (Ollama, any OpenAI-compatible endpoint, or Anthropic) for messages no template reads.
  Long digit runs are masked before text leaves the server, and a daily call limit applies.
- A _Capture_ entry in the navigation; _Tags_ moved under _Categories_.

### Changed

- Payees, income sources, the accounts net-worth tiles, tags and piggy banks now convert other-currency amounts into the
  primary currency at your stored rates, and say which currencies were converted. A payee paid in dollars no longer
  shows 0 in a taka ledger; money with no rate stays in its own currency instead of vanishing.
- Booking to a liability account (a card you owe on) uses its id, so Firefly no longer creates a look-alike expense
  account.
- The shared demo can use the Playground and rules but cannot connect a phone or a model.

### Security

- Dependency updates for GHSA-qm7q-q8h9-jg8q and GHSA-hrxw-jjj6-2g2j (dompurify), GHSA-m6qr-m48x-3xhh and
  GHSA-w3gc-668g-rf8f (cross-spawn), GHSA-2756-j7rr-9464 (unzipper) and glob 14, as scoped overrides. The remaining
  glob 7 copy under exceljs (GHSA-c6wh-w8c3-cv3g) is accepted with its reasoning in `pnpm-workspace.yaml`.
- Rule patterns with nested quantifiers are rejected (catastrophic backtracking) and a user is capped at 3000 rules.

## [0.16.0] - 2026-12-09

**A review inbox for transactions an import could not place, and a ledger-hygiene page that merges duplicate payees.**
Upgrading from 0.15.7 needs no action.

### Added

- **Needs review** (`/transactions/review`): every transaction tagged `needs-review` — what an SMS or bank import booked
  to a catch-all payee because it did not know the merchant. Select rows, set the payee and/or category in bulk, or
  mark them reviewed (removes the tag). Also in the ⌘K palette.
- **Ledger hygiene** (`/accounts/hygiene`): expense accounts that are the same payee spelled differently (FOODI,
  Foodi Express, FOODI EXPRESS LIMITED) with a one-click merge, zero-balance expense accounts, and the review count.
  Merging re-points the withdrawals, then deletes the duplicate only once it is empty.

### Fixed

- Bulk payee changes and merges send every split of a transaction on each update (Firefly deletes splits left out of
  a PUT) and un-reconcile → change → re-reconcile reconciled splits, so no split is lost and reconciliation survives.

## [0.15.7] - 2026-12-02

**The bundled Firefly III moves to 6.7.15, and the dashboard's customise bar
fits a phone.** Upgrading from 0.15.6 needs no action for the app itself.

### Changed

- **Firefly III 6.7.9 to 6.7.15** in `docker-compose.yml` and the TrueNAS stack
  files. 6.7.12 carries several security fixes and moves the container to PHP
  8.6; 6.7.13 to 6.7.15 are bug fixes. Existing ledgers migrate on start.
- **The dev compose stack uses its own `APP_KEY`** (`FIREFLY_APP_KEY` overrides
  it). Firefly 6.7.12+ refuses to start on the public example key the file used
  to set. On an existing dev ledger the changed key means Firefly cannot read
  its stored OAuth keypair and issues a new one, so the dev instance's Personal
  Access Tokens must be created again. Production stacks keep their own key and
  are not affected; the TrueNAS README now says to leave `APP_KEY` alone.

### Fixed

- **The dashboard's "Customizing" bar was a column of one word per line on a
  phone.** Its text could never wrap onto its own line next to the preset
  picker and buttons. On a phone the sentence now has its own line, the preset
  picker a full-width row, and Reset, Cancel and Done sit beneath it. Wider
  screens are unchanged.

## [0.15.6] - 2026-12-02

**Fixes the day totals on the Transactions list, and closes five security
findings from a full review.** Upgrading from 0.15.5 needs no action, with one
note for anyone running behind a reverse proxy (see "Sign-in rate limits" below).

### Fixed

- **A day's total no longer counts transfers as money in.** The header over each
  day added every transfer to the day's net, so a day with 188,000 moved between
  your own banks, 100,000 received and 140,401 spent read "+147,599" instead of
  "-40,401". A transfer between your own accounts cannot change what you have, so
  it now adds nothing to the whole-ledger total. It still appears in the entry
  count and on its own row. Filtered to one account nothing changes: a transfer
  out of it still counts as money out and a transfer into it as money in.

### Security

- **The SSRF guard now sees through IPv6 forms that carry an IPv4 address.**
  `https://[::ffff:127.0.0.1]`, `[::ffff:a9fe:a9fe]` (the cloud metadata
  service), NAT64, 6to4, the old IPv4-compatible form and the unspecified address
  `::` were each judged as an unfamiliar IPv6 address and let through, so a
  Firefly URL written that way could point the server at loopback, the private
  network or instance metadata. Each is now judged by the IPv4 address it reaches.
- **Sign-in and sign-up limits can no longer be dodged by forging
  `X-Forwarded-For`.** The per-IP limits keyed on the first entry of that header,
  which the client writes, so changing it on every attempt meant the limit never
  fired. The header is now believed only when `ACCESS_LOG_TRUST_PROXY=true`, and
  then the last entry is used, which is the one your proxy added itself.
- **Sign-in rate limits: behind a reverse proxy, set `ACCESS_LOG_TRUST_PROXY=true`.**
  Without it the app has no address it can believe, so every visitor shares one
  per-IP bucket; the per-account limit is unchanged. Recorded session and audit
  addresses are blank in that case rather than forged.
- **Attachment downloads are always downloads.** Whatever Firefly stored, the
  route now sends `Content-Disposition: attachment` and a sandboxing CSP, so an
  uploaded `.html` or `.svg` cannot run on the app's origin if the URL is opened
  directly. The `[id]` is held to an integer, closing a path-traversal into the
  upstream URL, and both attachment routes now pass the SSRF guard like every
  other call to Firefly. Uploads are refused by declared size before the body is
  buffered.
- **`/api/ready` no longer prints error text to anonymous callers.** It echoed
  the database driver's message, which can name the host, database and user. The
  reason goes to the log; the response says only ok or not ok.
- A helper that had been exported from a `'use server'` file, and so was callable
  as an unauthenticated endpoint, is now an ordinary module. It touched no data.

## [0.15.5] - 2026-12-02

**Routine dependency updates.** Upgrading from 0.15.4 needs no action.

### Changed

- **The image now runs Node.js 24.22.3** (from 24.22.2), the next patch on the
  pinned base image.
- Dependabot updates to the app's runtime dependencies: `@sentry/nextjs`
  11.19.0, TanStack Query 5.108.4 and Virtual 3.14.28, ioredis 6.1.0,
  lucide-react 1.81.0, nodemailer 10.6.1, Recharts 3.11.1 and tailwind-merge
  3.7.1.
- Build and test tooling: Tailwind CSS 4.3.5, Vitest 5.1.2,
  `@vitejs/plugin-react` 6.3.0, Playwright 1.65.1, Prettier 3.10.1, PostCSS
  8.5.33 and axe-core 4.14.1. None of it ships in the image.

### Security

- Six advisories published since 0.15.3 are recorded as not applicable, with the
  reasoning in `pnpm-workspace.yaml`: cross-spawn (GHSA-ghv9-86vm-4v8m), minimatch
  (GHSA-cf2h-pxjq-68xw, GHSA-hqmv-qgp3-jx75, GHSA-c859-jr93-m5j4), glob
  (GHSA-qxr8-q827-836c) and terser (GHSA-6jpm-p5cq-9q44). Each is reached only
  through lint-time or build-time tooling, on input from the project's own
  config, and none of them runs in the image.

## [0.15.4] - 2026-11-09

**Routine dependency updates.** Upgrading from 0.15.3 needs no action.

### Changed

- **Next.js 15.5.29** (from 15.5.28), the next patch on the 15.5 line.
- Dependabot updates to the app's runtime dependencies: `@sentry/nextjs`
  11.11.0, TanStack Query 5.106.1 and Virtual 3.14.26, and lucide-react 1.69.0.
- Build and test tooling: Tailwind CSS 4.3.4, Vitest 5.1.0,
  `@vitejs/plugin-react` 6.2.1, Playwright 1.65.0 and `eslint-config-next`
  15.5.29. None of it ships in the image.

## [0.15.3] - 2026-11-08

**Publishes the 0.15.2 dependency updates.** The 0.15.2 tag never reached Docker
Hub: its release run stopped at the dependency audit. Upgrading from 0.15.1
needs no action.

### Security

- Two moderate advisories published after 0.15.1 are recorded as not
  applicable, with the reasoning in `pnpm-workspace.yaml`: glob
  (GHSA-3g3m-2fjr-6pw4) and minimatch (GHSA-g3hv-75wg-m249). Both are used only
  at lint and build time, on patterns from the project's own config, and
  neither ships in the image.

## [0.15.2] - 2026-11-08

**Routine dependency updates.** Tagged but never published; ships as 0.15.3.

### Changed

- **The image now runs Node.js 24.22.2** (from 24.22.1), the next patch on the
  pinned base image.
- Dependabot updates to the app's runtime dependencies: `@sentry/nextjs`
  11.10.0, TanStack Query 5.105.0 and Virtual 3.14.24, lucide-react 1.64.0 and
  nodemailer 10.3.1.
- PostCSS 8.5.31 → 8.5.32. It runs at build time only.

## [0.15.1] - 2026-10-29

**The spreadsheet import is easier to find.**

### Changed

- **"Import from Excel" sits next to Add** in the Transactions header, with a
  label. It used to be a small icon in the filter toolbar, and icon-only on
  phones.
- **On a phone, Transactions has an "Import from Excel or CSV" strip** under the
  title, and the **+** menu offers it right below Expense, Income and Transfer.
- **An empty Transactions page offers the import** beside "New transaction".
- The quick-add side panel on desktop points at the import too.

## [0.15.0] - 2026-10-28

**Import your transactions from a spreadsheet, set up a new ledger in two
minutes, and account pickers that finally show every account Firefly allows.**

### Added

- **Import transactions from Excel or CSV.** Transactions → Import offers a
  one-sheet template: date, description, amount, source, destination, and
  optionally category, budget, tags and notes. It comes with three sample rows
  (an income, a spend and a transfer) written with your own account names. The
  import skips the samples, so leaving them in is harmless. You never say what
  type a row is: it is worked out from the two accounts.
- **The import works out new names for you.** A name your ledger has never seen
  is read the way a person would read it. If money goes both in and out of it,
  it is one of your accounts; so is the account a bank export is about, and
  anything named like one ("Savings", "Visa ••1234", an IBAN). "Car loan" is a
  loan, "Salary" or "Refund" rows mean money from outside, and a shop that also
  refunds you is kept as both a payee and a payer, the way Firefly records it.
  Every guess shows its reason in the preview, where you can change it.
- **A preview before anything is written.** Rows are sorted into ready, needs
  attention, duplicates and skipped, with one-click fixes: swap the two sides,
  skip a row, point a new name at an account you already have, or import a
  flagged duplicate anyway. A panel lists what the import will set up: new
  accounts, and which categories, budgets and tags are new and which already
  exist. Existing ones are matched whatever their capitals, so "groceries"
  uses your "Groceries".
- **Duplicates are caught against your ledger.** A row matching a transaction
  already there (same date, amount, source and destination) is flagged, whether
  it came from an earlier import or was typed in by hand, so uploading the same
  file twice is safe. Identical rows are counted rather than merged: two coffees
  at the same price on the same day are both kept.
- **Import summary and undo.** After an import: totals by type, the change on
  each of your accounts, what was created, and the rows that failed, as a
  workbook you can fix and upload again. **Undo** deletes the imported
  transactions and, if you like, everything the import created that nothing
  else uses. A large import runs in chunks with a progress bar, and resumes if
  the tab is closed.
- **First-run setup for a new ledger.** A new Studio Cloud ledger now goes
  through three short screens before the dashboard: your currency (suggested
  from your timezone), where your money lives (everyday account, savings, cash,
  plus an optional credit card or loan, each with today's balance), and a plan
  for the month (your income split into suggested budgets that renew monthly,
  with a bar showing what is left to save). Matching categories are created
  too. Any ledger with no accounts yet shows a "Set up your ledger" card on the
  dashboard.

### Changed

- **Account pickers list every account the transaction can use.** Withdrawals
  can now come from a loan, debt or mortgage, deposits can go into one, and the
  cash account appears where Firefly allows it. Once one side is picked, the
  other narrows to what it can pair with.
- **The form explains a pair that does not fit.** For example, "Firefly records
  asset → loan as a withdrawal" comes with a button to switch the type, or to
  swap the sides when they are the wrong way round. A transaction's type can
  now be changed while editing it.
- **Change type works for every conversion.** Both sides can be edited. The
  dialog keeps the account you own, or swaps the two accounts when that is what
  the new type needs, such as a loan payment turned into money borrowed.
- **Quick add** filters the "Paid to" and "Received from" boxes by type, and
  can record spending from a loan or debt.

### Fixed

- The account picker kept showing the previous type's accounts after switching
  between withdrawal, deposit and transfer.
- Accounts are now saved by id. An asset and an expense account with the same
  name could be confused when only the name was sent.
- Quick add labelled the two fields the wrong way round for income.
- `pnpm demo:account` now replaces a dead access token instead of reporting the
  connection as fine. Upgrading Firefly III to 6.6 or later invalidates every
  token issued before the upgrade.

## [0.14.1] - 2026-10-26

**Maintenance: PostCSS 8.5.31.** No changes to the app itself.

### Changed

- PostCSS 8.5.28 → 8.5.31 (with nanoid 3.3.20), from Dependabot. PostCSS
  runs at build time to process the stylesheets; nothing about the running
  app changes.

## [0.14.0] - 2026-10-26

**Security: October 2026 Node.js, PHP and dependency advisories.** Upgrade
recommended for everyone. If you run the bundled Firefly III, update its image
too. The one you have runs a PHP with two critical remote-code-execution bugs
that are being exploited in the wild.

### Security

- **The image now runs Node.js 24.22.1**, the October 21 security release:
  an out-of-bounds write in the bundled Brotli decoder that can lead to remote
  code execution (CVE-2026-111497), three High-rated TLS hostname and DNS
  fixes, a bundled OpenSSL bump and an updated root certificate store. The base
  image is now pinned to the patch instead of floating on `node:24-alpine`, and
  OS packages (libssl3, libcrypto3, musl) are upgraded at build time.
- **The bundled Firefly III moves from 6.5.5 to 6.7.9.** The 6.5.5 image ships
  PHP 8.5.3, which is exposed to CVE-2026-109618 and CVE-2026-109619 (both
  unauthenticated remote code execution, CVSS 9.2). 6.7.9 ships PHP 8.5.12 and
  OpenSSL 3.5.7. This covers `docker-compose.yml` and the TrueNAS example.
  **Read before upgrading it:** Firefly 6.6 drops and recreates its OAuth
  tables, so every Personal Access Token is revoked and every connection has
  to be re-established. No new token can be issued until an administrator
  runs `php artisan passport:client --personal --provider=users` once. The
  steps are in `deploy/truenas/README.md` under "Upgrading Firefly III from
  6.5 to 6.6 or later". Back up the database first; the migration only goes
  forward.
- **The dependency audit is clean again.** It had 28 findings, 3 of them
  critical:
  `next` 15.5.28 (GHSA-2464-fhr4-w9xw, GHSA-p3m5-59mp-jv5r), `@sentry/nextjs`
  11 (GHSA-mchm-gjx6-7h55), `nodemailer` 10.2.1, `zod` 4.6.7, `vitest` 5.0.5,
  and overrides for transitive `dompurify`, `sharp`, `source-map-js`, `vite`
  and `fast-uri` where the parent has not yet released a fix.

### Changed

- **Sentry SDK 10 → 11.** SDK 11 removes `sendDefaultPii` and replaces it with
  `dataCollection`, whose defaults collect headers, cookies, request bodies,
  query strings and stack-frame locals. All of that is now switched off
  explicitly in one shared policy (`lib/sentry-data-collection.ts`), so
  nothing new leaves the app when Sentry is enabled. Sentry remains off unless
  a DSN is configured.
- **Managed onboarding names the fix when Firefly cannot issue tokens.** When
  the managed instance has no personal access client, which is the state a
  6.6+ upgrade leaves behind, Studio now shows the operator the command to run
  instead of "Firefly refused to create an access token (HTTP 500)".
- Routine dependency updates from Dependabot: React 19.3.1, TanStack Query,
  Table and Virtual, Radix, drizzle-orm, pino, pg, lucide-react,
  jspdf-autotable, and the dev toolchain (Playwright 1.64, Prettier, PostCSS,
  axe-core).

## [0.13.7] - 2026-10-02

**Fix: Duplicate budget rows in budget report when budgets have multi-currency transactions.**

### Fixed

- **The budget report no longer shows duplicate rows for budgets with
  transactions in multiple currencies.** Firefly's `/chart/budget/overview`
  returns one entry per (budget, currency) pair — so a budget with both BDT
  and USD spending appeared twice in the report. The `buildBudgetReport`
  function now groups entries by budget name using a Map, summing converted
  amounts across currencies into a single row per budget.

## [0.13.6] - 2026-10-02

**Fix: Remove dashboard disclosure note and fix expense account currency label.**

### Fixed

- **Removed the currency conversion disclosure note from the dashboard.** The
  note that appeared below the KPI tiles ("Includes USD converted to BDT...")
  has been removed entirely — it was breaking the layout. Conversion logic is
  unchanged; only the disclosure UI was removed.

- **Expense accounts with foreign-currency transactions now show the correct
  currency.** When an expense account's `currency_code` is null (common for
  expense/revenue accounts), the display currency is now derived from the
  chart data instead of falling back to the connection's primary currency.
  This fixes a bug where a USD expense account showed "BDT 66.99" for a
  $66.99 USD transaction. The Change tile also uses the chart's actual
  currency rather than the page-level fallback.

## [0.13.5] - 2026-10-02

**Fix: Dashboard disclosure note layout and reports overview currency conversion.**

### Fixed

- **The dashboard currency disclosure note no longer breaks the KPI grid
  layout.** The multi-line paragraph that appeared between the KPI tiles and
  the net-worth chart has been replaced with a single truncated line that
  fits within the grid width at every screen size.

- **The reports overview page now converts foreign-currency entries to the
  primary currency.** The overview page was missed in v0.13.3 — its KPI tiles
  (Income, Expenses, Net, Savings rate) still used `insightTotal()` without
  passing a rate table, so non-primary currency entries were silently dropped.
  It now fetches exchange rates and passes the rate table through, matching
  every other report page.

## [0.13.4] - 2026-10-02

**Fix: Balance and Net worth KPI tiles inflated by foreign-currency sign error.**

### Fixed

- **The Balance and Net worth KPI tiles on the dashboard no longer inflate
  when foreign-currency entries are negative.** The v0.13.3 conversion code
  applied `abs()` to every `/summary/basic` value before summing, which was
  correct for `spent-in-*` and `earned-in-*` but wrong for `balance-in-*` and
  `net-worth-in-*` — signed values where a negative foreign-currency balance
  (e.g. `balance-in-USD: -66.99`) had its sign flipped to positive, adding
  ~7K to the total instead of subtracting. The fix preserves the sign for all
  summary entries; `KpiTile`'s `showSign={false}` and tone props handle the
  display.

## [0.13.3] - 2026-10-02

**Multi-currency conversion across all surfaces.**

### Fixed

- **All financial screens now convert foreign-currency amounts to the user's
  primary currency using Firefly's exchange rates.** Previously only the budget
  screens converted USD (or other foreign) transactions to BDT; the dashboard
  KPI tiles, transactions page totals, categories list, bills summary, and every
  report silently dropped non-primary currency entries. A budget could show
  ৳20,500 spent while the dashboard showed ৳19,800 for the same period — both
  "correct" under their own logic, but inconsistent.

### Changed

- **Dashboard KPI tiles** (Net worth, Earned, Spent, Balance) now sum all
  currencies converted to the primary currency, with a disclosure note when
  conversion occurred.
- **Transactions page totals** (In/Out/Net strip) now convert all currency
  buckets to the primary currency instead of picking one and excluding the
  rest. The subtitle says "includes USD converted" instead of "USD not
  included."
- **Categories list** now converts per-category spent/earned across all
  currencies into the primary currency. Per-row amounts and the total tile are
  in the primary currency.
- **Bills/Subscriptions** annualised total now converts non-primary-currency
  bills into the primary currency for the summary total.
- **All report pages** (income-expense, categories, net-worth, budgets, tags,
  cash-flow, custom, accounts, bills) now pass exchange rate tables to the
  report builders. The `CurrencyNotice` component shows "includes X converted
  to {currency}" instead of "X not included" when conversion happened.
- **`lib/reports.ts`** — all report builder functions accept an optional
  `rateTable` parameter. When provided, non-primary entries are converted
  instead of filtered. When omitted, the previous filter-and-disclose behavior
  is preserved for backward compatibility.

### Added

- **`lib/currency-convert.ts`** — new shared utilities:
  `convertSummaryEntries()` for `/summary/basic` shape and
  `convertInsightEntries()` for `/insight/*` arrays, with full disclosure
  (convertedCurrencies, unconvertible, rateAsOf).
- **`tests/unit/currency-convert.test.ts`** — 13 unit tests for the new
  conversion helpers.
- **`tests/unit/reports.test.ts`** — 10 new multi-currency conversion tests
  with a BDT+USD fixture and rate table.

## [0.13.2] - 2026-09-30

**Compact KPI boxes on mobile.**

### Changed

- **KPI/summary boxes across the app are now compact on mobile.** On screens
  below 640px, the dashboard's four KPI tiles (Net worth, Earned, Spent,
  Balance) now arrange in a 2×2 grid instead of stacking four full-width rows,
  and every tile's padding shrinks from `p-5` to `p-3`. The same treatment
  applies to the report pages' `ReportStat` cards (all 11 report routes), the
  accounts page's summary tiles, and the budgets page's summary tiles. Grid
  gaps tighten from `gap-4` to `gap-2` on mobile and restore at the `sm`
  breakpoint.
  - **Desktop layouts are unchanged** — every change is in the base (mobile)
    layer, with `sm:` prefixes preserving the existing desktop appearance.
  - The result: on a typical phone, the dashboard's KPI section takes roughly
    half the vertical space it did before, bringing the balance chart and other
    content above the fold without scrolling.

## [0.13.1] - 2026-09-30

**One Add button on phones.**

### Fixed

- **The Transactions page no longer shows a second Add button on phones.** The
  header's Add opened the same panel as the Add in the bottom bar, which is
  always on screen, so it was the same control twice and crowded the title. It
  is now hidden below tablet width on every page, as it already was on the
  dashboard. Tablets and desktops, which have no bottom bar, keep it.

## [0.13.0] - 2026-09-30

**A bottom navigation bar on phones, and a command palette that actually searches.**

### Added

- **Bottom navigation on phones.** Home, two tabs of your choice
  (Transactions and Budgets to start), a raised **Add** button, and **More**.
  It slides away while you scroll down and comes back when you scroll up, hides
  while you're typing, and gives way to the bulk-action bar when you select
  transactions. Tablets and desktops are unchanged.
- **Add, from anywhere.** The centre button offers Expense, Income or
  Transfer, or repeats one of your last three entries with every field filled
  in, then opens the quick-add panel. It replaces the floating add button.
- **More** holds every section, Settings, the theme switch, the product tour,
  sign-out, who you're signed in as, and the source link. **Customize this
  bar** there swaps the two middle tabs for Reports, Accounts, Categories,
  Subscriptions or Piggy banks, saved to your account.
- **The phone header** shows the Firefly Studio wordmark, search and
  notifications; the rest moved into More.

### Changed

- **The ⌘K palette lists everything**: every page, every "New …" action,
  every report, every settings tab, all three themes and the product tour, up
  from five links and two themes. **Typing now filters and ranks the list**,
  highlights the letters that matched (in transaction results too), and
  selects the best match so Enter goes straight to it.

### Fixed

- **Settings had no way back on a phone.** The Settings and Admin sections
  render the app shell from their own layouts, which didn't pass the bottom
  bar; the shell now requires it, so a section can't leave it out.

### Notes

- Adds migration `0006` (a nullable `user_preferences.mobile_nav` column).

## [0.12.0] - 2026-09-30

**Your dashboard, your way, plus a payoff schedule for loans and a spec-checked proxy.**

### Added

- **Customize the dashboard.** A Customize button on the dashboard lets you
  drag widgets into a new order (or use the arrow buttons, which also work by
  keyboard and on a phone), hide the ones you don't use, and bring them back.
  Start from a preset (Everyday spender, Saver, Investor or Blank) or reset to
  the default. Nothing is saved until you press Done, so Cancel really undoes.
  The layout is saved to your account, so it follows you to every device.
- **Pick a dashboard when you set up.** The last onboarding step offers the
  same four presets. It is only offered the first time, so reconnecting an
  instance never resets a dashboard you have already arranged.
- **A short product tour.** New accounts get an eight-step tour of the app
  after onboarding. Skip it at any step; the new **Help** menu in the header
  resumes it where you left off, on any device, or restarts it once finished.
  Help also opens search (⌘K) and the documentation.
- **Amortisation for loans and mortgages.** Liability accounts have an
  Amortisation tab showing when the debt is paid off, the interest still to
  pay, the total to pay, and a year-by-year table. The monthly payment is
  guessed from your recent payments and can be changed, and "Extra each month"
  shows how much sooner you'd finish and how much interest you'd save.
  Firefly III stores the interest rate but never books interest, so this is a
  projection forward from today's balance, and it says so.
- **Object groups from the forms.** Subscriptions and piggy banks can be put
  in a group from their own create and edit forms: pick an existing group or
  type a new name to create one, and clear it to ungroup.
- **A page for each object group**, listing its subscriptions and piggy banks,
  with rename and delete. The groups list has always linked here; the page did
  not exist.
- **`pnpm check:reconcile`** checks, against a live instance, that the report
  totals match Firefly III's own figures to the cent: spending, income and
  balance, plus the category, budget, subscription, payee and account
  breakdowns, over four date ranges.

### Changed

- **The Firefly proxy checks request bodies against the API spec** before
  forwarding them, and answers a malformed POST or PUT with a 422 that names
  each wrong field, instead of passing it on to fail in Firefly. The schemas
  are generated from the vendored spec by `pnpm spec:codegen`. They are
  deliberately lenient where Firefly is (numeric strings, partial updates,
  fields the spec doesn't list yet), so the check catches wrong shapes rather
  than second-guessing valid requests.

### Fixed

- **A new or renamed object group could take a full cache lifetime to
  appear.** Object groups had no cache tag, so writes to them invalidated
  nothing. Group, subscription and piggy-bank writes now invalidate each other.

### Notes

- Adds migration `0005` (a nullable `user_preferences.tour_state` column). It
  runs on boot like the others. Existing accounts are not shown the tour
  automatically; it is in Help.

## [0.11.8] - 2026-09-30

**Export dropdown overflow on mobile — proper fix.**

### Fixed

- **Export button dropdown in report sections overflowed off-screen on mobile.**
  The `Popover` component (used by the export menu in every report section)
  positioned its panel with CSS `left-0`/`right-0` and no horizontal collision
  detection. On mobile, when the export button wrapped to its own line in the
  card header, the 320px panel extended past the viewport edge.
  - **The `Popover` now measures the panel's rendered position** after layout
    and applies a horizontal `translateX` pixel shift to clamp it into the
    viewport. This is simpler and more robust than the v0.11.7 approach, which
    switched between `left-0`/`right-0`/`center` CSS classes — the `center`
    fallback used `left-1/2 -translate-x-1/2` relative to the narrow button
    wrapper, not the viewport, which placed the panel off-screen in the other
    direction.
  - The v0.11.6 changes (Radix `DropdownMenuContent` `collisionPadding` and
    `max-w-[calc(100vw-2rem)]`) remain — they fix the scope bar dropdowns.

## [0.11.7] - 2026-09-29

**Export dropdown overflow on mobile — broken attempt (superseded by 0.11.8).**

## [0.11.6] - 2026-09-29

**Reports dropdown overflow on mobile.**

### Fixed

- **Dropdown menus in the reports scope bar overflowed off-screen on mobile.**
  The Period, Accounts, and Currency dropdowns in the `ReportScopeBar` all
  used `align="start"`, so when a button sat near the right edge of the screen
  (due to `flex-wrap`), its dropdown content spilled past the viewport. Two
  changes fix this across the whole app:
  - **`DropdownMenuContent` now passes `collisionPadding={8}` to Radix**, so
    the dropdown automatically shifts when it would overflow any viewport edge.
    This benefits every dropdown menu in the app, not just the reports scope
    bar.
  - **`DropdownMenuContent` has `max-w-[calc(100vw-2rem)]`**, matching what the
    `Popover` component already did, so content wraps instead of overflowing.
  - **The Currency dropdown uses `align="end"`** since it is typically the
    rightmost button in the scope bar on mobile. With `collisionPadding` in
    place Radix handles repositioning regardless, but the alignment hint means
    it opens in the right direction the first time.

## [0.11.5] - 2026-09-28

**Dashboard and mobile accounts fixes.**

### Fixed

- **Dashboard Accounts widget no longer shows inactive/archived accounts.**
  The widget took `accounts.data.slice(0, 6)` without filtering, so archived
  accounts appeared on the dashboard. Now only active accounts are shown.
- **Add Transaction sheet on dashboard only lists active asset accounts.**
  You can't add transactions to inactive accounts, so they're now filtered out.
- **Accounts page search input broken on mobile.** The account type tabs and
  search input shared a `flex-wrap` row, squeezing the search to a sliver on
  narrow screens. They now stack vertically on mobile and sit side-by-side
  from `sm` up.

## [0.11.4] - 2026-09-28

**Budgets now convert foreign-currency spending to your primary currency.**

### Fixed

- **Multi-currency budgets now show everything in BDT (or your primary
  currency).** Previously, a budget with a BDT limit and USD transactions
  showed the USD amount directly (`$62.04 of $20,000.00`) — wrong currency,
  wrong comparison. The first fix (0.11.2) only matched currencies and skipped
  mismatches, which hid USD spending entirely. This fix actually converts
  foreign-currency spending using Firefly's exchange rates, so every budget
  shows one consistent figure in your primary currency.
  - **New `lib/budget-currency.ts`** — `convertSpent()` sums all spent entries
    into one primary-currency figure using the existing `lib/fx.ts` rate tables.
    Reports converted and unconvertible currencies for disclosure.
  - **Budget list page** — fetches exchange rates, converts all spending to
    primary currency. One set of BDT summary tiles (no more USD KPI boxes).
    Each budget row shows converted BDT spent against BDT limit.
  - **Budget detail page** — shows converted BDT total with a disclosure note
    ("Includes $62.04 USD converted to BDT, rates as of 2026-09-28").
  - **Dashboard budget widget** — same conversion, all in primary currency.
  - **14 unit tests** covering single-currency, multi-currency with rates,
    multi-currency without rates, empty arrays, and mixed conversion scenarios.

## [0.11.3] - 2026-09-28

**Dependency updates — safe minor and patch bumps.**

### Changed

- **Production dependencies:**
  - `@tanstack/react-query` 5.103.1 → 5.103.2 (patch)
  - `drizzle-orm` 0.45.2 → 0.45.3 (patch)
  - `lucide-react` 1.47.0 → 1.48.0 (minor)
  - `next` 15.5.25 → 15.5.26 (patch)
- **Development dependencies:**
  - `dotenv` 18.0.1 → 18.0.3 (patch)
  - `drizzle-kit` 0.31.10 → 0.31.11 (patch)
  - `eslint-config-next` 15.5.25 → 15.5.26 (patch)
  - `prettier` 3.9.8 → 3.9.9 (patch)
  - `tsx` 4.23.13 → 4.23.15 (patch)

### Skipped

- `@sentry/nextjs` 10 → 11 (major) — breaking changes require manual migration
  (renamed span attributes, removed `--require` init, OpenTelemetry setup changes).
  Deferred to a dedicated migration.
- `docker/build-push-action` 6 → 7 (major) — requires Actions Runner v2.327.1+.
  Deferred until runner compatibility is verified.

## [0.11.2] - 2026-09-28

**Budgets with multi-currency spending no longer show wrong amounts.**

### Fixed

- **Cross-currency budget display bug.** Firefly III returns spent amounts as an
  array of `{ sum, currency_code }` entries — one per currency used in that
  budget's transactions. The code was blindly taking the first entry and
  comparing it against whatever budget limit was last inserted, so a USD spent
  entry could render against a BDT limit, producing nonsense percentages and
  wrong currency symbols (e.g. "$62.04 spent of $20,000.00" when the budget was
  in BDT). Three surfaces were fixed:
  - **Budget list page:** replaced the flat per-budget limit map with a nested
    budget→currency→limit map that preserves all currency limits. A `limitFor()`
    helper now matches each spent entry's currency to the correct limit.
    Summary tiles group totals per currency instead of silently dropping
    non-primary currencies. Over-budget notification sync skips cross-currency
    comparisons.
  - **Budget detail page:** prefers the spent entry matching the primary
    currency instead of `[0]`. Shows secondary-currency spending in a separate
    "Also spent" line.
  - **Dashboard budget widget:** same nested map and `limitFor()` pattern.
    Skips budgets where spent and limit currencies don't match.

## [0.11.1] - 2026-09-24

**Every export now offers a PDF alongside the CSV.**

### Added

- **PDF export, everywhere there is an export.** The transactions list and all
  nine reports share one Export menu with two choices: CSV for a spreadsheet,
  and PDF for a document you can file, print or send. Each PDF carries a
  coloured header with the period and when it was generated, the report's
  headline figures, its tables with totals, and a page number on every page.
  Amounts print with grouped digits and the currency named in each column
  header, the way a bank statement does it.
- **The transactions PDF is a statement.** Lines run oldest first, with money
  in and money out in their own columns and transfers kept separate. Filter the
  list to one account and it becomes an account statement: when the page holds
  that account's whole period it shows the opening balance, a running balance on
  every line, and the closing balance.
- **Charts in the report PDFs.** Income vs expense and net worth include their
  chart, drawn into the document so it stays sharp at any zoom; breakdown tables
  show each row's share as a bar.

### Changed

- **The reports' Print button is gone.** It handed the page to the browser's
  print dialog, which is what the PDF option now does better, on any device.
  Printing a page with the browser's own shortcut still uses the print
  stylesheet.

### Notes

- The PDF library loads only when someone asks for a PDF, so no page got
  heavier. It embeds the Inter font (SIL Open Font License, in `public/fonts`)
  so names in Latin, Greek and Cyrillic scripts print correctly.

## [0.11.0] - 2026-09-23

**The row menu in the admin user list.**

### Fixed

- **The ⋯ menu on a user row was cut off, and reaching it meant scrolling
  inside the table.** The list sat in a horizontal scroll container so it could
  hold six columns on a narrow screen — but CSS computes a `visible` overflow
  axis to `auto` when the other one is clipped, so asking for sideways
  scrolling had quietly made the table a **vertical** scroll container as well.
  The menu is positioned inside it, so on the lower rows it was clipped at the
  table's bottom edge. Measured on the last row: 4px of a 115px menu visible,
  the rest reachable only by scrolling the table.

  The table does not scroll sideways any more. Narrow screens drop columns
  instead, and fold what they drop under the account name, so nothing is
  withheld — only the column alignment, which is what there is no room for. That
  also fixes something that was wrong before any menu opened: on a phone the
  actions column sat off screen entirely, so reaching any of these operations
  meant scrolling the table sideways first.

### Changed

- **A popover now opens above its trigger when it does not fit below it.** The
  row menus near the bottom of a long list rendered past the fold, so choosing
  an action meant scrolling the page with the menu open. It flips only when
  there is genuinely less room below than above, and the horizontal alignment is
  unchanged.

## [0.10.1] - 2026-09-23

**Administrators, and a page for them.**

### Added

- **An administrator role, and an Admin section in the sidebar for whoever has
  it.** Three tabs: who is on this deployment, what the deployment is running,
  and the security trail for all of it.

  **Nobody's ledger is visible there.** Firefly III holds the financial
  records, and this app only ever reaches them with the account holder's own
  token — an administrator of Firefly Studio is not an administrator of anyone's
  Firefly instance, and nothing on the page can unseal another account's
  credentials.

- **The first account to register becomes the administrator.** On an instance
  that already had accounts, the upgrade promotes the oldest one, so nobody ends
  up with an admin page they cannot open. The shared demo account is never
  promoted — its password is published, and that would hand every visitor every
  other account on the instance.

- **Users tab.** Every account with its role, status, Firefly connections and
  last sign-in. Grant or revoke the administrator role, suspend and reactivate,
  confirm an email address without a mail provider, and delete an account.
  Suspending revokes the session immediately.

  Each of those refuses the cases that would lock the instance out of itself —
  removing the last administrator, suspending yourself — and says why on the
  disabled control rather than failing after you press it. Deleting your own
  account is still only possible from Settings → Security, behind your password.

- **Overview tab.** Account, session and connection counts, plus the version,
  Node version, cache mode, mail transport and the two SSRF policy flags — the
  things a support question starts with.

- **Activity tab.** The audit trail for the whole deployment, filterable by
  event. It includes the events no per-user view can show, such as a failed
  sign-in against an address that does not exist here.

- **`pnpm user:admin`, and `node dist/user-admin.cjs` inside a container.**
  Grant, revoke and list from a shell, for the instance whose only administrator
  deleted themselves, or a demo-only deployment that was deliberately left
  without one. It refuses to remove the last administrator unless forced, and
  will not promote the demo account at all.

### Fixed

- **The security trail was showing raw event identifiers.** The label map had
  drifted from the events actually recorded: it named three that nothing writes
  and was missing eleven that fire, so `auth.login` and `auth.signup` rendered
  as themselves on Settings → Security. Both lists are now pinned together by a
  test.

## [0.10.0] - 2026-09-23

**The transaction list, with the chrome cut back.**

The page spent five bands on controls before the first transaction, and on a
phone that was most of the screen. It spends two now — a search row and the
totals — and the grid starts where the toolbar used to end.

### Changed

- **The filter bar is one row at every width.** A full-width search box, a type
  dropdown, a saved-view chip, a "Save view" button, a "Load view…" picker and a
  "Delete view…" picker wrapped onto three rows on a phone. It is now a search
  box and three menus — Filters, Views and Export — that shrink to their glyphs
  on a narrow screen.

- **Saved views are one menu instead of four controls.** Views are applied from
  a list, deleted from the row they are on rather than from a second picker, and
  saved from the same menu. When the filters on screen match a saved view, the
  button names it.

- **The transaction type filter moved into the Filters menu**, which also shows
  how many filters are applied and offers to clear them. An account or a report
  drill-through that scoped the list is listed there too, with a way to remove
  it — landing on a pre-filtered list with no visible way out made a short list
  look like a bug.

- **Export is a menu, grouped with Filters and Views.** It names the format and
  says what it is about to export — the rows you ticked, or the page — instead
  of a button that silently changed meaning with the selection.

- **Pagination sits above the table as well as below it.** Fifty rows is about
  four phone screens, so page two is now reachable from either end of the list
  instead of only from the bottom. The page number left the subtitle, where it
  was being said twice.

- **The totals tiles name their currency in the label** ("OUT · EUR"), and the
  whole strip is a Server Component again.

### Removed

- **The caption under the totals** — "On this page, in BDT. Transfers excluded.
  USD not included." — which was two rows of qualifier sitting between the
  filters and the first row. The currency is on the tiles, the scoping is in the
  strip's accessible name, and a currency the figures leave out is named in the
  page subtitle.

- **The "Convert to <currency>" toggle** on the transaction list, and with it
  the exchange-rate fetch that every mixed-currency page was making to offer it.
  The arithmetic is still in `lib/fx.ts` if it earns a place somewhere the space
  is cheaper.

## [0.9.4] - 2026-09-22

**One account's transactions add up correctly now.**

### Fixed

- **Money in and out was wrong for a single account, and badly wrong for a
  credit card.** Filtering the transaction list to one account classified every
  row by Firefly's transaction type rather than by what it did to _that_
  account. Firefly records paying a credit card off from your current account as
  a withdrawal — the same type as buying something with the card — so the card's
  list held two rows moving money in opposite directions and both were counted
  as spending. A month that ran 168,000 in and 3,653 out reported "in 0, out
  171,653". The payment row itself also showed in red as though it were a
  purchase, and named the card you were already looking at as the other party.

  In, out, net, the daily subtotals, each row's sign and colour, and the
  account named on each row are now all read from the account you are viewing.
  Transfers count there too — a transfer out of an account is money out of it.

  Nothing changes for the unfiltered list, which still separates income from
  spending and leaves transfers out of both. The line under the figures says
  which of the two it is showing.

## [0.9.3] - 2026-09-22

**The subscription calendar on a phone.**

### Fixed

- **The subscription calendar was unreadable on a phone.** A seven-column month
  grid does not fit a phone screen, and squeezing it produced a page of "Am…",
  "Do…", "Sp…" with the amounts painting straight out of their cells and across
  the neighbouring day — a figure standing in a column is a claim about which
  day it falls on, so that was worse than showing nothing.

  On a narrow screen it is an agenda now: the days that actually have something
  due, in order, with the whole name and the whole amount. The month grid comes
  back on a wide screen, where the columns can hold both.

- **Unpaid subscriptions showed their amount in green** — the colour this app
  uses for money coming in — inside a red "due" chip.

- **"Today" was highlighted in UTC** rather than in your own timezone, so far
  enough east or west the wrong day was marked, changing partway through the
  evening.

## [0.9.2] - 2026-09-22

**The totals above the transaction list, rebuilt.**

### Fixed

- **The page totals were a line of text with a scrollbar under them.** In, Out
  and Net, the note about transfers and the whole multi-currency disclosure were
  held on one line at any width, so on anything narrower than a desktop the
  strip scrolled sideways and clipped at both ends — the label saying what the
  figures were totals _of_ was the first thing to disappear. A ledger in a
  currency with long amounts, like BDT, pushed it well past a laptop's width
  too.

  They are three tiles now, at every width, with the qualifiers as a sentence
  underneath. Nothing scrolls sideways and nothing is cut off, on a phone or
  anywhere else. The currency is stated once beneath the figures rather than
  repeated on each of them, which is most of the width that was being wasted.

- **"Show native" did not show anything native.** Converting a multi-currency
  page left the original figures where they were and added a fourth number
  beside them, while the button offered to switch back to a view you had never
  left. Converting now converts all three figures and marks them as estimated,
  with the rate date beside them.

## [0.9.1] - 2026-09-22

**Two things Firefly III can do that this app could not reach — and one way it
was losing data.**

### Fixed

- **Ticking "Reconciled" on one line of a split transaction deleted the other
  lines.** Firefly treats a transaction update that leaves a part out as an
  instruction to remove that part, and this app had been sending only the line
  you clicked. A two-part transaction of 10.00 and 20.00 came back holding one
  part, with no error and nothing to show what had gone. If you have used that
  toggle on a split transaction, check those transactions.

### Added

- **Reconcile an account against a bank statement.** A Reconcile button on any
  asset account opens a statement period, takes the closing balance printed on
  your statement, and lets you tick off the lines that appear on it while the
  difference counts down to zero. It tells you which situation you are in
  rather than only showing a number: still working through the list, or
  everything ticked and the statement has a line your ledger has never heard
  of. Shift-click ticks a run of rows; the whole row is the target, not the
  checkbox.

  Where the difference will not close, it offers to write Firefly's own
  reconciliation entry to bring the account into line, naming the amount, the
  direction and the account before you commit to it — and saying so out loud if
  you still have lines unticked, because a correction written over those covers
  money your books already have.

  Asset accounts only. That is Firefly's rule rather than a limitation here: it
  has no reconciliation for a liability, and the page says so instead of
  failing later.

- **Rule actions can build their value from the transaction.** Firefly III
  evaluates any rule action value starting with `=` against the transaction
  itself, so `='Bill for ' ~ substr(date, 0, 7)` writes "Bill for 2026-08".
  Nothing in this app said so. The rule builder now recognises it, lists the
  fields and functions you can use, checks what you have written before you
  save it, and **shows what it will produce**.

  It also explains the case that looks like a bug. Firefly stores some action
  values with a `\=` prefix meaning "write this out as text", and adds that
  prefix itself to existing rules when an instance is upgraded — so a rule that
  used to work starts writing out its own formula, equals sign and all, while
  still looking correct everywhere. The builder spots it, says what happened,
  and fixes it in one click.

- **Autocomplete on every rule value that names something.** Setting a
  category, budget, tag, account or subscription in a rule was a text box you
  had to spell correctly, and a near-miss produced a rule that quietly did
  nothing. All seventeen now suggest as you type, and the three "convert to"
  actions only offer the kind of account Firefly will accept.

### Changed

- Rule rows are readable by a screen reader. Every condition and action is
  named, where before the page was a column of unlabelled dropdowns and eight
  boxes all called "Value".

## [0.9.0] - 2026-09-21

**Two things the app was saying that were not true, and four it could not do
at all.**

### Fixed

- **A dashboard that could not reach your Firefly III showed zeros.** "Net
  worth €0", "Spent €0", "No transactions yet" — your money reported as gone,
  in the typography of a real figure. Every tile on that page comes from one
  connection, so a single failed read means none of them can be trusted. It
  says it cannot reach the instance now.

- **Bulk-editing a category did nothing to split transactions.** Firefly
  accepts the change for a transaction with one part and quietly ignores it for
  one with several, so a bulk edit over a mixed selection reported "Updated 12"
  and changed fewer, with nothing to show which. Every part of a split is sent
  now.

- **The Add panel could sit on "Adding…" for ever** over a transaction that had
  in fact been saved. It confirms in under half a second on both pages.

### Added

- **Merge one category into another.** Duplicate categories are the commonest
  mess in an imported ledger, and until now the app could not fix one: you
  could rename or delete, and deleting left every transaction uncategorised.
  Merging moves them across and then removes the empty category.

- **Change a category from the list.** The category cell is the editor, and it
  updates the moment you pick — reverting, with the reason, if Firefly refuses
  it. Filing a month of transactions used to mean four page visits per row.

- **One comparable total for a multi-currency page.** A page holding EUR and
  GBP printed the EUR figures and a footnote saying "GBP not included" —
  honest, and no use to anyone who wanted a total. It can convert them now,
  using the exchange rates your Firefly III already holds. Native figures stay
  the default and the converted view says it is an estimate, the date of the
  rates behind it, and anything it still could not include — a counted figure
  and an estimated one should never swap places without you asking.

- **Report tables read as cards on a phone.** The four widest — subscriptions,
  budgets, income vs expense and net worth — stack into labelled cards instead
  of truncating. The month-by-month grid keeps its side-scroll, because
  comparing across months is the entire point of it.

### Changed

- dotenv 18 and prettier 3.9.8, each tested against this repository before
  being taken rather than merged on a green tick.

## [0.8.0] - 2026-09-21

**The transaction list, rebuilt: nothing truncated, one way to add, and a
phone screen that starts with transactions instead of controls.**

### Changed

- **Account names no longer clip.** The account column was a fixed 176px, so
  two account names and an arrow never fitted and every row truncated both
  ends — "Everyday C… → Home Mort…" — on a wide screen with hundreds of spare
  pixels sitting unused in the description column beside it. The text columns
  share the available width now, and nothing truncates at 1400px.

- **The amount looks like the point of the row**, because it is. It was the
  smallest thing on a line whose description was larger and whose colour it
  was carrying. Categories became chips so they read as labels rather than as
  more of the same sentence, the space between columns grows with the window,
  and each row carries a small coloured dot for its type — previously the only
  way to tell a transfer from a spend was the colour of a figure at the far
  right of the row.

- **"Quick add" and "New" are one button: Add.** They were two doors to the
  same intent. It opens the same panel the dashboard uses, and the panel ends
  in a link to the full form for splits, foreign amounts and receipts — a
  control you can find rather than a sentence you have to finish reading.

- **A narrow row names the account you wanted.** A transfer showed its source,
  which is the account you are already looking at; it shows the destination.

- **The phone layout starts with data sooner.** The header stopped dumping its
  controls onto a line of their own beneath a two-line heading; the subtitle
  gets the page width instead of the ~190px the buttons left it, so it no
  longer wraps to report "page 1 of 1"; the type filter and Save view share a
  row; the page totals stay on one line; and Export is its icon. 328px of
  chrome before the first transaction, down from 388.

### Removed

- **The Comfortable/Compact row-density setting**, from the transaction list
  and from Settings → Preferences. It did work — 56px against 40px, measured —
  but the content inside the row did not change with it, so the difference was
  imperceptible, and a control nobody can perceive is chrome above a list
  people came to read. The stored column is left in place rather than taking a
  destructive migration for a cosmetic change.

### Fixed

- **An overlay no longer discards what you typed** if you dismiss it by
  accident: sheets keep their contents rather than rebuilding them each time
  they open.

### Known issues

- **The dashboard's Add button can stay on "Adding…".** Unchanged from 0.7.0,
  and now better understood: 0.7.0 recorded this as happening "only inside a
  Sheet", which was wrong. The same panel on the transactions page confirms and
  clears in under half a second, so the panel is not the cause — something
  about the dashboard page itself is. The transaction is written correctly
  either way.

## [0.7.0] - 2026-09-21

**The design system is complete, transactions can be retyped, and a stale
session no longer traps the browser in a redirect loop.**

### Added

- **The last five UI primitives** — Sheet, Popover, Tooltip, Tabs and Table —
  each because something had already hand-rolled it badly. The mobile nav
  drawer had a backdrop and an Escape key and nothing else, so Tab walked out
  of the open drawer onto the page behind and a keyboard user could focus links
  they could not see. The notification inbox could only be closed by clicking
  the bell again. The same tab markup had been copied into eight detail pages
  and drifted — one copy had lost its `aria-label`, another its `aria-current`,
  and none scrolled at 390px, so the later tabs on a rule page were simply
  unreachable. Seven hand-typed tables became one primitive that adds a
  focusable scroll region, without which a keyboard user could not reach the
  columns past the fold.

- **Change a transaction between expense, income and transfer.** Firefly's own
  UI has this; ours did not, so correcting a mistyped transaction meant
  deleting and re-entering it and losing its attachments, its tags and its id.

- **Subscriptions and rules are wired together, both ways.** A subscription now
  has a Rules tab listing what automates it and a button that opens the rule
  builder already filled in; a rule links back to the subscription it feeds,
  and the rules list names it. The rule builder picks a subscription from a
  list rather than asking you to type its exact name.

- **Record a transaction from the dashboard** — a header button on desktop, a
  floating button on mobile. See Known issues.

- **Any date range, not just the last two years.** The picker stopped at "last
  year", so a three-year-old ledger had most of itself unreachable from the
  interface. Earlier calendar years and an explicit custom range are now
  offered, and a range is named the way a person would say it: "2024", "March
  2024", or "1 Mar 2023 → 30 Jun 2023".

- **An HTTP access log on stdout**, nginx-style, so `docker logs` answers who
  hit what and whether it worked. Query values that could be credentials are
  redacted before anything is written — `/verify-email/confirm?token=…` and
  `/reset-password?token=…` carry single-use account-takeover tokens, and a log
  is the most-forwarded artefact a deployment produces. The referer gets the
  same treatment, because a browser sitting on a reset URL sends it whole on
  every request that follows. `ACCESS_LOG=false` silences it;
  `ACCESS_LOG_TRUST_PROXY=true` when a reverse proxy really is in front.

- **"Try again" on the broken-connection banner.** The app already re-probed
  in the background every hour, so a recovered connection did clear itself —
  eventually. An hour of a banner saying the ledger is unavailable, offering
  only a link to a page that repeats the same stale word, is not a recovery
  story.

### Fixed

- **A stale session cookie trapped the browser in an endless redirect.**
  Reported after deploying a new image; reproduced at nineteen hops before
  Chrome gave up. Deploying was never the cause — it is simply when many
  long-idle tabs reload at once. Middleware treated the presence of a session
  cookie as proof of a session, which it cannot verify because it runs on the
  edge with no database, and the app's own guard disagreed with it forever. The
  decision now sits where the session can actually be checked, and the sign-in
  page says your session ended rather than leaving you at an unexplained login
  form.

- **A revoked Firefly token was reported as an unreachable server**, sending
  people to check a server that was answering perfectly. The error carried the
  right code all along; nothing read it.

- **Opening any overlay stole focus back on every re-render.** Typing in a
  field, a pending flag flipping, a parent re-rendering — each silently moved
  focus to the close button.

- **The date-range button had no accessible name on a phone.** Its label is
  hidden below `sm` and both icons are decorative, so a screen reader announced
  "button" for the one control every figure on the page depends on.

### Known issues

- **The dashboard's quick-add button can stay on "Adding…".** The transaction
  is written correctly and appears on reload; the confirmation does not arrive.
  It happens only in that panel — the same form elsewhere in the app is
  unaffected. Six causes were investigated and ruled out; the findings are
  recorded in the source so the next attempt does not repeat them.

## [0.6.5] - 2026-09-20

**The demo seed works on instances that do not ship your currency.**

### Fixed

- **Seeding a demo in a currency the Firefly instance lacks built nothing.**
  Firefly ships a fixed currency list and it is not identical on every
  instance — BDT is present on some and absent on others. Where it is absent,
  `POST /v1/currencies/{code}/enable` answers `404`, because the route binder
  cannot resolve a code that has no row. The seed warned about that, printed
  `currency: BDT (enabled, primary)` regardless, and then failed hundreds of
  lines later with `The selected currency code is invalid` on the first
  account, so the reported cause and the real one were nowhere near each
  other. The seed now creates the currency when the instance does not have it,
  and a failure to enable or make it primary stops the run instead of being
  warned about — a demo seeded in the wrong currency renders a dashboard of
  zeroes, with every figure present and none of them found.

- **No demo had any piggy banks.** They were posted with
  `accounts: [{ id }]`, a spelling Firefly's schema accepts and its validator
  rejects with `accounts.0.account_id field is required`. All three failed on
  every run while the seed reported `piggy banks: 3`. The field is
  `account_id`, and the count is now counted rather than assumed.

  Verified against Firefly III 6.5.5 by removing BDT from
  `transaction_currencies` and seeding a freshly registered user: the currency
  is created, 682 transactions post, and three piggy banks read back in BDT.

## [0.6.4] - 2026-09-20

**The demo tools now work where you actually need them: inside the container.**

### Fixed

- **Setting up the demo on a deployed container was impossible.** The
  instructions said to run `pnpm demo:seed`, which cannot work in the shipped
  image: it has no `scripts/` directory, no TypeScript and no package manager,
  and it runs as a user that cannot write to `/app`, so even bootstrapping
  `pnpm` fails with a permission error. The demo tools now ship prebuilt
  alongside the migrator and run with plain `node`:

  ```sh
  node dist/demo-seed.cjs --reset
  node dist/demo-account.cjs
  ```

  Verified by running both inside the production image as its non-root user.
  The README and the TrueNAS deployment notes carry the corrected commands.

## [0.6.3] - 2026-09-20

**There is a demo now.** A shared account with three years of invented data, so
anyone can look around before installing anything.

Upgrading from `0.6.x` needs no action — the demo is off unless you configure
it.

### Added

- **A demo account.** Set `DEMO_EMAIL` and `DEMO_PASSWORD` and the sign-in page
  offers "Try the demo", signing in to a shared account with 682 transactions
  across 36 months: current, savings, credit-card and mortgage accounts,
  budgets with monthly limits, subscriptions, piggy banks and tagged holidays.
  Enough history for the reports, the net-worth chart and budget pacing to
  actually show something.
- **Two commands to build it.** `pnpm demo:seed` fills a throwaway Firefly III
  instance; `pnpm demo:account` creates the app-side account that reads it.
  `DEMO_CURRENCY` picks the currency, sets it as the instance's primary, and
  scales the amounts so the figures read as plausible in it.
- **The demo can do everything except break itself.** It can add and edit
  transactions, budgets and rules — that is the point of it — but it cannot
  change the Firefly connection, use the danger zone, alter its own
  credentials, delete itself or unlock destructive operations. Those are the
  five things a published password would otherwise put at risk. Visitors get a
  banner saying the figures are invented and the account is shared.

### Notes

- The demo ledger is rebuilt by running `pnpm demo:reset`; there is no
  scheduled reset yet.
- **`demo:seed --reset` destroys the target ledger.** Point it only at an
  instance you are happy to lose.

## [0.6.2] - 2026-09-20

**Every page got 56 kB lighter.** `0.6.1` was tagged but never published — its
build failed — so this supersedes it and carries everything that was in it.

Upgrading from `0.6.0` needs no action.

### Fixed

- **The error-reporting SDK was downloaded by every visitor, even with error
  reporting switched off.** It was imported unconditionally, so roughly 56 kB
  of compressed JavaScript shipped on every page of every install — and the
  default install has no Sentry DSN configured and never used a byte of it. It
  now loads only when reporting is actually turned on, and even then after the
  page is interactive rather than before.
- **The release build could not complete.** The size check compares each page
  against a recorded budget; that budget had been recorded from an incremental
  local build that happened to omit the SDK above, so a clean build measured
  every page as over budget. Recording it now requires a from-scratch build.

### Added

- Everything from the unpublished `0.6.1`: the sign-in page doubling as a
  landing page, and the container image moving back to a supported Node after
  an automated update had left it on one that could not build.

## [0.6.1] - 2026-09-20

**A front door, and a base image that builds.** Signing in is now the landing
page, and the production image is back on a supported Node.

Upgrading from `0.6.0` needs no action.

### Added

- **The sign-in page is now the landing page.** It explains what Firefly Studio
  is to someone arriving for the first time, without getting in the way of
  someone who just wants to sign in: on a phone the form is the first thing on
  screen and the explanation sits below it, and on a wide screen they are side
  by side. Static markup and CSS — no images, no extra JavaScript.

### Fixed

- **The container image would not build at all.** An automated dependency
  update moved the base image to Node 25, which no longer includes the tool the
  build uses to install dependencies. The image is on Node 24 LTS now, which is
  supported into 2028, and the build is verified by running the container
  rather than only building it. **This is the reason to take this release:
  `0.6.0`'s image was the last one that built.**
- **Two checks had stopped protecting anything.** A dependency update had
  silently disabled the linter — it was failing to start rather than failing on
  a rule — and another had put the TypeScript definitions a major version ahead
  of the Node that actually runs, which lets code typecheck and then fail in
  production. Both are pinned to the versions that match what ships, with the
  reasoning recorded so they are not "upgraded" again by accident.

### Changed

- Dependency updates for Sentry, TanStack Query, Lucide icons, Prettier and the
  GitHub Actions used by the build.

## [0.6.0] - 2026-09-20

**Installable, and considerably more honest.** Firefly Studio can now be
installed as an app, tells you when it cannot reach your ledger instead of
pretending there is nothing in it, and asks before it deletes anything in its
own voice rather than the browser's. Several figures that were quietly wrong
are now right.

Upgrading from `0.5.x` needs no action. The container applies its own
migrations on boot, and no configuration changed.

### Added

- **Install it like an app.** A web manifest and a service worker: Firefly
  Studio can be added to a phone's home screen or installed on a desktop, where
  it runs without browser chrome. Offline, it shows a proper offline page
  rather than a browser error.
- **Nothing of yours is cached.** The offline support deliberately stores only
  the app's own files — never your balances, transactions or any page that
  needed a login. A cached dashboard would outlive signing out and be readable
  by the next person to open the laptop. Signing out clears the cache anyway.
- **Pages tell you what went wrong, and what to do.** Nine kinds of failure,
  each with its own explanation and its own next step: an unreachable instance
  offers a retry, a revoked token offers to reconnect, a rate limit tells you
  to wait. "Something went wrong. Try again." is the right answer to none of
  those.
- **Empty lists explain themselves** and offer the one action that fills them,
  instead of a bare "No budgets yet."
- **Faster navigation.** Pages now show their layout immediately on click
  rather than waiting for the server, and the app prefetches where you are
  likely to go next — without touching your Firefly instance to do it.

### Fixed

- **The dashboard reported spending backwards.** A period where your spending
  had fallen showed "Spent ↑ 48.7%" in green: the arrow said one thing, the
  colour another, and your ledger a third. Every comparison tile now states the
  direction and the judgement correctly, and spending less is no longer
  reported as spending more.
- **"Transactions without budget" was unusable on a phone.** The description
  ran straight through the amount, and every date in the list was blurred by
  the hide-balances setting — dates are not balances. Both fixed.
- **Hide balances stopped hiding the wrong things.** It was blurring dates,
  percentages, row counts, the number of selected transactions, and the box you
  type a two-factor code into. It now blurs amounts, which is what it is for.
- **Confirmation dialogs are part of the app now.** The nineteen "are you
  sure?" prompts were the browser's own, which in an installed app look like
  something else entirely is asking. They are dialogs in the app's voice, and
  they can be dismissed with Escape.
- **The command palette could not be closed with a keyboard.** It showed an
  "ESC" hint that had never been connected to anything.
- **Contrast fixes** in the report heat grid, on coloured badges, and on the
  warning badge that appears when a connection is unhealthy — all of which
  failed the 4.5:1 minimum in one theme or the other.
- **Progress bars no longer paint outside their own track** when a budget is
  over 100% — one envelope in testing was at 824%.
- **A Firefly instance at an IPv6 address** reported "could not resolve"
  instead of the real reason.

### Changed

- Amount fields across the app now share one control: they refuse to be
  changed by a stray scroll wheel, keep their digits aligned, and never turn a
  typed comma into a silently empty value.
- Every chart draws from one shared theme, so tooltips, axes and series colours
  are identical everywhere and correct in both light and dark.
- Every dropdown is the same control, which on a phone means the native picker
  rather than a list pinned to the top of the screen.

### Security

- Dependency and secret scanning now run on every push, and the coverage gate
  rose from 70% to 80% and grew to cover the proxy allowlist, the cache
  invalidation, the SSRF guard and the CSRF check.

## [0.5.1] - 2026-09-20

### Added

- Transactions without budget: select withdrawals and assign a budget to
  all of them in one action, with the same sticky bulk toolbar as the
  uncategorised inbox. The toolbar is now a shared component both pages
  use.

## [0.5.0] - 2026-09-20

**A licence, a hardening pass, and the app's own preferences.** Firefly Studio
is now AGPL-3.0-or-later — until this release there was no `LICENSE` file at
all, which legally meant all rights reserved for an image anyone could pull.
Alongside it: a Content-Security-Policy, CSRF protection on the write
endpoints, a test suite for the SSRF guard, a preferences page, and an
accessibility gate the whole app now passes.

Upgrading from `0.4.x` needs no action. The container applies its own
migrations on boot, and no configuration changed.

### Added

- **A licence.** [AGPL-3.0-or-later](LICENSE), matching Firefly III. The
  practical consequence: run a modified copy for other people and you owe them
  its source. Run it unmodified, for yourself or inside your organisation, and
  you owe nothing. The sidebar now links to the source, which is what §13 of
  that licence expects a networked app to do.
- **Preferences** (Settings → Preferences). Theme, regional format, row
  density, which page signing in opens, whether balances start hidden, and a
  reduce-motion switch for devices whose system has no such setting. These
  follow your account rather than the browser, so they apply wherever you sign
  in.
- **A Content-Security-Policy** with a per-request nonce, alongside the HSTS,
  `frame-ancestors 'none'`, COOP/CORP and `nosniff` headers already in place.
- **CSRF protection** on the endpoints that write, as a second control beside
  the `SameSite=Lax` session cookie.
- **[docs/SECURITY.md](docs/SECURITY.md)** — how to report a vulnerability
  privately, what is in scope, and the hardening that has **not** been done
  yet, named item by item. Worth reading before you expose this to a network
  you do not control.
- **An accessibility gate.** `pnpm check:a11y` runs axe-core over 19 routes in
  both light and dark, and fails on any WCAG 2.1 A/AA violation. The app
  currently has none.
- **Text alternatives for every chart.** Each one now announces a one-line
  summary and carries the figures it draws as a table for screen readers,
  instead of being an unlabelled picture.

### Fixed

- **The number format you chose during setup had never done anything.** The
  wizard stored it in one place and every page that formats a date or a figure
  read another, which nothing ever wrote. Both are now the same value, and it
  is editable in Preferences.
- **The command palette could not be closed with a keyboard.** It showed an
  "ESC" hint that was connected to nothing, so the only way out was clicking
  the backdrop — no way out at all if you were not using a mouse. Escape now
  closes it and returns focus where it was.
- **A Firefly instance at an IPv6 address reported the wrong error.** The
  address guard did not recognise a bracketed IPv6 literal, so it fell through
  to a DNS lookup and told you the host could not be resolved, for an address
  it had actually decided to refuse.
- **Colour contrast in two places.** Amounts printed on the busiest cell of a
  report heat grid, and the coloured badges throughout the app, both fell below
  the 4.5:1 minimum in one theme or the other.
- **Balances no longer flash before being hidden.** The hide-balances
  preference is applied while the page is rendered rather than by the browser a
  frame later.

### Changed

- **The README** is a project front page rather than a status note. It had
  described the project as `v0.2.0-alpha.1` with automation "not started",
  which stopped being true six releases ago.
- Signing in takes you to your chosen landing page instead of always the
  dashboard.

## [0.4.5] - 2026-09-19

### Fixed

- Uncategorised inbox: the bulk "Set category" action submitted the form
  without the selected transaction ids, so applying a category always
  failed with "Select at least one transaction." Also removed two dead
  document events dispatched by the page.

## [0.4.4] - 2026-09-18

### Added

- **The app finally has icons.** The browser tab, bookmark, and home-screen
  icon are the brand mark the app already uses — the flame, white on brand
  blue — as a multi-size `favicon.ico` (16/32/48), a scalable SVG, a 512px
  PNG, and a 180×180 Apple touch icon. No favorites or bookmarks show a
  blank tile anymore.

### Fixed

- **Icons work signed out, too.** The session middleware treats the
  generated icon routes like pages, so a logged-out visitor's browser was
  being redirected to sign-in instead of receiving the favicon — exactly
  on the screens where a tab icon matters most. The icon routes are now
  exempt from the auth gate, same as `favicon.ico` always was.

## [0.4.3] - 2026-09-18

### Fixed

- **Removing your last Firefly connection no longer leaves the app broken.**
  The "setup finished" flag stays set forever once onboarding completes, so
  after deleting a connection every page tried to read a ledger that no
  longer existed. Zero connections now means the onboarding state: the app
  takes you back to the connection wizard — the managed instance and the
  connect-your-own path both there — instead of erroring on every click.
  Your account, preferences and any other connections are untouched.
- **There is always a way to add an instance.** "Add another instance" only
  existed inside the instance switcher, which appears once you have two —
  so after removing a connection there was no way back in. Settings →
  Connections now has an "Add a Firefly instance" button, always.
- **Deleting the default connection promotes the next survivor** (the one
  you touched most recently) instead of leaving the choice to accident.
- **Reconnecting a managed instance from Settings drops you straight into
  the app.** It used to report "Connected." and leave you on the settings
  page with everything still broken until the next navigation. Your
  preferences are kept — the wizard no longer resets number formats, date
  formats or featured accounts when it runs again.
- **Removing your only connection now says so** before you confirm, instead
  of a promise that everything is fine.

## [0.4.2] - 2026-09-18

### Fixed

- **Confirming your email address no longer shows an error.** The link worked —
  the address really was confirmed — but the page it landed on reported
  something had gone wrong, because signing you in at that moment is not
  something the page was allowed to do. Confirmation now happens on its own
  route, signs you in properly, and takes you straight to setting up your
  Firefly III connection. Links already in your inbox still work.

### Added

- **The version you are running is shown** at the bottom of the navigation, so
  "which build is this" has an answer without opening a terminal.

## [0.4.1] - 2026-09-18

Three fixes, no new features.

### Fixed

- **The light theme is usable.** It had no surface hierarchy: the page and the
  cards on it were within one percent of the same white, so cards, the sidebar
  and the background collapsed into a single sheet with hairline borders doing
  all the work. The page is now a soft grey that white cards sit on top of,
  borders and input edges are strong enough to see, and every colour that
  carries meaning — income, expense, transfer, warning — is dark enough to read
  as text on white. Warning text was the worst of them at 2.54:1, below the
  accessible minimum; it is now 5.40:1. Every token pair was measured, and the
  light palette now passes the same twenty checks the dark one already did. The
  dark theme is unchanged.
- **Browser controls follow the theme.** Select menus, date pickers, scrollbars
  and autofill were rendered by the browser in whatever scheme the operating
  system was set to, so a light page could hand you a dark date picker.
- **Amounts no longer disagree about the currency.** The primary currency was
  read once when you connected your Firefly instance and never again. If you
  changed it afterwards, some screens kept showing the old one while others
  showed the new one. It now follows the instance, and corrects itself within
  five minutes of a change made in Firefly III directly — immediately, if the
  change is made here.

### Changed

- Only a version tag publishes a container image. Pushing a branch and its tag
  together started two runs for one commit and both of them published; the
  branch's run is now a check, not a release.

## [0.4.0] - 2026-09-18

**Automation.** Milestone M6 is complete: rules, recurring transactions, tags,
currencies and exchange rates, transaction links, and administration of the
Firefly instance you are connected to. Everything here was exercised against a
live Firefly III 6.5.5, not just typechecked.

Upgrading from `0.3.0` needs no action for the app itself — the container
applies its own migrations on boot. If you run the bundled development stack,
see **Upgrade notes** below, because the compose file changed.

### Added

- **Rules, with a visual builder.** Compose a rule out of conditions and
  actions: all 36 of Firefly's trigger keywords and all 21 composable actions,
  not a convenient subset. Invert any condition, require all or any of them,
  stop processing after a match. Rules live in groups, which run in order.
- **A dry run before you commit.** Every rule shows exactly which transactions
  it would touch, over any date range, changing nothing. Run a rule or a whole
  group over your history when you are satisfied.
- **Recurring transactions.** Describe rent, salary or a standing order once
  and Firefly creates it on schedule — daily through yearly, with skips,
  weekend handling and nth-weekday-of-month. A forecast lists what is coming,
  and you can create one by hand without waiting for the date.
- **Tags.** A list and a cloud weighted by what each tag actually cost, spend
  and income per tag, optional dates and locations, and tagging or untagging
  many transactions at once.
- **Currencies and exchange rates.** Enable, disable or change the primary
  currency; add your own; record what one currency was worth in another on a
  date.
- **Transaction links.** Connect a refund to its purchase, or a reimbursement
  to what it repays.
- **A managed Firefly III instance (optional).** Point `MANAGED_FIREFLY_URL` at
  an instance this deployment operates and onboarding gains a one-click choice:
  an account is created for each user and their access token minted, so nobody
  has to find a Personal Access Token by hand. Users can still connect their own
  instance, and can move between the two whenever they like — the link between
  an account here and its ledger there is permanent, so switching back always
  returns you to the same data. See `.env.example`; the instance must accept
  registrations, so keep it off the public internet.
- **A settings section for the connected instance.** Its version, the account
  you are signed in as, its preferences, and — for instance owners — its users,
  financial administrations and configuration.
- **A danger zone.** Delete a whole class of records from the connected
  instance, behind a password re-confirmation, a typed phrase naming exactly
  what goes, and an audit entry written whether it succeeds or fails.
- **A way out of onboarding.** Signing in to the wrong account no longer means
  clearing cookies: every step of the wizard now offers a sign out.

### Changed

- Settings moved out of the sidebar into a tabbed section behind a gear in the
  header. It is somewhere you visit and leave, not one of the ledger views.
- CI and Release are one pipeline. A release used to take about forty minutes,
  most of it emulating `linux/arm64` through QEMU; each architecture now builds
  on a runner of its own and the gate runs beside the image build rather than
  before it.

### Fixed

- **The development stack could not start without mail configured.** Docker
  Compose cannot express "leave this unset", so an absent `SMTP_PORT` arrived as
  an empty string and failed validation. An empty value now means absent.
- **Destructive operations were unreachable.** The step-up re-authentication
  they require existed as a check with nothing able to grant it, so every
  guarded operation was refused unconditionally.

### Known limitations

- **Exporting data does not work on Firefly III 6.5.5.** All nine of its CSV
  export endpoints return a server error (`Cannot instantiate abstract class
League\Csv\AbstractCsv`) — a broken dependency inside Firefly that this app
  cannot work around. Export from Firefly III's own interface meanwhile.
- Rules and rule groups render in the order Firefly runs them, but cannot yet be
  reordered from here.

### Upgrade notes

The bundled development stack no longer runs a second PostgreSQL for Firefly
III; it shares the app's, in a database of its own. Existing data is not read
from the old volume, so move it across before switching:

```bash
docker compose exec -T firefly-db pg_dump -U firefly -d firefly \
  --no-owner --no-acl > firefly.sql
docker compose exec -T postgres psql -U firefly_studio -d firefly_studio \
  -f /docker-entrypoint-initdb.d/00-init.sql
docker compose exec -T postgres psql -U firefly -d firefly < firefly.sql
```

Then `docker volume rm firefly-studio_firefly-db-data` once you are satisfied.
This affects the development stack only, not deployed containers.

## [0.3.0] - 2026-09-18

**The first stable release.** Milestones M0–M5 are complete: you can sign up,
attach a Firefly III instance, and run the whole money-management and reporting
surface against it. Everything here was exercised against a live Firefly III
instance, not just typechecked.

Upgrading from `0.2.0-alpha.1` needs no migration steps beyond the usual — the
container applies its own migrations on boot. Nothing in your Firefly III ledger
is touched.

### Added

- **Two-factor authentication.** Enrol an authenticator app, confirm with a
  code, and get ten single-use recovery codes. Enrolment does not take effect
  until you have proved the code works, so a mis-scanned QR cannot lock you out.
- **Security settings.** See every device signed in to your account with its
  last-seen time, and sign any of them out immediately. Read the full activity
  trail, including failed sign-in attempts. Close your account, behind your
  password and a typed confirmation.
- **Real email.** Verification and reset links can now go out over SMTP (which
  covers SES) or Resend. The default is still the server log, so evaluating
  Firefly Studio needs no mail provider — but a transport that is configured
  incorrectly now fails at startup instead of silently dropping every message.
- **Optional breached-password checking** against Have I Been Pwned. Off by
  default; when on, only the first five characters of a hash leave the server,
  and an outage can never block sign-up.
- **Multiple Firefly instances.** Attach more than one and switch between them
  from the header. Connections are re-checked in the background, and a broken
  one now says so in a banner that distinguishes an expired token from an
  unreachable server, because those need different fixes.
- **Bulk editing.** Select transactions — individually, by day, or the whole
  page — and set a category, budget or tags on all of them, or delete them. A
  partial failure reports how many actually applied.
- **Quick add.** Record a simple transaction without leaving the list; the
  accounts stay filled in so a run of entries is fast.
- **Export** the current view, or just your selection, to CSV.
- **Search operators** with autocomplete — `category_is:`, `amount_more:`,
  `date_after:` and twenty more — plus recent searches. Firefly answers an
  unrecognised operator with an empty result rather than an error, so a typo
  looks exactly like "you have none of those"; the search box now warns before
  you run it.
- **Attachment manager.** Every receipt in one place, with previews for images
  and PDFs, renaming, and filtering. On a phone you can photograph a receipt
  directly, and it is compressed before upload.
- **A progress bar** across the top during page loads.

### Changed

- The transactions list scrolls with the page instead of inside its own box,
  keeps its column headers visible, and is far easier to use on a phone — the
  checkboxes are now finger-sized and the bulk-action bar fits the screen.
- Documentation moved into `docs/` behind an index, and the README now
  describes what the app actually does.

### Fixed

- **`position: sticky` never worked anywhere in the app.** The page shell made
  every sticky element measure against the wrong container, so the app header
  scrolled off the top of every page instead of staying put.
- Renaming an attachment kept showing the old name for up to a minute.
- Settings was unreachable until you had connected a Firefly instance, so
  anyone who abandoned setup could not reach it to delete their own account.
- The date range picker silently overrode a date operator typed into search.

### Removed

- **Webhooks are no longer planned.** Firefly III already has a screen for them
  and owns the delivery log, the retry attempts and the failure states, so a
  second interface over the same data could only be a worse copy of it.
  Configure webhooks in Firefly III directly — they keep working, because
  Firefly fires them, not this app. The proxy now refuses those endpoints
  rather than leaving them open for a feature that does not exist.

### Known gaps

- Automation — rules, recurring transactions, tags and currencies — is M6 and
  not built. Those pages are marked in the navigation.
- Scheduled report emails need a job runner and are not built.

## [0.2.0-alpha.1] - 2026-09-17

Reporting. This is the release that makes Firefly Studio worth opening instead
of Firefly III's own UI.

### Added

- **Ten reports** under a shared shell that keeps your period, account scope and
  display currency as you move between them, all encoded in the URL so any
  report is linkable and prints to what is on screen.
  - **Net worth** — assets against liabilities over time with the net line on
    top, and every account's opening balance, closing balance and contribution.
  - **Income vs expense** — monthly bars with a running net, savings rate, and
    your largest income sources and expense destinations.
  - **Categories** — a treemap by share, ranked spending and income, and a
    twelve-month grid.
  - **Budgets** — planned against actual with variance and usage bars, what you
    spent outside any budget, and a twelve-month adherence grid.
  - **Accounts** — money in, money out and transfers per asset account, with
    transfers keeping their direction.
  - **Tags** — spend by tag over the period and month by month.
  - **Subscriptions** — annualised recurring cost, what you actually paid, and
    everything spent outside a subscription.
  - **Cash flow** — a Sankey of income sources, through your accounts, into
    spending categories.
- **Custom report builder.** Pick a measure, a grouping and a chart; save it,
  name it, and pin it to your dashboard.
- **Export.** CSV from any report — generated from the rows on screen, so it
  cannot disagree with what you were looking at — and a print stylesheet that
  turns any report into a clean PDF via your browser.
- **Drill-through.** Every row of every breakdown links to the transactions
  behind it. The transaction list now understands category, budget and tag
  scoping, not just account, and names the active scope so a filtered list
  never looks mysteriously short.

### Fixed

- Three report pages could be scrolled sideways on a phone. Hidden
  screen-reader text inside right-aligned amounts was escaping its scroll
  container and dragging the page with it.
- The net-worth report could show an account's share of the total as more than
  100% when another account was overdrawn.

### Notes

- Report totals are taken from the same endpoints Firefly's own reports use,
  and were checked against them across several periods.
- Figures in different currencies are never added together. Where a report
  cannot include an amount, it says so rather than quietly under-reporting.

## [0.1.0-alpha.1] - 2026-09-17

First published build. Firefly Studio is usable end to end against a real
Firefly III instance, but this is an alpha: expect gaps, and do not point it at
a ledger you cannot afford to have written to by mistake.

### Added

- **Accounts, authentication and setup.** Email sign-up with hand-rolled
  sessions, and a connection wizard that probes a Firefly III instance,
  verifies its version and stores the personal access token encrypted with
  AES-256-GCM. The token never reaches the browser.
- **Dashboard.** Net worth, earned, spent and balance against the selected
  period with period-over-period deltas, a net-worth-over-time chart, top
  spending categories, recent transactions, upcoming bills, savings goals and
  budget progress.
- **Accounts.** Grouped by what the account actually is — your money, payees,
  income sources, Firefly's own internals — with search, archived toggle and
  net worth / assets / liabilities tiles. Per-account detail carries a balance
  chart, period change, money in and money out.
- **Transactions.** Virtualised grid grouped by day with per-day nets, filters
  and free-text search, saved views, and full create / edit / duplicate /
  delete with splits and attachments.
- **Budgets, categories, subscriptions and piggy banks.** List and detail views
  with limits, spending pace, annualised subscription cost, savings progress
  and on-track status, plus the writes for each.
- **Operations.** Multi-stage non-root production image, migrations applied on
  boot, `/api/health` and `/api/ready` endpoints, Redis-backed caching with tag
  invalidation, and a proxy whose allowlist is generated from the vendored
  Firefly III OpenAPI specification.

### Security

- `postcss` is pinned to `^8.5.28` for the whole tree. `next` 15.5.25 resolves
  it to 8.4.31, which carries two high advisories
  ([GHSA-6g55-p6wh-862q](https://github.com/advisories/GHSA-6g55-p6wh-862q),
  [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849)) —
  `sourceMappingURL` handling that can read arbitrary files. Nothing here
  parses untrusted CSS, but the audit is a gate worth keeping green.

### Notes

- Money is carried as a decimal string end to end and only formatted at the
  point of render; no figure is summed across currencies without saying so.
- Dates are parsed and rendered in the user's timezone, never the server's.
- Reports (M5) and automation — rules, recurring transactions, webhooks — are
  not built yet; those pages are marked in the navigation.

[unreleased]: https://github.com/jituboss/firefly-studio/compare/v0.11.0...HEAD
[0.11.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.11.0
[0.10.1]: https://github.com/jituboss/firefly-studio/releases/tag/v0.10.1
[0.10.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.10.0
[0.9.4]: https://github.com/jituboss/firefly-studio/releases/tag/v0.9.4
[0.9.3]: https://github.com/jituboss/firefly-studio/releases/tag/v0.9.3
[0.9.2]: https://github.com/jituboss/firefly-studio/releases/tag/v0.9.2
[0.9.1]: https://github.com/jituboss/firefly-studio/releases/tag/v0.9.1
[0.9.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.9.0
[0.8.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.8.0
[0.7.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.7.0
[0.6.5]: https://github.com/jituboss/firefly-studio/releases/tag/v0.6.5
[0.6.4]: https://github.com/jituboss/firefly-studio/releases/tag/v0.6.4
[0.6.3]: https://github.com/jituboss/firefly-studio/releases/tag/v0.6.3
[0.6.2]: https://github.com/jituboss/firefly-studio/releases/tag/v0.6.2
[0.6.1]: https://github.com/jituboss/firefly-studio/releases/tag/v0.6.1
[0.6.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.6.0
[0.5.1]: https://github.com/jituboss/firefly-studio/releases/tag/v0.5.1
[0.5.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.5.0
[0.4.5]: https://github.com/jituboss/firefly-studio/releases/tag/v0.4.5
[0.4.4]: https://github.com/jituboss/firefly-studio/releases/tag/v0.4.4
[0.4.3]: https://github.com/jituboss/firefly-studio/releases/tag/v0.4.3
[0.4.2]: https://github.com/jituboss/firefly-studio/releases/tag/v0.4.2
[0.4.1]: https://github.com/jituboss/firefly-studio/releases/tag/v0.4.1
[0.4.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.4.0
[0.3.0]: https://github.com/jituboss/firefly-studio/releases/tag/v0.3.0
[0.2.0-alpha.1]: https://github.com/jituboss/firefly-studio/releases/tag/v0.2.0-alpha.1
[0.1.0-alpha.1]: https://github.com/jituboss/firefly-studio/releases/tag/v0.1.0-alpha.1
