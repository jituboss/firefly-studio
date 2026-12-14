# Migrations and rollback

## What happens on boot

With `RUN_MIGRATIONS_ON_BOOT=true` (the default) the container runs
`dist/migrate.cjs` before the app starts. It takes a Postgres advisory lock, so
replicas starting together wait their turn. All pending migrations run in one
transaction. If one fails, the database is left as it was, the container exits
and Docker restarts it.

Migrations only go forward. There are no "down" scripts.

## Before every upgrade

1. Note the running version: `curl -s $APP_URL/api/health`.
2. Take a backup ([BACKUP.md](BACKUP.md)).
3. Upgrade to an exact version tag rather than `latest`, so there is something
   to go back to.

## 1.1.0

Migrations `0012` and `0013` add tables and columns and rename stored notification
kinds. To go back to 1.0.0, restore the backup taken before upgrading.

## The new version will not start

```bash
docker compose logs app --tail 100
```

| Log says                          | Do this                                               |
| --------------------------------- | ----------------------------------------------------- |
| `[migrate] failed`                | Nothing was applied. Set the previous image tag, `up` |
| `acquiring advisory lock…`, stuck | See "Stuck lock" below                                |
| `Invalid environment`             | Fix the named variable; the database is not involved  |

## The new version starts but is broken

If the release added no migration (nothing new under `drizzle/` between the two
tags), set the previous image tag and run `docker compose up -d app`.

If it did, restore the backup, then start the previous tag:

```bash
docker compose stop app
# restore firefly_studio as described in BACKUP.md
docker compose up -d app
```

Anything written to Studio after the backup is lost: users, connections,
preferences and saved views. Transactions live in Firefly III and are not
affected.

## Stuck lock

Find the holder, and end it only if it is not a migration still doing work:

```sql
select a.pid, a.application_name, a.state, now() - a.query_start as age, a.query
from pg_locks l join pg_stat_activity a using (pid)
where l.locktype = 'advisory';

select pg_terminate_backend(<pid>);
```

## Firefly III

Its upgrades have their own migrations and cannot be downgraded either. Back up
its database before changing its image tag.
