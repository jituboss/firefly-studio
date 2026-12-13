# Agents

Agents let an AI assistant or a script **record spending, correct its own mistakes, and read your
figures** through a small API. It lives under the Capture menu (**Capture → Agents**) because it uses the same rules,
but an agent is not a Capture source: it has its own token and limits, and Capture's sources and
inbox never list it.

What it shares with Capture is your configuration. When an agent records something, it goes through
the same pipeline — **your** account mappings, rules, payee aliases, category and budget maps,
ignores — and the same gates (an unknown payee goes to the fallback and is flagged; nothing in the
text becomes a new account). Agents read that configuration; only you can change it.

Suspending or deleting an account stops its tokens at once; deleting it also removes
them and everything stored with them.

## Connecting one

Capture → Agents → **Connect an agent**. Pick a name and what it may do, then copy the token — it is shown once
and Studio keeps only a fingerprint. An agent that already has a token can keep it (the same field).
Agents connect over **MCP**: the page shows the one endpoint (`https://<your studio>/api/mcp`), the
`Authorization: Bearer <token>` header and a ready-to-paste client configuration. MCP clients discover
the tools themselves.

| Scope                               | Lets the token…                                                    |
| ----------------------------------- | ------------------------------------------------------------------ |
| `capture` — Record                  | add transactions, from text or as structured entries               |
| `entries` — Correct its own entries | revise or undo what _this agent_ recorded, for a limited time      |
| `read` — Read                       | list transactions, run reports, read account/category/budget names |
| `adjust` — Balance corrections      | propose and, after a second call, book a balance correction        |

Other per-agent settings: **main account** (used when an entry names none), **ask before booking
more than** an amount (the entry waits for a confirming call), **change window** in days (default 7),
**plain notes** (accept casual text like “lunch 500 at Kimbap”; off by default so bank-message
parsing is not loosened), a requests-per-minute limit, and the tag put on everything it books. The
**Alerts** section holds the alert thresholds, the payees never reported as unusual, and
**cards and loans** (below); **balance corrections** holds how `adjust` books a gap (see _Balance
corrections_); and a list of payees never reported as recurring charges.

**Cards and loans.** Firefly only knows a liability as `loan`, `debt` or `mortgage`, so the owner says
what each one is: the editor lists the liability accounts from Firefly, each with a type (card, loan,
mortgage or other), a credit limit for a card, and a payment due day. An account left on “Auto” goes by
Firefly's type, then the word “card” in the name.

The agent's page has three tabs: **Activity** (recent calls, filterable to those needing review or
refused), **Settings** (all the settings above in sections, saved together) and **Connect** (the endpoint,
token, a test call and revoking the agent).

### Accounts, nicknames and transfers

`account` (and, for a transfer, `payee`: the receiving account) accept your Capture **account
nicknames** as well as exact account names, matched without regard to case; the booked name is
always the account's own spelling. The most specific nickname wins (`nb visa usd` over `nb visa`
over `nb`, however they were imported), and an account's exact name beats a shorter nickname inside
it. See _Account nicknames, transfers and cards_ in `docs/CAPTURE.md`.

- A **transfer** needs both accounts to be yours. An unknown receiving account is refused with
  `unknown_account`; Studio never substitutes the sending or default account, and never books a
  transfer from an account to itself.
- A transfer from a **credit card to an asset** (a wallet, a bank account) is booked as a
  **deposit** into the asset with the card as the source, because that is a card cash advance or
  top-up; the answer's `reasons` say so. Asset → card stays a transfer.
- In **plain notes**, words that name an account (`… with gold`, `… using visa`, `paid 300 from
nb`) choose the account when they match a nickname or one of your accounts. If they look like an
  account (`using`/`via` anything, or a card, bank or wallet word) but match nothing, the answer is
  `needs_review` and nothing is booked, rather than booking to the main account. Anything else
  (`with John`) is left as the description. With plain notes off, nothing changes.
- `revise` resolves `account` and a transfer's `payee` the same way.

**Pause** stops every call at once without revoking the token. **Revoke** deletes the agent: its
token stops working immediately. **Send a test** runs `me` and a dry-run `record` as the agent.

## The REST API (version 1)

The same tools are also available over plain HTTP, for scripts. The Agents page does not advertise it;
it is described here.

Base URL `https://<your studio>/api/agent/v1`. Authentication is `Authorization: Bearer <token>` and
nothing else — no cookies, no CSRF token, no user-agent rules — so it works from the LAN address and
a public one alike. `GET /api/agent/v1/openapi.json` and `GET /api/agent/v1/tools` describe it and
need no token. Within `/v1` changes are additive only.

Every tool is `POST /api/agent/v1/<tool>` with a JSON body. `me`, `vocabulary`, `list` and `report`
also answer `GET` with a query string.

