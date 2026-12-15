# Security policy

## Reporting a vulnerability

**Do not open a public issue.** Report privately through GitHub:
[Security → Report a vulnerability](https://github.com/jituboss/firefly-studio/security/advisories/new).

Please include the version (the nav shows it, or `GET /api/health`), what you
did, what happened, and what you expected. A proof of concept against your own
instance helps more than a description.

This is a small project with no security team and no bug bounty. Expect a first
response within a week. For a valid report the aim is a fix in the next patch
release, with the advisory published once the fixed image is available. You will
be credited in the advisory unless you ask not to be.

Please give a reasonable time to fix before disclosing publicly, and test only
against an instance you own.

## What is in scope

Firefly Studio is a client. It holds your Firefly III **Personal Access Token**,
your app account credentials, and your app-side preferences — it does not hold
your ledger, which stays in Firefly III. The things worth attacking here are:

| Area                | Why it matters                                                                                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Firefly proxy   | `/api/ff/[...path]` injects the decrypted PAT server-side. Anything that reaches another user's connection, or escapes the spec-generated path allowlist, is a finding.           |
| Token storage       | PATs are sealed with AES-256-GCM under `APP_ENCRYPTION_KEY`. Recovering a token without the key is a finding.                                                                     |
| SSRF                | The Firefly base URL is user-supplied. Reaching a host the guard is supposed to refuse — cloud metadata, loopback, link-local, or via DNS rebinding or a redirect — is a finding. |
| Session handling    | Sessions are database-backed and revocable. Forging one, or using one after it has been revoked, is a finding.                                                                    |
| Authentication      | Sign-in, reset, email verification, TOTP, and the step-up re-auth that gates destructive operations.                                                                              |
| Data export         | `/api/export/[resource]` streams Firefly's own CSV. Reaching it without a session, reading another account's data, or building an upstream path from the request is a finding.    |
| Inbound callbacks   | The Firefly webhook receiver, the unsubscribe link and the notification open route. Acting without a valid signature or session is a finding.                                     |
| Cross-tenant access | Anything that lets one app account read or write another's data, in our database or through their Firefly connection.                                                             |

Out of scope: vulnerabilities in Firefly III itself (report those to
[the Firefly III project](https://github.com/firefly-iii/firefly-iii/security/policy)),
findings that need an already-compromised host or database, missing hardening
headers with no demonstrated impact, and reports produced solely by a scanner
without a working exploit.

## Supported versions

Fixes go into the newest 1.x release; older releases are not patched. Upgrade to it before reporting.

## Known gaps

The [security review](SECURITY_REVIEW.md) lists them under "Accepted gaps".
They are not new findings, though a report showing one is exploitable in a way
not described there is. The reviews so far were done by the project itself (an
AI coding assistant, then re-checked in 1.2.2); nothing here has been audited by
anyone outside it, and an independent review is welcome.

## What the app already does

- The PAT never reaches the browser. Every Firefly call is proxied server-side
  ([ADR-0002](adr/0002-proxy-all-firefly-traffic.md)).
- The proxy allows only paths present in the vendored OpenAPI spec, and refuses
  the webhook endpoints outright.
- Destructive operations sit behind step-up re-authentication.
- Passwords are Argon2id. Sessions live in Postgres and can be revoked
  individually; sign-in is rate-limited per account.
- TOTP two-factor with single-use recovery codes, and passkeys.
- A strict Content-Security-Policy with a per-request nonce, plus HSTS,
  `frame-ancestors 'none'`, COOP/CORP and `nosniff`.
- CSRF double-submit on every route handler that writes, alongside the
  `SameSite=Lax` session cookie.
- Exports are streamed from Firefly under the signed-in user's own token, rate
  limited, and recorded in the audit trail.
- Audit and session records take the client address only from a proxy you have
  said to trust (`ACCESS_LOG_TRUST_PROXY`), never from a header the client can
  write.
- Every push is scanned for committed secrets (gitleaks) and audited for
  vulnerable dependencies at `moderate` and above; the single advisory we
  accept is listed in `pnpm-workspace.yaml` with the reasoning.
- Outbound Firefly and model-server URLs are checked against the SSRF guard
  before the request and again as the connection is made, with private-network
  access off by default. Redirects are not followed.
- `APP_ENCRYPTION_KEY` can be [rotated](KEY_ROTATION.md) without re-connecting.
- Suspending or deleting an account stops its Capture and agent tokens, and
  deletion erases its stored credentials.
- Logs redact anything token-shaped; Sentry is opt-in and receives an internal
  user id, never an email address.

## Operator responsibilities

Three things the app cannot do for you:

1. **Back up `APP_ENCRYPTION_KEY` separately from the database.** It decrypts
   every stored token. Losing it means every user re-enters theirs; leaking it
   alongside a database dump means every token is exposed.
2. **Keep `FIREFLY_ALLOW_PRIVATE_NETWORKS=false` on anything internet-facing.**
   It exists for LAN self-hosting, and it is the single setting that turns the
   SSRF guard off.
3. **Set `ACCESS_LOG_TRUST_PROXY=true` only behind a proxy that overwrites
   `X-Forwarded-For`.** Without it, every client is recorded as the proxy's
   address; with it and no such proxy, a visitor can write any address into the
   audit trail and share your per-address rate limits.

## Keeping up to date

Fixes for known vulnerabilities reach the repository as pull requests, and
anything that cannot be fixed that way is tracked as an issue.

| What                                     | How it shows up                                                                                            |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| An advisory for a package we use         | A Dependabot security-update pull request, straight away                                                   |
| Routine package, action and image bumps  | Dependabot pull requests, weekly                                                                           |
| A new Firefly III release                | A Dependabot pull request, with the spec and client refreshed ([FIREFLY_UPGRADES.md](FIREFLY_UPGRADES.md)) |
| An advisory with no fix yet              | A `security-tracking` issue from the daily audit, closed automatically when it clears                      |
| A vulnerability in the published image   | A `security-tracking` issue from the daily image scan                                                      |
| A pull request that adds a risky package | A failing dependency-review check                                                                          |
| A flaw in our own code                   | A CodeQL alert under Security → Code scanning                                                              |

The workflows are [`security.yml`](../.github/workflows/security.yml) and
[`codeql.yml`](../.github/workflows/codeql.yml), and the Dependabot rules are in
[`dependabot.yml`](../.github/dependabot.yml). Every push is also gated on the
audit, a secret scan and the tests ([`release.yml`](../.github/workflows/release.yml)).

**Switch these on once, in the repository's Settings → Code security** (they are
settings, not files, so nothing in the repository can turn them on):

- **Dependabot alerts**
- **Dependabot security updates** — this is what opens the pull request for an
  advisory straight away
- **Private vulnerability reporting** — the "Report a vulnerability" link above
  needs it
- **Secret scanning** and **push protection**
- **Code scanning** (CodeQL, which the workflow above feeds)

To act on it: open the repository's Pull requests tab filtered by the
`dependencies` label, merge what passes, and look at Issues labelled
`security-tracking` for anything that needs a decision.
