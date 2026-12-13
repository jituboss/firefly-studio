# Capture

Capture turns bank and wallet messages into Firefly III transactions. A phone (iOS Shortcut or an
Android forwarder) POSTs each SMS to Firefly Studio; Studio reads it, matches it to your accounts,
and books it. Anything it is unsure about waits in the Capture inbox instead of being guessed.

Email alerts and statement upload are planned: they are the same pipeline with a different front
door (`ingest_sources.kind`).

Programs and AI assistants are **not** Capture sources: they connect under the **Agents** tab (`docs/AGENTS.md`) with their own
tokens. They do use the rules and account mappings you keep here, read-only.

Suspending or deleting an account stops its tokens at once; deleting it also removes
them and everything stored with them.

## How a message is handled

1. **Stored** — the raw text is sealed (AES-GCM) and deleted after `CAPTURE_RETENTION_DAYS` (90).
2. **Filtered** — OTPs, promos, merchant receipts, wallet add-money credits and bill notices are
   skipped, with the reason recorded (`lib/ingest/filters.ts`).
3. **Read** — the templates of the source's active _packs_ first. A language model is asked
   only when no template fits, and only if the user configured one.
4. **Resolved** — card/wallet → your account (`account_ref` rules; see _Account nicknames_
   below), then your own rules, then payee → category → budget. Nothing is invented: a category or budget is used only if it exists
   in the user's Firefly (or is bound by a rule).
5. **Gated** — unknown payee → the fallback account + `needs-review` tag; unknown income → the
   black-hole account; no account → inbox. All names are per-source settings.
6. **De-duplicated** — provider reference, fingerprint, and same-amount checks against Firefly.
7. **Booked** — or retried with backoff if Firefly was unreachable.

Every step is recorded as a trace you can expand in the inbox; the Playground runs the same
pipeline on pasted text without booking.

## Endpoint

`POST /api/capture/sms` (also reachable as `/webhook/sms`) with `Authorization: Bearer fsc_…`.
Body: JSON, form or plain text; keys `sms|message|text|body|content` and optional `sender|from`.
`GET` on the same path is an unauthenticated health check. Tokens are shown once and stored hashed;
rotate from the source's settings.

## Language model (optional)

Settings → Capture → Model. Ollama, any OpenAI-compatible endpoint, or Anthropic. Digit runs of
five or more are masked to their last four before text leaves the server; balances are removed
unless you opt in. A daily call limit applies. Operators can set an instance default with
`CAPTURE_AI_PROVIDER`, `CAPTURE_AI_MODEL`, `CAPTURE_AI_BASE_URL`, `CAPTURE_AI_API_KEY`.

## Three layers

| Layer      | Lives in               | Knows                                                                                                                                                                          |
| ---------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Engine     | `lib/ingest/*`         | How to read, resolve, gate and book. No bank, shop or region names (a unit test scans for them).                                                                               |
| Packs      | `lib/ingest/packs/*`   | Facts about the world: message templates, well-known payees and keywords mapped to _concepts_, skip rules, model hints. Ships `bd` (Bangladeshi banks and bKash) and `global`. |
| User rules | `ingest_mappings` (DB) | Your cards, shops, categories, budgets, ignore patterns. Never in the repo.                                                                                                    |

Packs speak in **concepts** (`food`, `groceries`, `transport`, `income`, … — `lib/ingest/concepts.ts`).
A concept becomes one of the user's categories by (1) a `category` rule bound to it, (2) an existing
Firefly category whose name matches the concept's synonyms, else (3) it stays uncategorised and the
trace says why.

To add a country or provider, add a folder under `lib/ingest/packs/`, export a `Pack`, and register
it in `packs/index.ts`. Each source chooses its packs (sources created before packs existed use all).

## Rules, presets and profiles

Rule kinds: `account_ref`, `rule`, `payee_alias`, `ignore`, `category_budget`, `category`,
`keyword`, `travel`. Patterns are regexes where noted; nested quantifiers such as `(a+)+` are
rejected (ReDoS guard) and a user is capped at 3000 rules.

### Account nicknames, transfers and cards

An `account_ref` rule is a nickname for one of your Firefly accounts (`gold` → _Gold Card_). It matches when the text names it, or, for a number, when it ends the masked reference.

- **The most specific nickname wins.** Rules are tried longest first, whatever order they were
  added or imported in, so `nb visa usd` beats `nb visa` beats `nb`. Equally long ones keep the
  order they were created in.
- **An account's own name beats a shorter nickname inside it.** Text that is exactly the name of
  one of your accounts (`NB Home Loan`) means that account, even if a nickname (`nb`) appears in
  it. A nickname that is exactly the text still wins, because you wrote it.
- Whatever resolves is booked under the account's own spelling in Firefly (`mywallet` → `MyWallet`).
- **A transfer resolves both ends** the same way. If the receiving account is not one of yours,
  nothing is booked (it is never replaced by the source or a default), and a transfer from an
  account to itself is refused.
- **Card → wallet is a deposit.** Money that moves from a credit card (a liability, or an asset
  Firefly marks as a card) into an asset account such as a wallet or a bank account is a card
  cash advance or top-up: Firefly books it as a _deposit_ into the asset, with the card as the
  source. Asset → card stays a transfer, which is how a card payment is recorded. The same rule
  applies to bank messages and to agents' entries (`settleTransfer` in `lib/ingest/pipeline.ts`).

A **profile** is JSON (`{version:1, name?, packs?, policy?, mappings[]}`): export one from Capture →
Rules, import it on another instance, or pick it in the _Add a source_ wizard ("My own profile"),
which prefills packs, tag and fallback names. **Presets** are shipped profiles (a starter category
set, one per concept) applied from Rules.

## Card statements

A statement notice is not a transaction and is skipped. Switch on **Book card interest from
statements** on a source and Studio compares the total due with what Firefly has on the card on the
day the message arrived. If more is due, the difference is booked from the card to the interest
payee, tagged `card-interest` and `needs-review`, once per card per statement month. Nothing is
booked when Firefly already has as much or more.

The card is found by its number (`**5524`) through your card rules. It must be a liability you owe,
in the statement's currency. A purchase Firefly never received looks the same as interest, so check
the flagged entry.

## Learning from your review

Correct a booking tagged `needs-review` (on its page, in the review list, or with a bulk edit) and
the tag is removed. If the correction names a real payee, Studio adds an exact payee rule for the
name the message used, so the next one is booked there without a flag.

It stays silent rather than guess: no rule for split transactions or transfers, for generic names
(`POS`, `Payment`), when the payee is still the catch-all, or when any rule of yours already matches
the name. A rule it learned is marked as such under Capture → Rules, can be undone from the
transaction page, and is updated if you correct that same transaction again. Duplicate rules are
refused. The code is `lib/history/learning.ts`.

## Moving from the old standalone webhook

Add a source, open "Keep the token my phone already uses" and paste the Shortcut's current token:
the phone keeps working with no change. Import your profile first for rules and policy.

## Shared demo

The demo account can use the Playground and rules but cannot create sources, rotate tokens, save a
model key or run the model; sources owned by the demo account answer 403 on the endpoint.

## Not yet ported from the old standalone webhook

- Paired-SMS correlators (needs a pending-pairs table and a sweeper flush): (EBL home-loan interest + principal split; EBL USD card payment pair).
- Bill-SMS card-interest detection (currently bill notices are skipped).
- A status endpoint for external monitoring.
