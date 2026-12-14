# Security policy

## Reporting a vulnerability

**Do not open a public issue.** Report privately through GitHub:
[Security → Report a vulnerability](https://github.com/jituboss/firefly-studio/security/advisories/new).

Please include the version (the nav shows it, or `GET /api/health`), what you
did, what happened, and what you expected. A proof of concept against your own
instance helps more than a description.

This is a small project with no security team and no bug bounty. Expect a first
response within a week. If a report is valid you will be credited in the
advisory unless you ask not to be.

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
| Inbound callbacks   | The Firefly webhook receiver, the unsubscribe link and the notification open route. Acting without a valid signature or session is a finding.                                     |
| Cross-tenant access | Anything that lets one app account read or write another's data, in our database or through their Firefly connection.                                                             |

Out of scope: vulnerabilities in Firefly III itself (report those to
[the Firefly III project](https://github.com/firefly-iii/firefly-iii/security/policy)),
findings that need an already-compromised host or database, missing hardening
headers with no demonstrated impact, and reports produced solely by a scanner
without a working exploit.

## Supported versions

Fixes go into the newest 1.x release. Upgrade to it before reporting.

## Known gaps

The 1.0.0 [security review](SECURITY_REVIEW.md) lists them under "Accepted gaps".
They are not new findings, though a report showing one is exploitable in a way
not described there is. Nothing here has been audited by anyone outside the
project.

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

Two things the app cannot do for you:

1. **Back up `APP_ENCRYPTION_KEY` separately from the database.** It decrypts
   every stored token. Losing it means every user re-enters theirs; leaking it
   alongside a database dump means every token is exposed.
2. **Keep `FIREFLY_ALLOW_PRIVATE_NETWORKS=false` on anything internet-facing.**
   It exists for LAN self-hosting, and it is the single setting that turns the
   SSRF guard off.
