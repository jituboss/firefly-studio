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
