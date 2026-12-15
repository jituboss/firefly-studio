# Firefly Studio user guide

Firefly Studio is a web app for [Firefly III](https://firefly-iii.org). Your
money data stays in Firefly III; Studio keeps only your sign-in and settings.

## Install

You need Docker with Compose.

1. Copy [the example stack](../../deploy/truenas/docker-compose.example.yml) to
   `docker-compose.yml`. It runs Studio, Firefly III, Postgres and Redis, on
   TrueNAS or any Docker host.
2. Replace every `CHANGE_ME_` value. The comments in the file show how to
   generate each one.
3. Run `docker compose up -d` and open the address you set as `APP_URL`.

To build from source instead, follow the [main README](../../README.md#quick-start).

## Configure

| Variable              | Purpose                                                                           |
| --------------------- | --------------------------------------------------------------------------------- |
| `APP_URL`             | The address people open. Email links are built from it                            |
| `DATABASE_URL`        | Postgres connection                                                               |
| `APP_ENCRYPTION_KEY`  | Encrypts stored tokens. [Keep a copy](../BACKUP.md), [rotate](../KEY_ROTATION.md) |
| `AUTH_SECRET`         | Signs the 2FA step                                                                |
| `REDIS_URL`           | Optional cache; without it each process caches in memory                          |
| `MAIL_TRANSPORT`      | `console` (links go to the log), `smtp` or `resend`                               |
| `MANAGED_FIREFLY_URL` | Offers to create a Firefly III account for each person                            |

The [main README](../../README.md#configuration) lists the rest.

## First sign-in

### 1. Create an account

![Sign-up form](images/sign-up.png)

Open the link in the confirmation email. With the `console` transport, find it
with `docker compose logs app`.

### 2. Connect Firefly III

![Choosing where your data lives](images/onboarding-connect.png)

- **Use this one** appears when the server offers a managed Firefly III. It
  creates the account for you.
- To use your own, enter its address. Then, in Firefly III, open
  **Options → Profile → OAuth**, create a **Personal Access Token** and paste it.

### 3. Set preferences

![Preferences step](images/onboarding-preferences.png)

## Everyday use

Add an account under **Accounts → New**:

![New account form](images/new-account.png)

Record spending with **Add transaction**. Pick the account the money leaves and
type who received it. **Add split** divides one payment into several lines.

![New transaction form](images/new-transaction.png)

The dashboard sums up the period. **Customize** rearranges it.

![Dashboard](images/dashboard.png)

## Recurring payments

Rent, a subscription or a standing order can be a recurring transaction
(**Recurring → New**, or **Make recurring** on any transaction). When the real
payment also arrives some other way, by text message, an import or by hand, it
is not recorded twice. If the amount matches exactly and the account and payee
are the same within four days, the two are merged into the scheduled entry,
which keeps its history, and you get a notification. A close amount is only
flagged for you to look at. This runs with the notification scheduler, so keep
`SCHEDULER` on.

## Exporting your data

**Settings → Danger zone → Export your data** downloads any of nine datasets as
CSV: transactions (optionally between two dates), accounts, subscriptions,
budgets, categories, piggy banks, recurring transactions, rules and tags. Take
one before anything destructive. Spreadsheets run text that starts with `=`,
`+`, `-` or `@` as a formula, so open a file from someone else's ledger with
care.

## Notifications

The bell shows what needs attention. Choose what you hear about, and where, under
**Settings → Notifications**. Push needs a Firebase project ([PUSH.md](../PUSH.md)).

## Passkeys

Add one under **Settings → Security**, then use **Sign in with a passkey**. Your
browser offers passkeys only over HTTPS on a hostname (not a bare IP address), or
on `localhost`.

## Upgrading

Back up first ([BACKUP.md](../BACKUP.md)), change the image tag (or pull `latest`) and
restart; migrations run on boot. 1.1 changed the database; the 1.2 releases did not.
The [changelog](../../CHANGELOG.md) lists what behaves differently, and
[ROLLBACK.md](../ROLLBACK.md) covers going back.

## Troubleshooting

| Problem                                | Cause and fix                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| No confirmation email                  | Check `MAIL_TRANSPORT`. With `console`, the link is in the app log             |
| Email links point at the wrong host    | Set `APP_URL` to the address you actually use                                  |
| "Could not reach that address"         | The address must work from the server. In Docker, `localhost` is the container |
| A LAN or `http://` address is refused  | Set `FIREFLY_ALLOW_PRIVATE_NETWORKS` / `FIREFLY_ALLOW_INSECURE_HTTP` to `true` |
| "That address returned a web page"     | A proxy or login page sits in front of the Firefly III API                     |
| "Firefly III rejected that token"      | Create a new token and reconnect                                               |
| Managed setup says registration closed | Turn off single user mode in Firefly III                                       |
| "Personal access client not found"     | Run `php artisan passport:client --personal --provider=users` in Firefly III   |
| The container keeps restarting         | Read `docker compose logs app`; see [ROLLBACK.md](../ROLLBACK.md)              |

`/api/health` says whether the app is running and which version. `/api/ready`
also checks the database.