| Tool            | Scope   | Does                                                                                             |
| --------------- | ------- | ------------------------------------------------------------------------------------------------ |
| `me`            | none    | who the token is, what it may do, whether Firefly is connected                                   |
| `vocabulary`    | read    | the account, category, budget, payee and currency names that exist                               |
| `record`        | capture | record from `text` or a structured `entry`; `dry_run`, `allow_duplicate`, `confirm_token`        |
| `record_many`   | capture | up to 50 structured `entries` at once (a statement); skips rows already booked; `dry_run`        |
| `revise`        | entries | change an entry this agent recorded (amount, date, payee, account, category, budget, tags, note) |
| `undo`          | entries | remove an entry this agent recorded                                                              |
| `list`          | read    | transactions in a period, with filters, a sort and totals; `scope: "mine"` lists its own entries |
| `report`        | read    | fourteen reports — see _Reports_ below                                                           |
| `subscriptions` | read    | recurring charges found in the history: all, changed price, missed, not yet a bill               |
| `alerts`        | read    | what needs attention today: bills and cards due, budgets ahead, unusual spending                 |
| `adjust`        | adjust  | two steps: draft with `account` + `balance`, then confirm with `confirm_token`                   |

Reports call the same query and builder code as Studio's report pages, so an agent quoting a figure
and the page it is quoting agree to the cent. Quote them; do not recompute them.

### Periods

`range` takes the page presets (`this-month`, `last-month`, `this-quarter`, `year-to-date`,
`last-12-months`, `this-year`, `last-year`) and, for agents, `today`, `this-week` and `last-week`
(Monday to Sunday), `last-7-days`, `last-30-days`, `last-90-days` (all ending today), `month:YYYY-MM`
and `year:YYYY`. Or give explicit `start` and `end` (they win). "Today" is the owner's calendar day.

### Reports

Every report answers with `data` (structured, to the cent) and a `message` that is ready to relay,
so an agent never needs to add up or annualise anything.

| `report`      | What it gives                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `balances`    | asset balances only, split into `spendable` and `savings` (by account role), with totals                                                                     |
| `spending`    | total spent and by category; filterable and groupable (below)                                                                                                |
| `income`      | total earned and by source; filterable and groupable                                                                                                         |
| `top_payees`  | where the money went, largest first; filterable                                                                                                              |
| `cashflow`    | income, spending and net for the period, by month                                                                                                            |
| `budgets`     | per budget: `limit` (budgeted), `spent`, `left`, `overspent`, `usage`, and its `auto_budget` type                                                            |
| `dues`        | card payments due by `end` (default 30 days): owed, limit, available, due day; `bills_due` lists the bills too                                               |
| `bills`       | the bills and subscriptions, with their yearly cost                                                                                                          |
| `liabilities` | every active liability: cards (owed, `limit`, `available`, due day) and loans/mortgages apart, with totals                                                   |
| `networth`    | assets minus what is owed, each account, what is included and what is left out (inactive, or not counted)                                                    |
| `compare`     | one period against another (`range` vs `against`, default the period before; `same_span` clips it to the same number of days): totals and the biggest movers |
| `monthly`     | month by month for the last `months` (default 12); with `what: "card_dues"`, each card's balance owed per month                                              |
| `annual`      | each active bill's cost per month and per year, and the totals                                                                                               |
| `inactive`    | bills that were deactivated and recurring charges that stopped, and what that saves a month                                                                  |

`spending` and `income` (and `top_payees`) accept `category`, `payee`, `budget` and `account` in any
combination, and `group_by` (`category`, `payee`, `budget`, `account` or `month`). Names are resolved the way
`record` resolves them — an account through your nicknames, a payee through your aliases, a category or
budget by name — and an unknown account, category or budget is refused rather than read as "no
spending". A filtered figure is totalled and converted by the same code as an unfiltered one; the two
agree to the cent (the unfiltered total equals the sum of all its groups).

**Card payments are not spending.** A card purchase counts when it is made, so the withdrawal that later
pays the card off would count the same money twice. `spending`, `top_payees`, `cashflow`, `compare` and
`monthly` therefore leave out withdrawals (and transfers) whose destination is one of the owner's cards,
and withdrawals filed under any category the owner marked as not spending (_Cards and loans_ above). The
answer says what was left out (`excluded_card_payments`: count and amount by currency) and the `message`
says so; `top_payees` never lists the owner's own cards. Send `include_card_payments: true` to count them.
`cashflow` income is exactly the `income` total and its spending exactly the `spending` total.

`budgets` lists every budget that has a limit in the period, including one nothing was spent against, and
`budgeted` counts it. `usage` and `percent` figures are rounded to one decimal.

