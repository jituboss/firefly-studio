# Agents

Agents let an AI assistant or a script **record spending, correct its own mistakes, and read your
figures** through a small API. It lives under the Capture menu (**Capture → Agents**) because it uses the same rules,
but an agent is not a Capture source: it has its own token and limits, and Capture's sources and
inbox never list it.

What it shares with Capture is your configuration. When an agent records something, it goes through
the same pipeline — **your** account mappings, rules, payee aliases, category and budget maps,
ignores — and the same gates (an unknown payee goes to the fallback and is flagged; nothing in the
text becomes a new account). Agents read that configuration; only you can change it.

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
parsing is not loosened), a requests-per-minute limit, and the tag put on everything it books.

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

| Tool         | Scope   | Does                                                                                             |
| ------------ | ------- | ------------------------------------------------------------------------------------------------ |
| `me`         | none    | who the token is, what it may do, whether Firefly is connected                                   |
| `vocabulary` | read    | the account, category, budget, payee and currency names that exist                               |
| `record`     | capture | record from `text` or a structured `entry`; `dry_run`, `allow_duplicate`, `confirm_token`        |
| `revise`     | entries | change an entry this agent recorded (amount, date, payee, account, category, budget, tags, note) |
| `undo`       | entries | remove an entry this agent recorded                                                              |
| `list`       | read    | transactions in a period / search; `scope: "mine"` lists this agent's entries with their ids     |
| `report`     | read    | `balances`, `spending`, `income`, `cashflow`, `budgets`, `dues`, `top_payees`, `bills`           |
| `adjust`     | adjust  | two steps: draft with `account` + `balance`, then confirm with `confirm_token`                   |

Reports call the same query and builder code as Studio's report pages, so an agent quoting a figure
and the page it is quoting agree to the cent. Quote them; do not recompute them.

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
- `adjust` needs Firefly's own reconciliation holding account for the account. Firefly's API cannot
  create it: reconcile the account once in Firefly, after which corrections work.
- The amount ceiling compares the number as written, in the entry's own currency.
