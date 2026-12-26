# LEARNING.md — Handoff notes for continuing this project

> **Read this before `PROJECT_PLAN.md`.** This file is the "why" and the "gotchas."
> `PROJECT_PLAN.md` is the "what" — the full plan, API inventory, and checkbox backlog.
> Together they should let a different AI assistant (Gemini, ChatGPT, a different Claude
> session, a human) pick this project up with no other context.

## 1.1.1 (2026-12-14)

- **A server action's refresh can stall.** After `revalidatePath('/', 'layout')`
  the reply arrives, but React sometimes leaves it unapplied until the next
  navigation (Next 15.5, root cause not found). Show the result optimistically;
  do not rely on the refresh for anything a person is watching.
- **Behind Cloudflare Tunnel and Nginx Proxy Manager** the last
  `X-Forwarded-For` hop is the tunnel. Fix it in the proxy
  (`set_real_ip_from` plus `real_ip_header CF-Connecting-IP`), not by trusting
  an earlier hop.

## 1.1.0 (2026-12-14)

Verified against a live Firefly III 6.7.15; none of it is in the API spec.

- **Budget limits need `start < end`.** Asking for a single day is a 422. Query a
  day either side and filter. A fail-soft read had hidden this: every budget
  detector was silently doing nothing.
- **Webhooks:** off by default (`allow_webhooks` is a database setting; the
  `ALLOW_WEBHOOKS` variable only seeds it). Firefly makes the secret and ignores
  any you send. The `Signature` header is `t=<seconds>,v1=<hex>`, HMAC-SHA3-256 of
  `<t>.<raw body>`. Delivery happens as the transaction is stored.
- **Two names for signing in.** Password sign-in records `auth.login`, the
  two-factor step `auth.signed_in`. Anything watching the audit trail needs both;
  the new-sign-in alert watched one and only worked for two-factor users.
- **A suggestion under a combobox is unclickable:** focus opens the list over it.
  Only a browser run showed it.
- Account ids repeat across Firefly instances; key per-account preferences by
  connection.

## 1.0.0 (2026-12-13)

Read this before the older sections below, which describe `v0.12.0`.

- E24, E25, E23-05 and E23-07 are done. Still open from P0/P1: translations and
  locale formatting (E21-07/08), the load test (E22-09), and the items blocked on
  Firefly III.
- **Every token-authenticated or background path must check the account is
  active** (`server/auth/active.ts`). `getSession` only covers the browser.
- **Account deletion is a soft delete, so nothing cascades from `users`.** A new
  credential table belongs in `server/auth/erase.ts`.
- **A new sealed column belongs in three places:** `server/crypto/contexts.ts`,
  `server/crypto/rotate.ts` and `docs/KEY_ROTATION.md`.
- **Requests to a user-supplied address go through `guardedFetch`,** never `fetch`.
- A local `.env` feeds `docker compose`, so a rehearsal of CI needs
  `--env-file /dev/null`. It once hid invalid default keys.

**Last updated:** 2026-09-30, at `v0.12.0`. Written by an outgoing AI coding assistant for whoever continues this work.

**0.12.0** closed the seven product P1s: the customizable dashboard (E3-12), onboarding presets
(E2-19), the product tour (E2-20), liability amortisation (E4-07), object-group assignment
(E9-05), the report reconciliation check (E14-15) and spec-generated request validation at the
proxy (E1-14). See `PROJECT_PLAN.md` §22 and §7d below.

**What changed before that (v0.9.4 → v0.11.8):** a Firefly Studio administrator role
with an `/admin` section (0.10.1), a two-band transaction list (0.10.0), PDF beside CSV on every
export (0.11.1), budgets that convert foreign-currency spending to the primary currency (0.11.2–
0.11.4), inactive accounts hidden from the dashboard (0.11.5), and three rounds of mobile overlay
positioning fixes (0.11.0, 0.11.6–0.11.8). None of it moved a backlog checkbox except E14-11's PDF
half. The account is `PROJECT_PLAN.md` §21 and the lessons are §7c below. Read §18.2 and §18.3 before
touching transactions, overlays or the session guard, because each entry there is a bug that
shipped.

## 1. What this project is, in three sentences

