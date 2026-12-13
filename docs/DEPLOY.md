# Hosted deployment templates

> These templates have **not** been run on the platforms themselves. Treat the
> first deployment as a trial.

All three need `APP_ENCRYPTION_KEY` and `AUTH_SECRET` (`openssl rand -base64 32`
each), `APP_URL` set to the public address, and `DATABASE_URL`. Your Firefly III
must be reachable from the platform. Set `MAIL_TRANSPORT` to `smtp` or `resend`
for real users.

## Coolify

Paste [`deploy/coolify/docker-compose.example.yml`](../deploy/coolify/docker-compose.example.yml)
as a Docker Compose resource and set `APP_ENCRYPTION_KEY`.

## Railway

Create a project from the repository; [`railway.json`](../railway.json) selects
the Dockerfile. Add the Postgres and Redis plugins and point `DATABASE_URL` and
`REDIS_URL` at them. Set `PORT=3000`.

## Vercel + Neon

Import the repository; [`vercel.json`](../vercel.json) applies migrations during
the build. Use Neon's **direct** (not pooled) connection string, because the
migration lock needs one session. Set `REDIS_URL` too: without a shared cache,
separate instances can show stale figures after a write.

Preview deployments also run migrations, so give them their own database branch.
