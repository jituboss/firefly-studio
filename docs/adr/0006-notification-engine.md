# 6. Notifications: an in-process scheduler, polling first, webhooks by choice

Date: 2026-12-14
Status: Accepted

(0005 is reserved for the native mobile client, not yet decided.)

## Context

Studio has to notice things nobody is looking at: a bill falling due, a budget
passing its limit, a transaction added by an importer. Firefly III offers no
event stream. It does offer webhooks, but they need Firefly to reach Studio,
which is not true everywhere, and they are switched off by default. A separate
worker and queue would be a second process for every self-hoster to run.

## Decision

- **A scheduler inside the app process.** A tick a minute; each job is claimed by
  one conditional upsert in `job_runs`, so replicas never run the same one and a
  restart loses nothing. `SCHEDULER=external` hands the tick to cron instead.
- **Polling is the source of truth.** Each connection is swept every five
  minutes, and sooner after a change made through Studio.
- **Webhooks are an opt-in accelerator.** A delivery only says "look now";
  nothing in its body is believed. Its signature (HMAC-SHA3-256, secret made by
  Firefly) is the authentication.
- **One notification per event**, by a unique key per user, whichever path saw it.
- **Push is FCM, spoken directly**, and stays off until an operator configures it.

## Consequences

- No new service to run.
- Without webhooks, a change made outside Studio takes up to five minutes. A
  delivery that arrives just after a sweep also waits for the next one.
- A burst is summarised per sweep rather than held for a window.
- Amounts in push messages pass through Google, so they are off by default.