Firefly Studio is a from-scratch Next.js web client for **Firefly III** (an open-source
personal-finance server: https://firefly-iii.org). Firefly III already has an API and a
web UI; this project does **not** modify Firefly III itself — it's a separate app with its
own login system, own Postgres database, and own UI, that talks to a user's Firefly III
instance over its REST API using a Personal Access Token (PAT) the user supplies during
onboarding. The full plan, architecture, security model, and a 224-item backlog live in
[`PROJECT_PLAN.md`](PROJECT_PLAN.md) — that file is the source of truth; this file explains
what actually happened building the first four milestones of it.

## 2. Current state — read this first

**M0–M6 are done. M7 is nearly done. M8 has started.** `PROJECT_PLAN.md` §8 is the authoritative
backlog: **187 of 228 items**, every finished one checked with a note on what shipped, what was cut,
and why.

| Milestone | What it shipped                                                                                    | Status     |
| --------- | -------------------------------------------------------------------------------------------------- | ---------- |
| M0–M4     | Scaffold, auth, the proxy, dashboard, accounts, transactions, budgets/categories/bills/piggy banks | ✅ done    |
| M5        | Reporting: 8 standard reports, a custom builder, CSV/print export, drill-through                   | ✅ done    |
| M6        | Rules, recurring, tags, currencies, links, admin, danger zone                                      | ✅ done    |
| M7        | A11y audit, PWA, perf budget, prefetching, preferences, empty/error states, most primitives        | 🟡 mostly  |
| M8        | Licence, CSP, CSRF, SSRF tests, dependency + secret scanning, coverage gate                        | 🟡 started |

**What M7 still owes:** i18n (E21-07/08, deferred deliberately — it touches every string and nothing
depends on it), optimistic updates (E22-06, the largest single item left), a systematic responsive
pass (E21-11 — the Table primitive now has a card mode, so this is applying it rather than inventing
it), high contrast (E21-12) and a k6 load test (E22-09). **The five primitives are done** (E21-01).

**What M8 still owes:** key rotation for `APP_ENCRYPTION_KEY`, an ASVS pass, backup/restore and user
documentation, and the test infrastructure in E24 — MSW, Playwright e2e, a contract test. **That
test infrastructure is the highest-value thing left**, because it also unblocks running the
accessibility gate in CI, which today needs a seeded instance and so runs on demand.

**Blocked, and the plan records what unblocks each:** the export centre (all nine `/data/export/*`
endpoints return HTTP 500 on Firefly 6.5.5), ETag pass-through (Firefly sends no ETag on anything —
verified across six endpoints), OAuth sign-in and Firefly OAuth2 (need registered clients), the demo
instance, and scheduled reports (needs a job runner).

**Planned next: notifications and push (E27).** The plan is [`NOTIFICATIONS.md`](NOTIFICATIONS.md). Read its
§2.1 before touching `server/notifications.ts`: the current dedupe is per kind rather than per
entity, and the budget and bill alerts are produced inside page renders, so a read alert comes
back on the next visit.

### The gates you must keep green

There are now six, not one. All of them run in `.github/workflows/release.yml` except the last three:

```bash
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm audit                  # dependency advisories, moderate and above
pnpm check:bundle           # per-route gzipped JS against a committed budget
pnpm check:a11y             # axe over 19 routes in BOTH themes — needs a running app
pnpm check:responsive       # horizontal overflow at 4 widths — needs a session cookie
pnpm check:reconcile        # report totals vs Firefly's own, to the cent — needs a live instance
```

`check:a11y`, `check:responsive` and `check:reconcile` are not in CI: they need a running app or a seeded Firefly.
Run them by hand before calling any UI change done. `check:bundle --update` rewrites the budget when
a rise is intended, which makes it a reviewable diff rather than a number nobody sees.

## 3. Before you write a single line — read these four files

1. **`PROJECT_PLAN.md`** — the whole plan. §7 is the authoritative Firefly API inventory
   (164 paths / 230 operations / 28 resource groups, generated from the real spec, not
   guessed). §8 is the backlog with every item's status. §12 is the definition-of-done
   checklist every item should pass. §13 and §14 are verification logs from M3 and M4 —
   read them, they document real bugs found by testing against a live Firefly instance.
2. **`adr/`** — four short architecture decision records explaining _why_ things are
   built the way they are, especially the two that deviate from what a first plan would
   assume:
   - `0001-two-tier-identity.md` — our own auth is separate from the Firefly connection
   - `0002-proxy-all-firefly-traffic.md` — **why the PAT never reaches the browser**
   - `0003-vendored-openapi-spec.md` — why the Firefly spec is committed, not fetched live
   - `0004-hand-rolled-sessions-instead-of-authjs.md` — **the plan originally said "Auth.js
     v5," but Auth.js forces JWT sessions when using the Credentials provider, which
     defeats server-side revocation. Sessions are hand-rolled instead (~150 lines,
     `server/auth/session.ts`). If you're used to reaching for Auth.js/NextAuth
     reflexively, don't — it was deliberately rejected here.**
3. **`CONTRIBUTING.md`** — the four _enforced_ (lint-blocked, not just conventions) rules,
   summarised in §5 below because they matter enough to repeat.
4. **This file.**

## 4. Tech stack (as actually built, not as originally drafted)

| Layer           | What it is                                                                                                                                    | Notes                                                                                                                                                                                                                                                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Framework       | Next.js 15, App Router, React 19, TypeScript strict                                                                                           | Server Components for reads, Server Actions for writes                                                                                                                                                                                                                                                                                                                   |
| Styling         | Tailwind CSS v4 + hand-built primitives in `components/ui/` (no shadcn CLI was actually run — the components were hand-written in that style) | Design tokens in `app/globals.css` as CSS custom properties, light+dark                                                                                                                                                                                                                                                                                                  |
| DB              | PostgreSQL 16 via Drizzle ORM                                                                                                                 | Schema: `server/db/schema.ts`. Migrations: `drizzle/` (committed, applied on container boot)                                                                                                                                                                                                                                                                             |
| Auth            | **Hand-rolled**, not Auth.js                                                                                                                  | `server/auth/session.ts`, `server/auth/actions.ts`. Argon2id via `@node-rs/argon2`                                                                                                                                                                                                                                                                                       |
| Firefly client  | Hand-written fetch wrapper, NOT auto-generated from the OpenAPI spec despite the ADR-0003 intent                                              | `server/firefly/client.ts` (the HTTP layer), `server/firefly/api.ts` (caching + auth layer used by Server Components), `server/firefly/types.ts` (hand-written response shapes — **verified against a live instance repeatedly because the OpenAPI spec's types didn't always match reality**, see §7 below) — **see the dead-code warning immediately below the table** |
| Cache           | Redis via `ioredis`, with an in-memory Map fallback if `REDIS_URL` is unset                                                                   | `server/firefly/cache.ts`, tag-based invalidation                                                                                                                                                                                                                                                                                                                        |
| Charts          | Recharts                                                                                                                                      | `components/charts/`                                                                                                                                                                                                                                                                                                                                                     |
| Tables          | TanStack Virtual (only for the transaction grid)                                                                                              | `app/(app)/transactions/table.tsx`                                                                                                                                                                                                                                                                                                                                       |
| Forms           | Native React Server Actions + `useActionState`, no react-hook-form                                                                            | Every write path follows the same pattern — see §6                                                                                                                                                                                                                                                                                                                       |
| Testing         | Vitest (722 unit tests in 46 files), an 80 % coverage gate in CI, Playwright for the responsive check and for driving Server Actions          | `lib/` is at ~95 % statements. Most of `server/` and the pages are still uncovered — see §8                                                                                                                                                                                                                                                                              |
| Package manager | pnpm                                                                                                                                          | `pnpm-workspace.yaml` has a build-approval allowlist because pnpm 9+ blocks postinstall scripts by default                                                                                                                                                                                                                                                               |

### ⚠️ Two files are named `types.ts` — they are not the same thing, and one is unused

- **`spec/generated/types.ts`** (27,000+ lines) is auto-generated by
  `pnpm spec:codegen` from `openapi-typescript`, straight off the vendored spec. **Nothing
  in the app imports it.** It was scaffolded in M0 as part of the original
  "generated client" intent (ADR-0003) but the actual resource work in M2–M4 used
  hand-written types instead, because the generated types are a mechanical, deeply-nested
  translation of the spec and were more friction than help for the ~10 fields any given
  page actually needs. It is regenerated correctly by `pnpm spec:codegen` (part of the
  M0 CI check) but is otherwise dead weight right now.
- **`server/firefly/types.ts`** is the one actually used everywhere (`Account`,
  `Transaction`, `Budget`, `Category`, `Bill`, `PiggyBank`, etc.) — hand-written, and
  **verified field-by-field against real API responses**, not derived from the spec file.
- **Decision to make, don't just inherit:** either (a) keep hand-writing types as new
  resources are added (matches everything done so far, keeps working around the
  spec-vs-reality mismatches in §7), or (b) actually wire up `spec/generated/types.ts` and
  delete the hand-written ones. (a) is the path of least resistance and what M0–M4 did in
  practice; (b) was the original plan and is still arguably the "right" long-term answer.
  This was never explicitly decided — it just happened this way under time pressure. Worth
  a deliberate call before M6 adds several more resources under either policy.

## 5. The four rules that are lint-enforced, not just documented

These exist because each has a specific, expensive failure mode already discovered once.
Read `eslint.config.mjs` if you want the actual rule definitions.

1. **Money is a string until rendered.** Firefly returns amounts as strings
   (`"-1234.56"`) on purpose, to avoid float precision loss. `Number()` and `parseFloat`
   are lint errors outside `lib/money.ts`. Use `lib/money.ts`'s `add`/`subtract`/`divide`/
   `toDecimal`/`formatMoney` (wraps `decimal.js`).
2. **Dates are parsed in the user's timezone, never the browser's.**
   `new Date('2026-03-15')` is UTC midnight, which is the _previous day_ west of
   Greenwich — this silently shifts transactions between months in date-range queries.
   `new Date(someString)` is a lint error outside `lib/date.ts`. Use `lib/date.ts`'s
   `parseFireflyDate` / `parseFireflyDateTime` / `formatDate` / `resolveRange`.
3. **The PAT never reaches the browser.** All Firefly reads happen in Server Components
   via `server/firefly/api.ts` → `fireflyGet`/`fireflyGetSafe`; all writes happen via
   Server Actions calling `fireflyWrite`, OR via the browser calling
   `/api/ff/[...path]` (the proxy route, `app/api/ff/[...path]/route.ts`), which injects
   the decrypted token server-side. Never construct a fetch to the user's Firefly
   `baseUrl` directly from a Client Component.
4. **Everything exported from a `'use server'` file becomes a public endpoint.** Not a
   lint rule, but it has the same weight. A helper cannot be exported from an actions
   file just to share it — that publishes it. `requestMeta` had to be moved to
   `server/auth/request-meta.ts` for exactly this reason.
5. **A `server-only` module must never be imported by a Client Component.** It throws at
   build time. Pure helpers a client needs (labels, formatters, parsers) belong in
   `lib/`, re-exported from the server module if server callers want one import — see
   `lib/audit-labels.ts` and `lib/password-strength.ts`.
6. **A new write path needs a cache tag in `tagsForPath`.** Attachment writes shipped
   with no tag, so a rename kept rendering the old title for a full TTL — the page
   revalidated correctly and then re-read stale cache. If you add a resource, add its
   tag, and add any tag it invalidates indirectly.
7. **Never use `overflow-x-hidden` on a wrapper — use `overflow-x-clip`.** CSS computes a
   `visible` axis to `auto` when the other axis is not `visible`, so `overflow-x: hidden`
   turns that element into a scroll container. On the app shell root this silently broke
   **every `position: sticky` in the app** — the header declared `sticky top-0` and
   scrolled off screen on every page, measured at top=-900px after a 900px scroll, and
   nobody noticed for five milestones. `clip` is the one value that clips horizontally
   without forcing the other axis. The same trap applies to any card wrapping a sticky
   child.
8. **The Firefly OpenAPI spec is vendored, not fetched live.** `spec/firefly-iii-v1.yaml`
   is committed. Run `pnpm spec:update` to check for a newer Firefly release (diffs it,
   won't silently overwrite). Run `pnpm spec:codegen` after updating to regenerate
   `spec/generated/operations.ts` (the path/operation registry used by the proxy's
   allowlist). **Caveat:** despite ADR-0003's intent, the actual TypeScript response
   types in `server/firefly/types.ts` are hand-written, not generated from this spec —
   see §7, this turned out to matter.

## 6. The pattern every CRUD resource follows — copy this, don't reinvent it

M3 and M4 each added a full CRUD resource (transactions, then budgets/categories/bills/
piggy-banks). They all follow **one pattern**. If you're adding M6's rules, recurring
transactions, or tags, replicate this exactly:

```
server/firefly/<resource>-actions.ts   — 'use server' Server Actions: create/update/delete
server/firefly/queries.ts              — add GET helpers here (fireflyGet/fireflyGetSafe wrappers)
server/firefly/types.ts                — hand-written response shape (VERIFY AGAINST LIVE API FIRST)
app/(app)/<resource>/page.tsx          — list page (Server Component, reads via queries.ts)
app/(app)/<resource>/<resource>-form.tsx — Client Component form, useActionState + useFormStatus
app/(app)/<resource>/new/page.tsx      — wraps the form for create
app/(app)/<resource>/[id]/page.tsx     — detail page, usually tabbed (?tab=... in the URL)
app/(app)/<resource>/[id]/delete-button.tsx — Client Component, confirm() + form action
```

Every write action:

- Reads `FormData`, builds a payload, drops empty/null fields (`compact()` helper,
  duplicated per-file — not shared, could be extracted to `lib/`)
- Calls `fireflyWrite(path, method, payload)` from `server/firefly/api.ts`, which
  auto-invalidates the right cache tags
- Calls `revalidatePath()` for the Next.js pages that show this data
- Returns `{ error }` on failure (shown via `FormMessage` from
  `components/auth/form-shell.tsx` — that file has generic form UI despite the
  "auth" name, it's shared across all forms in the app) or `redirect()`s on success

Nav links live in `components/app-shell.tsx` — new top-level sections need an entry there,
with a `milestone: 'M6'` (etc.) tag if not yet built (renders greyed out, links to
`/dashboard` instead — see the existing M6 entries for the pattern).

**A greyed-out entry is a promise, so only make one you can keep.** It is right for
something coming in a named milestone; it is wrong for anything blocked on
infrastructure or credentials, because the tag then names a milestone that can ship
without it. Two entries have been removed for this reason rather than left to mislead:
"Webhooks" (dropped from scope entirely, E17) and "Scheduled" (E14-13, still planned but
blocked on a job runner — re-add it when that lands).

## 7. The single biggest lesson: verify against a REAL Firefly instance, always

This is the most important operational lesson from M0–M4, worth repeating because it will
keep happening in M5–M8:

**Firefly III's actual API behavior differs from what you'd reasonably assume from field
names or the OpenAPI spec, repeatedly, in ways that only show up when you make a real
call.** Examples hit so far (full detail in `PROJECT_PLAN.md` §13 and §14):

- `GET /api/v1/about` — used for the very first onboarding probe — **requires
  authentication**. An unauthenticated call returns 401, not a friendly "here's the
  version" response. The onboarding flow had to be redesigned around this: a 401 with a
  JSON body is treated as "yes, this is a Firefly API," not as a failure.
- `DELETE` responses are `204 No Content` with an **empty body**. `JSON.parse('')` throws.
  This silently turned every successful delete into a reported failure until fixed.
- Account creation with `account_role: ccAsset` (credit card) **requires** two additional
  fields (`credit_card_type`, `monthly_payment_date`) that aren't required for other
  roles — Firefly 422s otherwise, with a somewhat helpful message.
- Piggy-bank creation requires `transaction_currency_code` (or `_id`) even though the
  OpenAPI spec doesn't mark it as strictly required at the type level — 422 without it.
- Piggy banks have **no deposit/withdraw endpoint**. The mechanism is `PUT` a new
  `current_amount` onto the `accounts[]` array entry; Firefly diffs it server-side and
  writes the corresponding event to `/piggy-banks/{id}/events` itself. This was
  discovered by testing directly, not by reading docs.
- `BudgetLimit.spent` and `Category.spent`/`earned` are **arrays** of
  `{sum, currency_code}` (one entry per currency in use), not a single string — matters
  a lot for anyone with a multi-currency ledger (see the dashboard currency bug below).
- `/chart/budget/overview` and `/chart/category/overview` return **one snapshot bar per
  resource for the whole date range**, not a time series — a different shape from
  `/chart/balance/balance` and `/chart/account/overview`. Don't assume all `/chart/*`
  endpoints share a shape.
- **Every `/insight/*` endpoint returns one entry per (resource, currency) pair.** A
  category with both EUR and USD spending comes back twice, with the same `id`. Summing
  the array adds euros to dollars and invents a number. `lib/reports.ts` handles this
  once — reuse it rather than re-deriving it per resource in M6.
- **Insight endpoints report expenses as negative** and only ever return ONE total for
  whatever range you hand them. There is no `period` parameter: a month-by-month table
  means one call per month (see the grids in the category/budget/tag reports).
- `/chart/account/overview` identifies accounts by **name only, no id**, so the name is
  the only key back to the account's type and its `include_net_worth` flag.
- **An unrecognised search operator does not error.** `/search/transactions` treats
  `catagory_is:Food` as literal text, which matches nothing — a typo returns a confident
  EMPTY result set that looks exactly like "you have no food spending". A nonsense
  operator and a real one with no matches both return 0, so you cannot tell them apart
  from the count. Every operator in `lib/search-operators.ts` was verified by finding a
  query that returns non-zero; anything outside that set is warned about in the UI.
- **Search values containing a space must be quoted.** `budget_is:Everyday spending`
  returns 0; `budget_is:"Everyday spending"` returns 68. Unquoted, the space terminates
  the operator and the rest becomes free text.
- **Search operators are ANDed**, so injecting your own `date_after:` alongside a user's
  silently narrows to the later of the two and makes their operator look broken.
- `/attachments` accepts **no filter parameters at all** — no `attachable_type`, no
  search. Filter after fetching.
- An attachment's `attachable_id` is the **journal (split) id**, not the transaction group
  id, so there is no reliable link from an attachment back to its transaction page.

**M6 added twelve more of these.** They are listed in full in `PROJECT_PLAN.md` §17.2; the
ones most likely to bite again:

- **`GET /rules/{id}/test` returns 0 matches unless `accounts[]` is supplied.** The spec
  calls it an optional filter that "limits" the test; omitting it tests NOTHING and
  answers 200 with an empty array. A rule matching 22 transactions reported 0. This is the
  single most dangerous kind of Firefly behaviour — a successful response that is silently
  wrong rather than an error.
- **A recurrence needs exactly one of `nr_of_repetitions` or `repeat_until`** — neither and
  both give the same 422, so there is no "runs forever" option to offer.
- **`POST /recurrences/{id}/trigger` takes a single `date`**; a start/end pair 500s.
- **`POST /exchange-rates` wants `from`/`to`**, not the `from_currency_code`/
  `to_currency_code` the GET response uses.
- **`/configuration` returns a bare array** with no `data` envelope — the only endpoint
  that does — and its values include objects, not just scalars.
- **`PUT /transactions/{id}` REPLACES a split's `tags` array rather than merging**, so any
  "add a tag" has to read-modify-write or it silently drops every other tag.
- **The Firefly API cannot set a user's password.** The User schema has no password field
  and Passport scopes token creation to the token-owner's own session, so there is no API
  path from admin credentials to a token for someone else. `server/managed-firefly` drives
  Firefly's registration form for exactly this reason — read its module comment before
  changing it, and re-run `preflightManagedFirefly()` after any Firefly upgrade, because it
  depends on Firefly's web pages rather than its documented API.

**Rule actions have a macro language, and the spec does not mention it.** Any action
value beginning with `=` is handed to Symfony's ExpressionLanguage with the transaction's
own fields in scope, so `='Bill for ' ~ substr(date, 0, 7)` writes "Bill for 2026-08".
Full detail in `PROJECT_PLAN.md` §20 and `lib/rule-expressions.ts`; the parts that will
catch someone out again:

- **`\=` is an escape, and Firefly adds it for you.** A value starting with `\=` is a
  literal, and Firefly writes the rest of it verbatim INCLUDING the equals sign — so the
  rule sets the description to the text of its own expression, which looks exactly like an
  expression that failed to run. `upgrade:600-rule-actions` rewrites every action value
  beginning with `=` to `\=` when an instance upgrades onto the expression engine, so a
  rule written before the upgrade arrives escaped and still looks correct in every UI that
  renders its value.
- **There are five functions, total**: `min`, `max`, `substr`, `strlen`, `strpos`.
  `CustomExpressionLanguage::registerFunctions()` overrides Symfony's and never calls the
  parent, so nothing else exists.
- **`tags` is an array and using it 500s the whole transaction** with "Array to string
  conversion" — the `POST /transactions` is rejected, not just the rule.
- **`amount` is signed and carried to twelve places** (`-12.500000000000`), `date` is a
  datetime, and `transaction_type_type` is capitalised. Every one of those defeats the
  obvious assumption.
- Expressions ARE validated on save, with a precise 422, so a broken one cannot be stored.

**E4-06 (reconciliation) added six more, and they are the worst set yet** because the
documented shapes do not merely surprise you, they fail outright. All verified against a
live 6.5.5 container; the reasoning is in `lib/reconcile.ts`.

- **The whole feature is undocumented.** The OpenAPI spec has `reconciliation` in the
  `TransactionTypeProperty` enum and nothing else — no endpoint, no field, no note. The
  semantics below were read out of Firefly's own PHP (`Http/Controllers/Account/
ReconcileController`, `Http/Controllers/Json/ReconcileController`,
  `Repositories/Account/AccountRepository::getReconciliation`) inside the container, then
  confirmed by posting real transactions and re-reading the balances.
- **A reconciliation correction needs BOTH `source_id` and `destination_id`.** The
  validator (`Validation/Account/ReconciliationValidation`) explicitly allows omitting one
  side so Firefly can fill in the holding account. Both shapes are broken on 6.5.5:
  omitting the destination answers `422 Internal exception: Created zero transaction
journals`; omitting the source answers `500 Attempt to read property "type" on null`,
  because the validator sets an empty `new Account()` as the source and the journal
  factory then reads `->accountType->type` off it.
- **The holding account cannot be created over the API.** `POST /accounts` validates
  `type` against `config('firefly.subTitlesByIdentifier')`, which is
  asset/expense/revenue/cash/liability/liabilities and nothing else; `reconciliation` comes
  back "The selected type is invalid" (plus a spurious "name is already in use", which is
  the uniqueness rule scoping itself by a type it could not resolve — the name is a red
  herring). Firefly's own web UI creates it lazily on the first reconciliation that needs
  one. So a client can USE a holding account and can never MAKE one, and the honest thing
  is to say so rather than 500. Its name is
  `"<account> reconciliation (<CUR>)"` and `GET /accounts?type=reconciliation` lists them
  once they exist.
- **Direction is carried by the account pair, and it is the opposite of intuition.**
  `difference = (opening + cleared) - statementClosing`. A POSITIVE difference means our
  books claim MORE than the statement, and the fix is source = asset, destination =
  holding, which LOWERS the balance (measured: 50,646.51 → 50,636.51 on a 10.00
  correction). Negative is the mirror image.
- **The opening balance is the balance at the end of the day BEFORE the range.** Firefly
  does `$start->subDay()->endOfDay()`. `GET /accounts/{id}?date=YYYY-MM-DD` gives the
  balance at 23:59:59 on that date, so pass the previous day — `previousDay()` in
  `lib/date-range.ts`, string arithmetic so there is no timezone in the answer.
- **Reconciliation is asset accounts only.** `config('firefly.expected_source_types')`
  allows the `reconciliation` type between Reconciliation and Asset and no other pair, and
  `getReconciliation()` throws for a non-asset account. There is no liability
  reconciliation to build.

**And one defect of our own that this found, worth its own line because it destroyed
data:** `PUT /transactions/{id}` whose `transactions` array OMITS a split **deletes that
split**. This was already known for bulk edit (§18.2) but `setReconciledAction` had been
shipping a single-split payload since E5-15, so ticking "Reconciled" on one line of a
split transaction silently deleted its siblings. Measured on a two-leg group worth 10.00
and 20.00: the PUT answered 200 and the 10.00 leg was gone. Any write that touches one
split must re-read the group and resend all of them.

**Practical instruction for whoever continues this:** before implementing a write action
or trusting a response shape for a new Firefly resource (rules, recurring transactions,
tags, currencies — all of M6), make a real `curl` call against a running
instance first. See §9 for how to spin one up. Don't trust the OpenAPI spec's field
`required` list alone.

## 7a. Lessons from the M7 pass — these cost real time

Every one of these was found by running the app, not by reading it. The pattern is the point: in
this codebase the code reads correctly and the rendered result is wrong.

- **The dashboard reported spending backwards for months.** KPI tiles computed the
  period-over-period change with signed arithmetic while the tile above rendered a magnitude, and
  Firefly reports spending as negative. A period where spending had halved displayed
  `Spent ↑ 48.7%` in green. Nothing about the source looks wrong. Found by reading the rendered
  tile against the raw `/summary/basic` values. `lib/delta.ts` now owns the arithmetic and makes
  the caller state whether up is good, because no arithmetic can derive that spending more is not
  an improvement.
- **An empty state was an error in disguise.** `fireflyGetSafe` swallows a failed read and returns
  a fallback, so with the Firefly container stopped `/budgets` rendered "No budgets yet" and
  offered to create the first one — telling someone their data is gone. `readFailure()` (a
  per-request `cache()` object) now lets a page render the typed error instead. **If you add a page
  whose whole content is one read, use it.**
- **A stopped instance does not fail the way the client's error codes describe.** The URL guard
  resolves and checks the host BEFORE any HTTP call, so a dead instance throws `dns_failure` from
  `url-guard.ts`, never `unreachable` from `client.ts`. A taxonomy that maps only the client's
  codes classifies a dead instance as "unknown".
- **An `Error` crossing the RSC boundary keeps its message and loses every custom field.** Passing
  a `FireflyRequestError` to a client component arrives as a bare message, so `error.code` is gone.
  Classify on the server and pass the resulting string.
- **`.tabular` was doing double duty** as a typography class and as the hide-balances blur hook, so
  the privacy toggle frosted dates, percentages, row counts and the two-factor code input. It blurs
  `[data-slot="amount"]` now. Before removing a selector like that, check every call site: exactly
  one of sixteen was load-bearing (a chart legend formatting money by hand instead of rendering
  `<Amount>`).
- **`submit()` is not `requestSubmit()`.** `submit()` skips React's `onSubmit`, so a Server Action
  bound through `action={}` never runs — a delete button that silently does nothing, which reads as
  success.
- **Programmatic `focus()` does not trigger `:focus-visible`.** A focus-ring audit driven by
  `el.focus()` invents failures. Drive it with real Tab presses.
- **`getComputedStyle` returns `oklch()` verbatim in Chromium.** Parsing it as `rgb()` reports a
  contrast ratio of 1.0 for every pair and makes a working palette look completely broken. Paint the
  colour into a canvas and read the pixel back.
- **Capture focus to restore in the opener's event handler, not in an effect.** An autofocused child
  takes focus before any effect runs, so the effect stores the dialog's own input and restores focus
  to an unmounted node — leaving it on `<body>`, which is what it was written to prevent.
- **Contrast fails per-palette.** Scan both themes: the first violation the axe gate found existed
  only in dark, the next two only in light, and a fourth only appeared once a connection went
  unhealthy and rendered a badge variant nothing else uses.
- **A `loading.tsx` is not only a loading state.** Next's `auto` prefetch follows a dynamic route
  only as far as its nearest loading boundary, and there were none — so the app prefetched nothing
  at all and every navigation started cold. Thirteen boundaries took it from 0 to 22 prefetched
  routes. The prefetches are cheap (5–7 kB of skeleton, no ledger data), which was checked rather
  than assumed.
- **Record the bundle budget from a CLEAN build, never a warm one.** `pnpm check:bundle:update`
  now forces `rm -rf .next` because the first budget was written from an incremental build that
  happened to omit a 56 kB chunk, and CI then failed all 94 routes on its first fresh checkout. The
  shape of the failure is the tell: a **uniform** rise across every route, including API routes and
  `loading.tsx` files, means something joined the ROOT LAYOUT's graph — not that 94 pages each grew.
  In this case a top-level `import * as Sentry` in `instrumentation-client.ts`, which shipped the
  browser SDK to every visitor while the `if` below it only gated `init()`. A static import is not
  conditional, however conditional the code under it looks.
- **Anything an operator must run inside the container has to ship prebuilt.** The runtime image is
  a Next.js standalone build: no `scripts/`, no TypeScript, no tsx, and a non-root user who cannot
  write to `/app`, so `pnpm` cannot even unpack itself there. `scripts/build-cli.ts` bundles the
  migrator and the demo tools to `dist/*.cjs` for plain `node`. It aliases `server-only` to an empty
  module at bundle time, which is also how a CLI can legitimately use the token-sealing code without
  the hack of stubbing `require.cache`.
- **A seeded ledger is only right if it is seeded in the instance's own primary currency.** The
  KPI tiles read `/summary/basic`, which is keyed by currency, so a ledger seeded in EUR against an
  instance whose primary is BDT renders a dashboard of zeroes — every figure present, none of them
  found. `scripts/demo-seed.ts` sets the currency on the instance rather than assuming it, and
  scales the amounts, because 3,850 is a monthly salary in euros and a takeaway in taka.
- **A connection's base URL has to be reachable from the APP, not from wherever the script ran.**
  Seeding from a laptop and storing `http://127.0.0.1:8080` gives a demo that signs in perfectly and
  shows zeroes, because inside the container that address is the container. `demo-account.ts`
  separates the URL it stores from the one it probes.
- **`server-only` throws in a CLI, and a static import hoists above any attempt to stub it.** The
  demo script needs `server/connections` for the token sealing — reimplementing that in a script
  would drift from the real thing — so it stubs the marker in `require.cache` and imports those
  modules dynamically inside `main`.
- **A green dependency PR is not a safe one, and this repository has the scars.** Eight dependabot
  pull requests were merged in one sitting; three were actively harmful and none looked it:
  `node:20-alpine` → `node:25-alpine` broke the image build outright (25 is the Current line and no
  longer ships corepack, so it dies on the second layer), `eslint-config-next` 16 against Next 15
  made `pnpm lint` fail to START — a circular-structure error before it read a file, so the gate was
  not enforcing anything rather than failing loudly — and `@types/node` 26 put the type definitions
  a major ahead of the runtime, which typechecks code that then fails at run time. All three are
  pinned in `.github/dependabot.yml` with the reason; **if you loosen one, build and boot the image
  before merging.** The lesson generalises: a bump that disables a gate is worse than one that
  breaks a feature, because nothing goes red.
- **A PDF has to be looked at, not just downloaded.** The first PDF export passed every
  check — typecheck, tests, a successful download from all ten pages — and every table in it
  was broken: a per-cell `cellPadding: undefined` in jspdf-autotable REPLACES the table's
  padding with zero instead of inheriting it, and a bar drawn in `willDrawCell` leaks its fill
  colour into the zebra background. Render the pages (pdf.js in Playwright; there is no
  poppler here) and read them.
- **Rebuild the container before you believe a screenshot.** An hour went into investigating a
  "missing" feature that was simply not in the running image.

## 7b. Lessons from the 0.7.0 pass — the expensive ones

Full detail is `PROJECT_PLAN.md` §18. These five are the ones most likely to
cost someone else a day.

- **Anything you time outside the container is timing a different program.**
  Chasing a hang, the same action was measured in `next dev` and in a local
  `next start` and resolved quickly in both — reported as "it only happens in
  the container". It was not a finding. Outside the compose network the app
  cannot reach `http://firefly:8080`, so the action failed validation and
  returned before doing any work. Two green runs, both measuring the error path.
  If a result outside the container looks reassuring, check the action actually
  did something first.

- **An unstable callback in an effect's dependency array re-runs that effect on
  every render.** `useFocusTrap` listed `onClose`, and every overlay passes
  `onClose={() => setOpen(false)}` — a new identity each render. The trap
  re-installed constantly and re-focused the panel's first control each time, so
  any re-render inside an open overlay silently moved focus. Everything about it
  reads correctly. Overlay callbacks go through a ref now; if you add another
  hook to `components/ui/focus.ts`, do the same.

- **Tailwind v4 silently drops `max-sm` when it follows an arbitrary
  `group-data` variant.** `group-data-[cards]:max-sm:block` compiles with NO
  media query. The class name says exactly what you meant and the output does
  something else. When a responsive variant seems not to apply, read the
  generated CSS in `.next/static/css/` before rewriting the component.

- **Middleware cannot validate a session, so it must not decide one.**
  `hasSession` there is the presence of a cookie; the edge runtime has no
  database. It used to bounce "signed-in" users off `/sign-in`, which meant a
  cookie outliving its row produced an infinite redirect loop against the app's
  own guard. Any new rule in `middleware.ts` that depends on _who_ the user is,
  rather than _whether a cookie exists_, is the same bug again.

- **A conclusion drawn from one page is a conclusion about that page.** The
  dashboard's add panel hangs on submit, and 0.7.0 recorded the cause as "it
  only happens inside a Sheet" — true of every test run at the time, because
  every test ran on the dashboard. Putting the same component on
  /transactions in 0.8.0 resolved in ~450ms and disproved it. Before writing
  down a cause, change the one variable you have not varied.

- **Measure the moment that is going wrong, not the one next to it.** The add
  panel's submit hung for three releases. Mutations were measured on OPEN and
  showed nothing, which was read as "no render loop" — true, and irrelevant.
  Measured during the SUBMIT, the dashboard applied 31 DOM mutations and
  stopped where the transactions page applied 192, and the cause was obvious
  within minutes.

- **A 200 from Firefly is not evidence the write happened.** Converting a
  transaction by sending `type` alone returns 200 with the record unchanged, and
  a `PUT` that omits a split deletes that split — also with a 200. When a write
  has a precondition Firefly does not enforce, re-read the response and assert
  the change, the way `conversionApplied()` does.

## 7c. Lessons from 0.10–0.11 — mostly about overlays on a phone

- **Position a floating panel by measuring it, not by picking an alignment class.** The Popover
  took three releases to fit a phone. 0.11.7 chose between `left-0`, `right-0` and a "center"
  fallback, but `left-1/2 -translate-x-1/2` centres on the trigger's WRAPPER, which on a wrapped
  card header is a narrow box near one edge. The fallback therefore pushed the panel off the
  other side of the screen. 0.11.8 lets the panel lay out, reads its `getBoundingClientRect()`
  and applies a `translateX` that clamps it into the viewport. Radix menus get the same result from
  `collisionPadding` (0.11.6). Use one of those two mechanisms. Don't add a third.
- **Rule 7 (§5) struck again, this time on a table.** `overflow-x-auto` on the admin user list
  made the table a vertical scroll container too, so the row menu on the last row was clipped to
  4px of 115px. The fix was to stop the table scrolling sideways and to drop columns on narrow
  screens, folding their content under the name. Any wrapper that clips or scrolls on one axis
  will clip overlays on the other.
- **Matching currencies is not the same as handling them.** Budget `spent` is one entry per
  currency (§7). 0.11.2 stopped comparing a USD spent figure against a BDT limit by matching
  currencies and skipping mismatches, which fixed the wrong number by hiding the USD spending
  entirely. 0.11.4 converts it with `lib/budget-currency.ts` on top of `lib/fx.ts`'s rate tables
  and discloses what was converted and at which date. Anywhere else that reads a per-currency
  array (category spent/earned, insight rows) has the same choice to make. Skipping a mismatch
  is not a safe default.
- **`accounts.data` includes archived accounts.** The dashboard widget and the add-transaction
  sheet both listed inactive accounts until 0.11.5. Filter on `active` wherever a list is offered
  for a new write.
- **Two majors are deliberately held back:** `@sentry/nextjs` 11 (init and span-attribute changes
  need a real migration) and `docker/build-push-action` 7 (needs Actions runner ≥ 2.327.1). Same
  rule as the dependabot scars in §7a: build and boot the image before merging either one.

## 7d. Lessons from 0.12.0

- **Firefly's `PUT` is partial, whatever the spec's `required` says.** `BillUpdate` lists `name`
  as required; `PUT /bills/{id}` with only `object_group_title` answers 200. A validator that
  enforced the spec's required list on updates would have refused valid writes. The proxy's
  check (`server/firefly/request-validation.ts`) enforces types on a PUT and presence only on a
  POST.
- **Three states for one field: set, clear, omit.** `object_group_title: "x"` assigns (creating
  the group if new), `""` or `null` clears, and omitting it keeps the current group. Every
  form's `compact()` drops empty strings, which turns "clear" into "keep". Any other field
  with the same semantics needs the same treatment as `lib/object-group.ts`.
- **Not every field can be cleared.** `notes` on a bill refuses both `""` and `null` ("must be at
  least 1 characters"), so once set, the API cannot unset it. (The dev instance's bill 33 carries
  `notes: "x"` from finding this out.)
- **`/summary/basic`'s `monetary_value` is a STRING on the wire**, despite
  `BasicSummaryEntry` typing it as a number. The dashboard survives it through `String()` and
  implicit coercion; `lib/report-reconcile.ts` accepts both.
- **Every new resource needs a cache tag — and this was the third miss.** Object groups had
  none, so a created group stayed off `/object-groups` for a full TTL. When a resource's writes
  can change another resource's fields (a group rename changes every member's
  `object_group_title`), the tags have to go both ways.
- **The demo seed sets `liability_direction: 'credit'` on its mortgage**, which Firefly labels
  "I am owed this debt". The amortisation view does not depend on direction, but anything that
  does will read the demo mortgage backwards.

## 7e. Lessons from the phone bottom bar

- **A layout that renders the shell must give it everything a phone needs.** Settings and Admin
  each render `AppShell` from their own route-group layout. When the bar was optional, both
  left it out and became dead ends on a phone — the header had lost its hamburger, so nothing
  led back. `mobileNav` is a REQUIRED prop now: a new layout that forgets it fails to compile.
- **Tailwind v4 moves things with the `translate` property, not `transform`.** A test reading
  `getComputedStyle(el).transform` sees `none` on a `translate-y-full` element and reports a
  bar that never hides. Read `translate`.
- **Prove "desktop unchanged" with pixels, and freeze the data first.** The check here is a
  before/after screenshot of seven pages at 1440 and 768 with a per-pixel diff. It went red
  once — because the phone test had recorded a real transaction, which changed the list and the
  report totals. Delete test data and flush the Redis cache before the "after" shots.
- **cmdk's filtering is off in this palette** (`shouldFilter={false}`) because transaction hits
  come from the server. With it off, nothing filters the static items and nothing re-selects
  the top row: typing looked broken. `lib/command-catalog.ts` does both now.

## 7f. Lessons from 0.15.0 — import, account pairs, first-run setup

- **Firefly allows 13 source/destination pairs, and the app knew 3.** The
  table is `config('firefly.source_dests')`, not in the OpenAPI spec;
  `lib/account-matrix.ts` transcribes it from the 6.7.9 container. Two facts
  in it defeat intuition: asset ↔ liability is never a transfer (paying a loan
  is a withdrawal, borrowing is a deposit), and every allowed pair belongs to
  exactly one type, so the type is a function of the two accounts. Any new
  account picker takes its kinds from that module, never a hand-written list.
- **`/autocomplete/accounts?types=` splits on a bare comma** and validates each
  part, so `"Asset account, Loan"` is refused for the space.
- **A cache key that omits a filter serves the wrong list.** The combobox keyed
  on endpoint + query only, so switching type kept showing the previous type's
  accounts. It looked like missing accounts.
- **Firefly 6.6+ recreates Passport's tables on upgrade.** Every token issued
  before it, including `DEV_FIREFLY_PAT`, then answers 401. The token's `aud`
  was the old integer client id. A new one can be issued inside the container
  through Laravel (`User::createToken`) without the user's password.
- **A server-external package is resolved by Node at run time, and the
  standalone trace can miss what Node picks.** exceljs's dependency
  `generator-function` exports a `module-sync` entry that Node 20.19+ prefers
  and Next's file trace does not copy, so every import route 500'd in the image
  while working in tests. exceljs is bundled instead (not in
  `serverExternalPackages`). Probe a new route in the built container, signed
  out: a 401 proves the module loaded, a 500 does not.
- **Firefly creates categories and tags from a bare name but silently drops an
  unknown budget name**, and matches all three case-sensitively. The import
  resolves names to the ledger's own spelling and creates budgets explicitly.
- **Available budgets are read-only on 6.7.9** (GET only). The setup's income
  figure therefore only drives budget suggestions.
- **A fresh Studio Cloud ledger is registered under the Studio user's email.**
  Signing up with an address that already exists on the managed Firefly fails
  ("may already be registered"). That includes the dev ledger's `a@a.com`.

## 7g. Lessons from 0.15.2–0.15.3

- **Check `pnpm audit`'s exit code, not its last lines.** It ends with
  "N ignored", which reads as all clear even when other advisories fail the gate.
  0.15.2 was tagged on that misreading and never published. CI runs it at
  `--audit-level moderate`, so run it locally at the same level.
- **A red Dependabot PR may just mean main is red.** Advisories land between
  releases, so the failure on #31 was the same audit that would have failed on
  main. Run the gate on main before blaming the bump.

## 7h. Lessons from 0.15.5 — a Dependabot batch

- **Two Dependabot PRs that both bump npm packages always conflict on
  `pnpm-lock.yaml`.** Merge them on one branch, take either lockfile
  (`git checkout --ours`), then `pnpm install --lockfile-only` against the merged
  `package.json`. Do not hand-edit the conflict markers.
- **Before blaming a bump for a red audit, run it on main.** A worktree of main
  with `pnpm audit --audit-level moderate` gives the baseline; diff the GHSA list
  (the table padding differs, so compare the ids). All six advisories in 0.15.5
  were already on main.
- **To justify an `ignoreGhsas` entry, list `.next/standalone/node_modules`
  after a build.** It shows whether the package ships. `pnpm audit --json` gives
  each advisory's paths, and the root of each path says whether the way in is
  eslint, Sentry's bundler plugin or something that runs.

## 7i. Lessons from 0.15.6 — the day header's net

- **A row's sign and a day's net are different questions.** `signedAmount` says
  how a row is drawn (withdrawal negative, everything else positive, transfers in
  a neutral tone). The day header summed it, so every transfer inflated the day.
  `lib/day-net.ts` keeps both: `signedAmount` for rows, `dayNetEffect` for the sum,
  which treats a whole-ledger transfer as 0 and is identical once an account is
  in view. If another total is ever built from the list's rows, sum
  `dayNetEffect`, not `signedAmount`.
- **A number that looks plausible can be exactly wrong.** +147,599 was
  138,000 + 50,000 + 100,000 − 1,304 − 137,700 − 1,397. Reproduce a reported
  figure from the visible rows before changing code; when it matches, the cause
  is the rule and not a data problem.

## 7j. Lessons from the 0.15.6 security review

- **A guard that knows IPv4 dotted quads is not an IPv4 guard.** `[::ffff:127.0.0.1]`
  is loopback to the kernel and "an unfamiliar IPv6 address" to a range check.
  `effectiveAddress` in `url-guard.ts` unwraps mapped, NAT64, 6to4, compatible and
  `::` before any rule runs. Any new address rule goes after that, not before.
- **Any code that calls `fetch(connection.baseUrl…)` itself skips the SSRF guard.**
  `callFirefly` is the only path that runs `resolveAndCheck`. The two attachment
  routes fetched directly and had never been through it. Grep for
  `connection.baseUrl` before adding a route that streams a file.
- **A header the client writes cannot key a limiter.** `requestMeta().ip` is now
  null unless `ACCESS_LOG_TRUST_PROXY=true`, and the last forwarded entry when it
  is. The first entry is the client's even behind a proxy, because proxies append.
- **A route under `/api` gets no CSP from the middleware.** Anything it streams
  that a user could have authored (attachments) needs its own
  `Content-Disposition: attachment` and `sandbox`, not the page's policy.
- **Check the premise before adding a guard.** A placeholder-key check for
  docker-compose.yml was written and reverted: both placeholders decode to 34 and
  35 bytes, the schema wants 32, so a stack without real keys already refuses to
  boot. Decoding the strings took ten seconds and saved shipping dead code.
- **A public endpoint answers ok or not ok.** Reasons go to the log.

## 7k. Lessons from bumping Firefly to 6.7.15

- **Firefly refuses its own public `APP_KEY` from 6.7.12.** The dev compose set
  the example value and the container crash-looped with "APP_KEY is empty or
  still the public example value". Read the container log before assuming a
  patch bump is a no-op.
- **Changing `APP_KEY` on a live instance revokes every token.** The OAuth keypair
  is stored encrypted under it; unreadable, Firefly writes a new pair and the
  old Personal Access Tokens fail their signature check. Same symptom as §7f's
  6.6 jump, different cause. Production keeps its key, so only the dev instance
  pays.
- **`pg_dump -Fc` the ledger before recreating a Firefly container.** It was 926 KB
  for 4,361 transactions and it is the only way back.
- **`flex-1` inside `flex-wrap` never wraps.** Its basis is zero, so the item
  shrinks to its longest word instead of dropping to its own line. Give it
  `basis-full` below the breakpoint and `sm:flex-1 sm:basis-0` above. Prove it with
  the compiled stylesheet and a before/after render at 390 and 1280, not by
  reading classes.
- **A Playwright bump needs `npx playwright install`.** The scripts
  (`check:a11y`, `check:responsive`) look for the browser build matching the
  installed version, and 1.65.1 wants one that is not cached.

## 7l. Lessons from 1.2.0

- **Next reserves filenames at any extension.** A helper called `template.ts`
  became that route's Template and crashed `/recurring/new` for two releases.
  Typecheck, lint and build all passed. `tests/unit/app-router-filenames.test.ts`
  now fails on it; open every new route once in a browser.
- **Firefly recreates a deleted recurring entry.** When folding a duplicate, the
  scheduled entry must be the survivor; editing its date or `external_id` does
  not make Firefly generate it again.

## 7m. Lessons from 1.2.2

- **Re-test "blocked upstream" items on each Firefly upgrade.** The export
  endpoints that returned 500 on 6.5.5 work on 6.7.15, and nothing told us. The
  plan items that say "re-test after an upgrade" mean it; ETag is still absent.
- **Seeding a big ledger through the API stalls.** It starts near 40 requests a
  second and falls to a handful by a few thousand rows. For a load test, seed a
  few thousand and multiply them in the throwaway database with SQL, shifting
  every id.
- **A tab strip needs to know which tab is current.** `scrollIntoView` scrolls
  the page as well, so `ScrollStrip` moves only its own row, and only when the
  current tab changes. Re-centring on every render fights a thumb.
- **Take the client address from one place.** Four audit calls read
  `X-Forwarded-For` themselves and skipped the trusted-proxy rule. Use
  `requestMeta()`.

## 8. Testing approach — what exists and what deliberately doesn't

- **722 Vitest unit tests** in 46 files, over pure `lib/` modules plus four server modules. Run `pnpm test`, or
  `pnpm test:cov` for the gate. The newest of them (`rule-vocabulary.test.ts`) pins the
  rule builder's 36 trigger and 21 action keywords against the vendored spec, so a Firefly
  update that adds one reddens CI instead of quietly producing a UI that cannot express it.
- **Coverage is a CI gate at 80 %** (`vitest.config.mts`), currently ~88 % statements / ~83 %
  branches. It covers `lib/` plus four server modules chosen because a silent mistake in them is
  expensive: the proxy allowlist, the cache tags, the SSRF guard and the CSRF check. It is an
  explicit file list rather than `server/**` on purpose — most of `server/` is Server Actions whose
  behaviour lives in a round trip, and including them would force the threshold down to a number
  that gates nothing. The single `release.yml` pipeline runs `test:cov` on
  every trigger, so the gate that reddens a pull request is the same one a release has to
  clear. Only a `v*` tag publishes to Docker Hub; a push to `main` is a gate. This was not always true: CI and Release were separate files running `test:cov`
  and plain `pnpm test` respectively, which let a coverage regression ship in a green
  release while main was red.
- Two modules are deliberately under-covered. `image-compress.ts` needs
  `createImageBitmap` and `OffscreenCanvas`, which Node does not have, so only its guards
  and its fallback are exercised — the fallback is the part that matters, since a failure
  there must still upload the original. `env.ts` and `logger.ts` keep process-level gaps.
- **Tests here pin documented Firefly behaviour, not lines.** Most cases correspond to a
  comment in the module recording something a live instance did that the spec did not
  predict. If you change one of those modules and a test fails, re-read the comment before
  changing the test.
- **Server Actions cannot be curled.** They post over the RSC protocol, so anything
  behind one — sign-up, MFA, deletion, bulk edit, quick add — has to be driven with
  Playwright against the running container. That is how everything in the backlog pass
  was verified; the throwaway script pattern is in `PROJECT_PLAN.md` §16.
- **The rate limiter is Postgres-backed** (`rate_limits` table), not Redis. Repeated
  sign-in attempts while testing will lock you out and the symptom is "Too many sign-in
  attempts", not a bug in whatever you just wrote. `delete from rate_limits` to clear.
- **The app shell's sign-out control is the first `button[type=submit]` on every
  authenticated page.** An unscoped `page.click('button[type=submit]')` in a Playwright
  script signs you out instead of submitting the form, and the next navigation bounces to
  `/sign-in` — which looks exactly like a broken session. Scope every click:
  `page.click('main button[type=submit]')`, or better, `getByRole('button', { name: /…/ })`.
- **Screenshot the page; do not only measure it.** The transactions list passed every
  numeric check — no overflow, checkboxes aligned to the pixel — while day labels sat 24px
  right of the descriptions they labelled and the mobile bulk bar stacked its Delete
  button on top of the category picker. One screenshot showed all of it. Playwright's
  `page.screenshot()` into the scratchpad, then actually look at the image.
- **The App Router gives you no navigation events.** `router.events` is gone, and
  `history.pushState` is NOT a usable substitute: it fires AFTER the navigation resolves
  (measured at 132ms after the click on a fast route, and not at all until completion on a
  slow one). The signal that works is the RSC request — `RSC: 1` without
  `Next-Router-Prefetch: 1`. See `components/navigation-progress.tsx`.
- **No unit/integration tests exist for M2, M3, or M4** — the proxy, the cache, the
  Server Actions, or any page. This was an explicit user instruction ("tests and other
  stuffs can be done later," "focus should be on completing the milestone"), not an
  oversight. **Do not assume anything in `server/firefly/*-actions.ts` is covered.**
- **The actual verification method used throughout M2–M4** was manual `curl` calls against
  a live Firefly III instance running in Docker (see §9), checking real HTTP status codes
  and response bodies, then checking the resulting Next.js pages render the data. This is
  documented per-milestone in `PROJECT_PLAN.md` §13 (M3) and §14 (M4) — read those before
  assuming something works.
- `scripts/check-responsive.mjs` is a Playwright script (not a Vitest test) that checks
  for horizontal viewport overflow at 360/390/768/1440px. Run with
  `FS_SESSION=<cookie> pnpm check:responsive` against a running dev server. This exists
  because responsive layout broke twice (grid items default to `min-width: auto`, so a
  wide child — a chart, a long currency-prefixed number — silently widens the whole page).
  **If you touch any grid or flex layout, run this before calling it done.**
- **If the next provider/session has time, the highest-value testing gaps to close are:**
  the proxy's allowlist logic (`server/firefly/api.ts` `isGuardedPath`/`isKnownPath`),
  the cache tag invalidation (`server/firefly/cache.ts`), and the transaction split-form
  payload parsing (`server/firefly/transaction-actions.ts` `readSplits` — parses
  `splits[N][field]`-shaped FormData keys, easy to get subtly wrong).

## 9. How to actually run this and test against a real Firefly instance

```bash
# Install
pnpm install

# Copy env and fill in secrets (there's a generator command in .env.example's comments)
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"  # x2, for APP_ENCRYPTION_KEY and AUTH_SECRET

# Start Postgres + Redis
docker compose up -d postgres redis

# Migrate + (optionally) seed feature flags
pnpm db:migrate
pnpm db:seed

# Run the app
pnpm dev   # http://localhost:3000
```

**To get a real Firefly III instance to test against** (this is how every write in M2–M4
was actually verified — do this, don't guess):

```bash
docker compose --profile firefly up -d   # http://localhost:8080
```

**To exercise the real mail path** (E2-28) without owning a mail provider, there is a
local SMTP sink that catches everything and lets nothing leave the machine:

```bash
docker compose --profile mail up -d mailpit         # UI at http://localhost:8025
MAIL_TRANSPORT=smtp SMTP_HOST=mailpit SMTP_PORT=1025 \
  docker compose --profile app up -d --build app
```

Other opt-in env vars worth knowing: `PASSWORD_BREACH_CHECK=true` turns on the HIBP
lookup (E2-27), and `CRON_SECRET=<16+ chars>` enables `GET /api/cron/health` (E2-24),
which 404s without it.

Register a user in Firefly's own UI at `localhost:8080/register`, then create a Personal
Access Token at **Options → Profile → OAuth → Personal Access Tokens**. Put the URL,
email, and token in `.env` as `DEV_FIREFLY_URL`, `DEV_FIREFLY_EMAIL`, `DEV_FIREFLY_PAT`
(these are dev-only conventions this project added, not read by the app itself — they're
just where the _human_ stashed real test credentials so future sessions could `curl`
against them without asking again). **`.env` is gitignored — check `git status` before
committing if you ever touch it, and never put these values in a commit message.**

`pnpm firefly:seed` populates that instance with a realistic multi-account, multi-category
dataset (idempotent, safe to re-run) — useful for eyeballing the dashboard/reports with
non-trivial data.

**To sign in to the app itself** without waiting on real email (no mail transport is
configured — verification links print to the server console log, see
`server/mail/index.ts`):

```bash
pnpm user:verify --list          # see all app users and their verification state
pnpm user:verify <email>         # mark an account's email confirmed without a real inbox
```

Full verification gate before considering any change done:

```bash
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

## 10. Known rough edges / things to be aware of, not yet fixed

- **Cross-currency arithmetic in list/aggregate views is naive.** E.g. the accounts list
  sums balances "per currency shown" but doesn't do FX conversion — if you build M5
  reports, decide deliberately whether to convert to a single display currency (Firefly's
  `/insight/*` endpoints may or may not help here — check before assuming).
  **Budgets are the exception since 0.11.4:** they convert to the primary currency (§7c).
- **The dashboard's currency-selection bug** (KPI tiles picking whichever currency
  Firefly listed first, rather than the connection's primary currency) was fixed in
  commit `9a5a159` — but the same class of bug (multiple `-in-<CODE>` suffixed keys in a
  summary object) could resurface anywhere `/summary/basic`-shaped data is consumed. Grep
  for `.find(` on Object.entries of a Firefly summary object if something looks off.
- **No pagination on some M4 list pages** (budgets, categories, bills, piggy banks) — they
  fetch up to 200 and render everything client-side. Fine for a personal ledger, will need
  real pagination for a large multi-user or business ledger. Transactions already has
  proper pagination (`app/(app)/transactions/page.tsx` + `pagination.tsx`) — copy that
  pattern if this becomes a problem.
- **No object-group support** (E9-05) — piggy banks and bills can have Firefly object
  groups. The landing page lists and creates groups, but a bill's or piggy bank's own
  form can't assign one yet.
- **Auth email defaults to the console transport.** SMTP and Resend exist (E2-28, see §9),
  but `PROJECT_PLAN.md` §11 Q4 (which provider to recommend) is still open.
- The `pnpm-workspace.yaml` build-approval list may need updating if you add a new
  dependency with a native postinstall step — pnpm will error with a clear message if so.

## 10b. Capture (SMS → transactions): lessons worth keeping

- **Three layers, kept apart on purpose.** `lib/ingest/` (engine) names no bank, shop or region — a unit test scans it for
  vocabulary; `lib/ingest/packs/` holds facts about a place; per-user rules hold what one person decided. Anything
  personal that lands in the first two is a bug, however convenient it was to hard-code.
- **A pair is a held message, not a new table.** The first half is stored fully resolved with status `held` and a
  deadline in `nextAttemptAt`; the second claims it with one conditional UPDATE. A half whose partner never comes is
  simply re-run with pairing off. Nothing waits in memory, so a restart changes nothing.
- **A payee's `current_balance` is only its own-currency part.** Firefly returns 0 for a shop you paid in another
  currency; use the insight endpoints and convert, and never turn a missing rate into a zero (`lib/payee-totals.ts`).
- **A withdrawal to a liability needs the account id.** By name, Firefly looks among expense accounts and makes a new one.
- **Vitest's default reporter crashes on Node 20 (`Map.groupBy`) and hides failures** — use `--reporter=json`.

## 11. If you're a different AI system continuing this cold, do this first

1. `git log --oneline` and `cat PROJECT_PLAN.md` (skim §6, §8) to confirm this doc is
   still accurate — it may have drifted if work happened after 2026-09-30 (`v0.11.8`).
2. `pnpm install && pnpm typecheck && pnpm test` — confirm you're starting from a green
   baseline before changing anything.
3. Read `PROJECT_PLAN.md` §7 (API inventory) for whichever resource you're about to build
   next, to see which Firefly endpoints are involved and which milestone/epic owns it.
4. Spin up the real Firefly instance (§9) and make a raw `curl` call against the
   endpoint(s) you're about to build against, **before** writing the TypeScript types or
   the Server Action. This one habit prevented or caught every bug listed in §7.
5. Follow the CRUD pattern in §6 for consistency — a reviewer (human or AI) scanning the
   codebase should not be able to tell which resource was added by which assistant.
6. Update `PROJECT_PLAN.md`'s checkboxes and add a verification-log section (§13, §14 are
   the templates) when you finish a milestone — this file (`LEARNING.md`) is for
   cross-session/cross-provider handoff notes and lessons, not a changelog; don't let it
   grow unbounded. If it starts duplicating `PROJECT_PLAN.md`, trim it back to just what's
   surprising or hard-won.

## 12. Quick reference — where the actually-shipped UI pages live

Use this map before assuming a feature still needs to be built.

| UI feature                                                                                   | Path(s) in this repo                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dashboard KPIs + balance chart                                                               | `app/(app)/dashboard/page.tsx`, `components/charts/area-trend.tsx`, `components/dashboard/widgets.tsx`                                                                                                             |
| Accounts list + type filters + landing                                                       | `app/(app)/accounts/page.tsx`, `app/(app)/accounts/filters.tsx`                                                                                                                                                    |
| Account create/edit/detail/delete                                                            | `app/(app)/accounts/account-form.tsx`, `app/(app)/accounts/[id]/page.tsx`, `app/(app)/accounts/new/page.tsx`, `app/(app)/accounts/[id]/delete-button.tsx`                                                          |
| Reconciliation (E4-06, asset accounts only)                                                  | `app/(app)/accounts/[id]/reconcile/page.tsx` + `workspace.tsx`, `lib/reconcile.ts`, `server/firefly/reconcile-actions.ts`                                                                                          |
| Rule value field: autocomplete + expressions (E11-09)                                        | `app/(app)/rules/value-field.tsx`, `lib/rule-expressions.ts`, `lib/rule-vocabulary.ts`                                                                                                                             |
| Transactions list + pagination + search                                                      | `app/(app)/transactions/page.tsx`, `app/(app)/transactions/table.tsx`, `app/(app)/transactions/filters.tsx`, `app/(app)/transactions/pagination.tsx`, `app/(app)/transactions/saved-views.tsx`                     |
| Transaction create/edit/split/duplicate                                                      | `app/(app)/transactions/transaction-form.tsx`, `app/(app)/transactions/[id]/edit/page.tsx`, `app/(app)/transactions/[id]/page.tsx`, `app/(app)/transactions/new/page.tsx`, `server/firefly/transaction-actions.ts` |
| Attachments (upload/download/delete)                                                         | `components/transactions/attachments.tsx`, `app/api/attachments/route.ts`                                                                                                                                          |
| Budgets + limits + without-budget view                                                       | `app/(app)/budgets/page.tsx`, `app/(app)/budgets/budget-form.tsx`, `app/(app)/budgets/[id]/page.tsx`, `app/(app)/budgets/[id]/limit-form.tsx`, `app/(app)/budgets/transactions-without-budget/page.tsx`            |
| Available budgets landing page                                                               | `app/(app)/available-budgets/page.tsx`                                                                                                                                                                             |
| Categories + uncategorised inbox                                                             | `app/(app)/categories/page.tsx`, `app/(app)/categories/category-form.tsx`, `app/(app)/categories/uncategorised/page.tsx`                                                                                           |
| Bills / subscriptions + calendar                                                             | `app/(app)/bills/page.tsx`, `app/(app)/bills/bill-form.tsx`, `app/(app)/bills/calendar/page.tsx`                                                                                                                   |
| Piggy banks                                                                                  | `app/(app)/piggy-banks/page.tsx`, `app/(app)/piggy-banks/piggy-form.tsx`, `app/(app)/piggy-banks/[id]/page.tsx`, `app/(app)/piggy-banks/[id]/adjust-form.tsx`                                                      |
| Object groups                                                                                | `app/(app)/object-groups/page.tsx`, `app/(app)/object-groups/new/page.tsx`                                                                                                                                         |
| Reports shell (scope bar, tabs, print)                                                       | `app/(app)/reports/layout.tsx`, `components/reports/report-scope-bar.tsx`, `components/reports/report-tabs.tsx`, the `@media print` block in `app/globals.css`                                                     |
| Reports: net worth / income vs expense                                                       | `app/(app)/reports/net-worth/page.tsx`, `app/(app)/reports/income-expense/page.tsx`, `components/charts/net-worth-area.tsx`, `components/charts/income-expense-bars.tsx`                                           |
| Reports: category / budget / tag                                                             | `app/(app)/reports/categories/page.tsx`, `app/(app)/reports/budgets/page.tsx`, `app/(app)/reports/tags/page.tsx`, `components/reports/monthly-grid.tsx`                                                            |
| Reports: account / subscription                                                              | `app/(app)/reports/accounts/page.tsx`, `app/(app)/reports/bills/page.tsx`                                                                                                                                          |
| Cash-flow Sankey                                                                             | `app/(app)/reports/cash-flow/page.tsx`, `lib/sankey.ts`, `components/charts/sankey-flow.tsx`                                                                                                                       |
| Custom report builder + saved reports                                                        | `app/(app)/reports/custom/page.tsx`, `app/(app)/reports/custom/builder-form.tsx`, `lib/custom-report.ts`, `server/reports.ts`, `server/reports-actions.ts`                                                         |
| Reporting arithmetic + scoped queries                                                        | `lib/reports.ts`, `lib/report-scope.ts`, `server/firefly/report-queries.ts`                                                                                                                                        |
| Export menu, CSV + PDF (every export)                                                        | `components/export/export-menu.tsx`, `components/export/pdf-renderer.ts`, `lib/pdf/spec.ts`, `lib/statement.ts`, `components/reports/report-export.tsx`                                                            |
| Dashboard layout, presets, Customize mode (E3-12, E2-19)                                     | `lib/dashboard-layout.ts`, `components/dashboard/dashboard-grid.tsx`, `server/dashboard.ts`, `server/dashboard-actions.ts`                                                                                         |
| Product tour + Help menu (E2-20)                                                             | `lib/tour.ts`, `components/product-tour.tsx`, `components/app-shell.tsx` (Help)                                                                                                                                    |
| Liability amortisation (E4-07)                                                               | `lib/amortisation.ts`, `app/(app)/accounts/[id]/amortisation.tsx`                                                                                                                                                  |
| Object-group detail + form field (E9-05)                                                     | `app/(app)/object-groups/[id]/page.tsx`, `components/object-group-field.tsx`, `lib/object-group.ts`                                                                                                                |
| Report reconciliation check (E14-15)                                                         | `lib/report-reconcile.ts`, `scripts/check-reconcile.ts` (`pnpm check:reconcile`)                                                                                                                                   |
| Phone bottom bar, Add menu, More sheet                                                       | `components/mobile-nav.tsx`, `lib/mobile-nav.ts`, `server/mobile-nav.ts`                                                                                                                                           |
| ⌘K palette catalogue + matcher                                                               | `components/command-palette.tsx`, `lib/command-catalog.ts`                                                                                                                                                         |
| Proxy request validation (E1-14)                                                             | `scripts/spec-zod.ts` → `spec/generated/request-schemas.ts`, `server/firefly/request-validation.ts`                                                                                                                |
| Budget currency conversion (primary-currency spent)                                          | `lib/budget-currency.ts`, `lib/fx.ts`                                                                                                                                                                              |
| Studio admin section (users, overview, activity)                                             | `app/(admin)/admin/`, `pnpm user:admin` / `dist/user-admin.cjs`                                                                                                                                                    |
| Settings → connections manager                                                               | `app/(settings)/settings/connections/page.tsx`, `app/(settings)/settings/connections/connection-card.tsx`                                                                                                          |
| Navigation progress bar                                                                      | `components/navigation-progress.tsx`                                                                                                                                                                               |
| Checkbox primitive (indeterminate)                                                           | `components/ui/checkbox.tsx`                                                                                                                                                                                       |
| Transactions grid, quick add, search bar                                                     | `app/(app)/transactions/grid.tsx`, `app/(app)/transactions/quick-add.tsx`, `app/(app)/transactions/search-bar.tsx`, `app/(app)/transactions/table.tsx`                                                             |
| Settings → security (MFA, sessions, audit, deletion)                                         | `app/(settings)/settings/security/`, `server/auth/security.ts`, `server/auth/security-actions.ts`, `server/auth/mfa.ts`, `lib/totp.ts`                                                                             |
| Mail transports (console / SMTP / Resend)                                                    | `server/mail/index.ts`                                                                                                                                                                                             |
| Password strength + breach check                                                             | `lib/password-strength.ts`, `server/auth/breach.ts`, `components/auth/strength-meter.tsx`                                                                                                                          |
| Connection switcher, health, banner                                                          | `components/connection-switcher.tsx`, `components/connection-banner.tsx`, `server/connections/health.ts`, `app/api/cron/health/route.ts`                                                                           |
| Transaction bulk edit / quick add / CSV                                                      | `app/(app)/transactions/grid.tsx`, `app/(app)/transactions/quick-add.tsx`                                                                                                                                          |
| Search operators + recent searches                                                           | `lib/search-operators.ts`, `app/(app)/transactions/search-bar.tsx`                                                                                                                                                 |
| Attachment manager + preview + capture                                                       | `app/(app)/attachments/`, `components/transactions/attachment-preview.tsx`, `lib/image-compress.ts`                                                                                                                |
| UI primitives (Select, Dialog, ConfirmButton, EmptyState, ProgressBar, Delta, CurrencyInput) | `components/ui/` — prefer these; `grep '<select'` should return only the primitive                                                                                                                                 |
| Error taxonomy + error states                                                                | `lib/error-taxonomy.ts`, `components/error-state.tsx`, `app/error.tsx`                                                                                                                                             |
| Chart theme layer                                                                            | `components/charts/theme.ts` — axes, grid, tooltip, palette. No chart should carry its own                                                                                                                         |
| PWA (manifest, worker, offline page)                                                         | `app/manifest.ts`, `public/sw.js`, `public/offline.html`, `components/service-worker.tsx`                                                                                                                          |
| Loading skeletons / prefetch boundaries                                                      | `components/page-skeleton.tsx`, `app/(app)/*/loading.tsx`                                                                                                                                                          |
| App preferences                                                                              | `app/(settings)/settings/preferences/`, `server/preferences.ts`, `lib/preferences.ts`                                                                                                                              |
| Transaction import (XLSX/CSV, preview, dedupe, undo)                                         | `app/(app)/transactions/import/`, `lib/import/` (`plan.ts`, `infer.ts`), `server/import/`, `app/api/import/`                                                                                                       |
| Account pairs + pickers + convert                                                            | `lib/account-matrix.ts`, `components/transactions/account-picker.tsx`, `lib/transaction-convert.ts`                                                                                                                |
| First-run ledger setup                                                                       | `app/(onboarding)/setup/`, `lib/setup.ts`, `server/setup/`                                                                                                                                                         |
| Gates                                                                                        | `scripts/check-a11y.mjs`, `scripts/check-bundle.mjs`, `scripts/check-responsive.mjs`, `.gitleaks.toml`                                                                                                             |
| App shell / navigation / command palette                                                     | `components/app-shell.tsx`, `components/command-palette.tsx`                                                                                                                                                       |

## 7n. Lessons from 1.2.3

- **`pull_request_target` is the wrong tool for "do something to a Dependabot
  pull request".** The run failed to start at all, and even working it would
  have given write access to a job beside branch code. A scheduled run from the
  default branch, which refuses any pull request touching more than the compose
  files, needs no such trade.
- **Merge Dependabot's batch with the unit tests running, not just the build.**
  `undici` 8 compiled, typechecked and built, then failed 9 tests: Node's
  built-in `fetch` carries its own undici, and a dispatcher from a different
  major does not connect. Only the tests noticed.
- **Packages released as a pair move as a pair.** `@simplewebauthn/server` 14 with
  `browser` 13 fails typechecking on the shared option types. Resolving a lockfile
  conflict by taking one side silently dropped half the pair.
- **A check that depends on a repository setting fails every pull request until
  the setting is on.** Make it non-blocking and say so in a comment, so it is
  removed when the setting is.

## 7o. Lessons from 1.3.0 — a foldable iPhone

- **Match the shape, not the device.** Safari does not say "this is a Duo", and
  its fold APIs (`device-posture`, viewport segments) are behind flags in 27.1.
  Folded is "one large side inset on a phone-sized screen", read by an inline
  script (`lib/screen.ts`) that sets `data-rail`; unfolded is a media query. Use
  the `rail:`, `inner:` and `inner-wide:` variants, not a new breakpoint.
- **A Safari tab and the installed app differ.** In a tab the page is 382 wide and
  stops at the system strip. Installed, it is 466 wide and runs under it. A bug
  seen in one may not exist in the other.
- **What was not measured on a phone:** the side inset an installed app is told
  (84 is Safari's strip width; the script assumes it when iOS reports none), and
  where the clock sits in folded landscape (assumed at the top).
- **New edge-anchored UI uses the variables in `app/globals.css`:** `--strip-*` for
  overlays, `--header-offset` for anything sticky under the header,
  `--mobile-nav-offset` above the bar. A literal `top-14` or `right-3` is wrong on
  a folded phone.
- **An "identical" screenshot diff proves nothing on an empty page.** The first
  comparison passed on a demo account whose token had expired: error cards on
  both sides. Look at one of the images before believing the number.

## 7p. Lessons from 1.3.2–1.3.3

- **A chart import on a page that had none doubles it.** 1.3.2 added one to
  year-in-review and failed `pnpm check:bundle` after being tagged. The chart is
  now drawn without Recharts. Run the bundle check before tagging.
- **Fetch `main` again right before merging.** Another session fixed and
  re-tagged 1.3.2 while a second fix for it was being written.
