# Security review for 1.0.0 (OWASP ASVS 4.0 Level 2)

**What this is:** a self-review done by an AI coding assistant working on this
project, on 2026-12-13. It read the authentication, session, proxy, token,
file and outbound-request code, and probed a disposable running stack. It works
chapter by chapter; it did **not** verify every ASVS requirement one by one, and
it is **not** an independent penetration test.

## Findings, all fixed in 1.0.0

| #   | Severity | Finding                                                                                              | ASVS     |
| --- | -------- | ---------------------------------------------------------------------------------------------------- | -------- |
| 1   | High     | Capture and agent tokens kept working after their account was suspended or deleted                   | 3.3, 4.1 |
| 2   | High     | Deleting an account left its Firefly tokens, two-factor secret and other credentials in the database | 8.3      |
| 3   | Medium   | The SSRF guard resolved a host, then the connection resolved it again (DNS rebinding)                | 12.6     |
| 4   | Medium   | A two-factor code could be used again within its time window                                         | 2.8      |
| 5   | Medium   | Sign-up answered differently for an address that already had an account                              | 2.2      |
| 6   | Medium   | CSV exports did not neutralise spreadsheet formulas in payee names and notes                         | 5.3      |
| 7   | Low      | Part of the IPv6 link-local range was not blocked                                                    | 12.6     |
| 8   | Low      | Two requests racing could spend one recovery code twice                                              | 2.6      |
| 9   | Low      | Password re-checks for disabling two-factor and deleting an account were not rate limited            | 2.2      |
| 10  | Low      | Older reset links stayed valid after a password reset                                                | 2.5      |
| 11  | Low      | Opening someone else's verification link switched a signed-in browser to their account               | 3.2      |
| 12  | Low      | An encoded `..` in a proxy path could reach Firefly as a different path                              | 5.1      |
| 13  | Low      | Decryption accepted a shortened authentication tag                                                   | 6.2      |

## By chapter

| Chapter                 | Result  | Notes                                                                            |
| ----------------------- | ------- | -------------------------------------------------------------------------------- |
| V1 Architecture         | Partial | ADRs record the main decisions; no formal threat model                           |
| V2 Authentication       | Partial | Argon2id, rate limits, TOTP, hashed single-use tokens. Gaps below                |
| V3 Sessions             | Pass    | Server-side, hashed, revocable, idle and absolute expiry, HttpOnly cookies       |
| V4 Access control       | Pass    | Server actions and routes checked for a session; records are scoped by user      |
| V5 Validation, encoding | Pass    | Spec-checked proxy, parameterised queries, no raw HTML sinks found               |
| V6 Cryptography         | Pass    | AES-256-GCM with per-record keys; rotation in [KEY_ROTATION.md](KEY_ROTATION.md) |
| V7 Errors and logging   | Pass    | Redaction list, audit trail, generic errors                                      |
| V8 Data protection      | Pass    | Tokens never reach the browser; no-store on proxied data                         |
| V9 Communications       | Partial | HSTS sent; TLS is the operator's proxy, and plain HTTP to a LAN is allowed       |
| V10 Malicious code      | Pass    | Dependency audit and secret scan gate every release                              |
| V11 Business logic      | Partial | Writes are rate limited per user; no anomaly detection                           |
| V12 Files and resources | Pass    | Size limits, forced download with a sandbox policy, SSRF guard                   |
| V13 API                 | Partial | Bearer tokens with scopes; request size limits are loose (below)                 |
| V14 Configuration       | Partial | Nonce CSP and security headers; styles still need `unsafe-inline`                |

## Accepted gaps

Closed in 1.1.0: change password, password re-entry when turning on two-factor,
passkeys, and size limits on the Capture, agent and MCP endpoints.

- The sign-in limit counts per address, so someone can lock a known address out
  for 15 minutes. Without `ACCESS_LOG_TRUST_PROXY=true` behind a proxy, all
  clients also share one per-IP bucket.
- The console mail transport writes sign-in links to the log.
- The breached-password check is off unless `PASSWORD_BREACH_CHECK=true`.
- Two-factor secrets are encrypted but not bound to their row.
- A few moderate dependency advisories are accepted, each explained in
  `pnpm-workspace.yaml`.

## Added in 1.1.0

Not part of the 1.0.0 review, and reviewed only by their author:

| Surface            | What protects it                                                          |
| ------------------ | ------------------------------------------------------------------------- |
| Passkeys           | Password to add or remove; one-time challenge; user verification required |
| Firefly webhook    | Off until enabled; HMAC signature and age check; the body is not trusted  |
| Unsubscribe link   | Signed; only turns one kind of email off; a visit alone changes nothing   |
| Notification cron  | 404 without `CRON_SECRET`                                                 |
| Push device tokens | Tied to a session; revoking it silences the device                        |

A passkey signs in without a two-factor code, because it is already two factors.
Resetting a forgotten password does not remove passkeys: check the list under
Settings → Security after recovering an account.

## Probed on a running stack

Suspended and deleted accounts are refused on token endpoints; a replayed
two-factor code is refused; anonymous and forged-cookie requests get 401;
writes without a CSRF token, destructive calls without step-up, webhook paths
and traversal attempts are refused; account deletion leaves no credential rows.

## Re-check for 1.2.2

Done on 2026-12-15 by the same AI coding assistant that wrote most of the code,
so it shares that author's blind spots. It is a second look at what changed since
the 1.0.0 review, not an independent audit.

**What it covered.** Every route under `app/api` and how it authenticates; the
token-based endpoints (Capture, agent, MCP); the cron and webhook endpoints; the
unsubscribe link; session cookie flags; the security headers; the redirect after
sign-in; the container user; the dependency audit; a secret scan over the whole
git history; and the new export route.

| #   | Severity | Finding                                                                                                                                                                     | Fixed |
| --- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1   | Low      | Four audit records (connection added, data destroyed, and the failed destroy) took the client address straight from `X-Forwarded-For`, so a visitor could write any address | 1.2.2 |

The rest held up: cron secrets are compared in constant time and the endpoints
404 when unset; Capture, agent and MCP tokens are 256 random bits, stored hashed,
and their endpoints cap the body size and rate limit per source; the unsubscribe
link needs a POST; the session cookie is HttpOnly and `SameSite=Lax`; nothing
reads the `next` parameter, so there is no open redirect; the image runs as a
non-root user; the history scan found no secrets; the dependency audit reports
only the three moderate advisories already accepted, with reasons, in
`pnpm-workspace.yaml`.

**The export route** (`/api/export/[resource]`, new in 1.2.2) was written with
these in mind: it needs a session; the resource is matched against a fixed list
and the upstream path is built from the match, never from the request; dates are
validated as real days; it is limited to ten a minute per user; the file name is
chosen by the app; and every download is recorded in the audit trail. The file
is Firefly's own CSV, passed through. The app's other CSV exports neutralise
spreadsheet formulas (finding 6 in 1.0.0); this one does not, because changing
cells would change amounts, so the page says so.

**Still true.** The accepted gaps above stand. No penetration test has been done,
and an independent review is still the most useful thing that could be added.
