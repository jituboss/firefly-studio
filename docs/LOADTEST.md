# Load test

A [k6](https://k6.io) script that browses Firefly Studio as one signed-in user
against a ledger of about 50,000 transactions. It answers "does this stay quick
when the ledger is big", not "how many users can one instance carry" — see
[What this does not tell you](#what-this-does-not-tell-you).

- [`scripts/loadtest/seed-transactions.mjs`](../scripts/loadtest/seed-transactions.mjs) — fills a throwaway Firefly III through its API
- [`scripts/loadtest/k6.js`](../scripts/loadtest/k6.js) — the test

## Run it

Use a **throwaway** Firefly III and a throwaway Studio. The seed writes tens of
thousands of rows and does not clean up.

1. Start a disposable stack and sign up one user, as in
   [TESTING.md](TESTING.md#a-disposable-stack-as-ci-builds-it).
2. Fill the ledger:

   ```bash
   FIREFLY_URL=http://127.0.0.1:8080 FIREFLY_TOKEN=<token> COUNT=50000 \
     node scripts/loadtest/seed-transactions.mjs
   ```

   The API takes about 40 requests a second at first and slows as the database
   grows. Past a few thousand rows it is quicker to seed a few thousand through
   the API and then multiply them with SQL inside the throwaway Firefly
   database, shifting every id; the 2026-12-15 run below did that.

3. Take that user's session cookie (the `fs_session` value from a signed-in
   browser) and run the test:

   ```bash
   docker run --rm -i \
     -e BASE_URL=http://host.docker.internal:3000 \
     -e SESSION_COOKIE='fs_session=…' \
     -e VUS=30 \
     grafana/k6 run - < scripts/loadtest/k6.js
   ```

   Clear the `rate_limits` table first if you have been signing in a lot.

## What it does

Thirty seconds ramping up, ninety seconds at the peak (`VUS`, 30 by default),
thirty seconds down. Each virtual user loads the dashboard, two pages of
transactions, accounts, budgets and reports with a one-to-three-second pause
between them, and about one iteration in ten also calls the browser-facing proxy
for a page of transactions. It checks every response is a 200 and fails if:

| Measure                           | Limit             |
| --------------------------------- | ----------------- |
| Page render, 95th percentile      | under 2.5 s       |
| Proxy to Firefly, 95th percentile | under 2.5 s       |
| Health check, 95th percentile     | under 200 ms      |
| Failed requests                   | under 1 % of each |

## Result, 2026-12-15

|          |                                                              |
| -------- | ------------------------------------------------------------ |
| Ledger   | 52,104 transactions (Firefly III 6.7.15)                     |
| Load     | 30 virtual users at peak, 1,339 requests, about 8.5 a second |
| Machine  | Docker Desktop on a laptop, everything on one host           |
| Failures | none                                                         |

| Request                                 | Average | 95th percentile |
| --------------------------------------- | ------- | --------------- |
| Pages                                   | 52 ms   | 121 ms          |
| Health check                            | 6 ms    | 16 ms           |
| Proxy, an unscoped page of transactions | 1.24 s  | 1.49 s          |

Every threshold passed. The pages are quick because they ask Firefly for one
period at a time (this month by default) and the answers are cached. The slow
row is the proxy listing the whole 52,000-transaction ledger with no date range:
that time is Firefly's, and it is why the transactions page always scopes by
date.

## What this does not tell you

- **One user.** The test shares one session so that it measures the app, not
  the sign-in rate limit. It says nothing about many accounts at once.
- **One host.** App, Firefly and databases shared a laptop. A real deployment
  has separate resources and network hops.
- **Cloned data.** The 50,000 rows repeat about 2,000 distinct ones, so
  searches and reports behave like a ledger with few distinct payees.
- **Warm caches.** After the first request most answers come from the cache.
  The proxy row is the uncached case.

Re-run it before a release that touches how pages read from Firefly.