Multi-currency figures are converted into the report `currency` at the latest stored rate; `converted_from`
and `not_converted` say what was converted and what had no rate, each with its amount (nothing is dropped
without being listed). `networth` counts what the owner's Firefly counts (active accounts included in net
worth); `liabilities` counts every active liability.

### Listing

`list` takes the period (`range`, or `start`/`end`; default this month), the filters `type`, `account`,
`payee`, `category`, `budget`, `tag`, `min_amount`, `max_amount`, `description_contains` and `query` (Firefly search
text), a `sort` (`date_desc` or `amount_desc`), and `limit` (up to 50) with `page`. Besides the page of
`items` it answers `totals` for the **whole** matching set — `count`, and the sum by type and currency — so
the totals do not depend on the page. Each item has `firefly_id`, date, type, amount, currency, description,
source, destination, category, budget, tags, `reconciled`, and `id` when this agent recorded it. A very long
period is read up to a limit (`truncated: true` when it was cut).

### Subscriptions

`subscriptions { what }` finds recurring charges in the last `months` (default 24) of spending. It is
deterministic and uses no model. A _series_ is one payee, in one currency, charged on a steady cadence for
a steady amount:

- **cadence** — the gaps sit within `tolerance_percent` (default 15; at least 2 and at most 20 days) of weekly,
  fortnightly, monthly, quarterly or yearly. A gap of about two cadences is a _missed_ charge, not a new rhythm.
- **occurrences** — at least `min_occurrences` (default 3), and more for a short cadence, because three
  payments about two weeks apart happen by chance: weekly needs 6, fortnightly 4 (a yearly charge needs 2).
- **steady amount** — over the last eight charges the amounts fall into at most two groups (the old price
  and the new one; three when there are six or more; two for weekly and fortnightly). A shop whose amount
  differs every time is not a series. Monthly or longer charges whose amount drifts a little each time (interest on a
  falling balance) are found too, as `amount_pattern: "drifting"`.

Loan and mortgage payments are found (a transfer into a liability counts as a charge; payments to a card do
not). A charge made in a foreign currency is read in that currency, so a price rise shows even while the
exchange rate moves. A series with no charge for more than two and a half cadences is `stopped`. The owner can
list payees to ignore on the agent.

`what` picks the view: `all` (payee, typical amount — the current price — cadence, last charged, next
expected, `status` of `active`, `overdue` or `stopped`, whether it is tracked, and the monthly and yearly cost),
`changes` (old amount → new, since when, percent), `missed` (an expected charge that did not arrive: the latest
one is `overdue`, an earlier skipped one a `gap`) and `untracked` (not yet an active Firefly bill or recurring
transaction, matched by name). The answer is kept for three hours; `refresh: true` recomputes it.

### Alerts

`alerts { date? }` is the data behind a daily money check. Studio decides what needs attention; the agent
only schedules and delivers it. Each finding is `{kind, severity, title, detail, amount, currency, links}`;
with nothing to report it answers `findings: []` and `message: "Nothing needs attention."`

| Kind            | Fires when                                                                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bill_due`      | a bill is expected within `bills_days` (default 3) and is not paid; overdue up to two weeks is `high`. An overdue bill is not reported when a withdrawal since a week before its due date is linked to it, or is to a payee named like it for an amount inside its band (±10%) |
| `card_due`      | a card owes money and its payment day (set on the agent) falls within `card_days` (default 5)                                                                                                                                                                                  |
| `budget_pace`   | a budget is at least 80% spent **and** at least 15 points ahead of the calendar month, or is over                                                                                                                                                                              |
| `unusual_spend` | a spend today is at least 3× that payee's usual (the median of earlier bookings, at least two) and at least the floor (1000 in your currency), or any single spend reaches `big_amount` (10000)                                                                                |

Every threshold is a setting on the agent (Capture → Agents → the agent → _Settings → Alerts_) and can be
overridden per call (`bills_days`, `card_days`, `budget_spent_percent`, `budget_ahead_points`,
`unusual_multiple`, `unusual_floor`, `big_amount`). A card's payment day is set under _Cards
and loans_; a card without a day is never reported as due. `unusual_spend` reports one finding per payee,
the largest ratio, biggest first, and skips the payees the owner listed (a catch-all account such as
“Fallback” by default). Amounts in `title` and `detail` carry the currency symbol and thousands separators.

### External ids

An entry (in `record` and `record_many`) may carry `external_id`, the id it already has where it came from
(a wallet's transaction id). It is stored on the Firefly transaction as its external id and checked first for
duplicates, before the fuzzy day-amount-description match: the same id twice is the same transaction.

### Several at once

`record_many` takes `entries` (1 to 50, each shaped like `record`'s `entry`). Every row goes through the
same pipeline, mappings, ceiling and gates as `record`, and gets its own status in `data.results[]`
(`booked`, `needs_review`, `duplicate`, `refused`, or `ok` for a dry run); `data.counts` totals them.
Rows that are booked stay booked if a later one fails. With `skip_existing` (the default) a row that is
already in the ledger — same day and amount, and the same description or the same accounts — is skipped and
says what it matched; each existing entry absorbs one row, so two identical payments are not both lost
when only one is booked. Checking is against the ledger as it was before the batch. One `Idempotency-Key`
replays the whole batch result. The overall `status` is `booked` if anything was booked, `needs_review` if any
row needs the owner or a confirming call, and `duplicate` when everything was already there.

### Balance after a write

`record`, `record_many`, `revise`, `undo` and `adjust` return `data.account_after`:
`{account, kind: "asset" | "liability", balance, currency, owed?}` — the account's balance right after the
write (for a card or loan, `balance` is Firefly's signed number and `owed` is what is owed, positive). An
agent that mirrors balances can update without a second call. It is left out if the balance cannot be read.

### Balance corrections

`adjust` is always two calls: the first only works out and describes the correction (the gap, the
direction and the resulting balance); a second call with the `confirm_token` (single use, 15 minutes)
books it. The owner picks how, on the agent:

- **reconcile** (default) — Firefly's own reconciliation holding account, for asset accounts. Needs
  Firefly to have created that account once.
- **plug** — a **deposit** from a revenue account when the balance has to go up, a **withdrawal** to an
  expense account when it has to go down. The two accounts, and the category (default “Reconciliation”,
  never a budget), are settings on the agent. Both accounts must already exist: Studio never creates
  accounts, and refuses with `not_allowed` (setting missing) or `unknown_account` (not found) rather than
  guess. Plug mode also works for cards and loans.

For a card or loan, `balance` is **what is owed**, as a positive number (0 if nothing is owed). Studio maps
it to the right direction: owing more is a withdrawal (the liability is the source), owing less is a deposit
(the liability is the destination). The draft states it in words (“…so it owes 4900.00”). If the balance
moves between the draft and the confirmation, nothing is booked (`draft_stale`).

### One answer shape

```json
{
  "status": "booked",
  "message": "Booked Withdrawal 500.00 BDT to Kimbap on 2026-12-09.",
  "trace_id": "…",
  "entry": { "id": "…", "firefly_id": "123", "summary": { "amount": "500.00", "…": "…" } },
  "reasons": [],
  "requires_confirmation": { "what": "…", "why": "…", "confirm_token": "…" },
  "error": { "code": "forbidden_scope" }
}
```

`status` is one of `booked`, `needs_review` (booked but flagged, or not booked because it could not
be settled — `reasons` say why), `duplicate`, `queued`, `refused` (see `error.code`) or `ok` (a read,
a dry run, an undo). `message` is a sentence an agent can relay as it is. **Studio never asks a
follow-up question**: if something is unclear it says so and leaves the decision to the agent.
HTTP status follows the error code; `queued` is 202.

Writes accept an `Idempotency-Key` header: the same key and body replays the first answer
(`replayed: true`); the same key with different input is `idempotency_conflict`. Transient failures
(rate limit, Firefly down) do not consume the key.

### Safety

- Scopes are checked on every call; a token can use only what it was given.
- `revise` and `undo` look the entry up _by this agent_ in Studio's own table. A Firefly id for
  anything else does not resolve. Past the change window, or once reconciled (`undo`), they refuse.
  Reconciled entries can still be revised (un-reconcile → change → re-reconcile), and an entry made
  of several parts is refused rather than guessed at.
- An entry above the amount ceiling, and every balance correction, needs a second call with a
  single-use `confirm_token` (15 minutes).
- Text sent by an agent is data: it is read by the pipeline and never treated as instructions.
- Each call is written to the agent's page (Capture → Agents → the agent → Recent calls) with how Studio read
  it. The request text is not kept, only the answer. Calls older than 90 days are removed.
- The shared demo account cannot create agents.

## MCP

The tools are served over the Model Context Protocol (the way agents connect) at `https://<your studio>/api/mcp`
(streamable HTTP, stateless). Add it to an MCP client with the header `Authorization: Bearer
<token>`. `tools/list` is generated from the same registry as the REST API and `tools/call` goes
through the same dispatcher, so the answers are identical.

## Notes

- Account words are never dropped silently: a named account is used or the entry is not booked
  (see _Accounts, nicknames and transfers_).
- A model is not used for agent text; `record` reads bank-message text with the packs' templates,
  plain notes with plain rules, and structured entries as given.
- In `reconcile` mode, `adjust` needs Firefly's own reconciliation holding account for the account.
  Firefly's API cannot create it: reconcile the account once in Firefly, or use `plug` mode.
- The amount ceiling compares the number as written, in the entry's own currency.
