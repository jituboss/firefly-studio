# Backup and restore

## What to keep

| Item                      | Holds                                         |
| ------------------------- | --------------------------------------------- |
| `firefly_studio` database | Users, connections, preferences, saved views  |
| `APP_ENCRYPTION_KEY`      | The only way to read the encrypted columns    |
| `AUTH_SECRET`             | Signs the short-lived sign-in MFA cookie      |
| `firefly` database        | Your money, if you also run Firefly III       |
| Firefly's upload volume   | Attachments                                   |
| Firefly's `APP_KEY`       | Needed to read Firefly's own encrypted values |

Redis is a cache and does not need a backup.

> **A database backup without `APP_ENCRYPTION_KEY` is incomplete.** Firefly
> access tokens, two-factor secrets, managed Firefly passwords, Capture message
> text and AI provider keys are encrypted with it. With the key lost, those
> cannot be recovered: connections must be added again and two-factor reset.
>
> After [rotating the key](KEY_ROTATION.md), older dumps still need the old key;
> keep it as long as you keep them.
>
> Store the key apart from the dumps. Someone who has both can read the tokens.

## Back up

The commands use the service names from the repository's compose file.

```bash
docker compose exec -T postgres pg_dump -U firefly_studio -Fc firefly_studio > studio.dump
docker compose exec -T postgres pg_dump -U firefly_studio -Fc firefly > firefly.dump

docker compose exec -T firefly tar czf - -C /var/www/html/storage/upload . > uploads.tgz
```

The dumps are consistent while the app is running.

## Restore

This **replaces** the current databases. Stop the apps first.

```bash
docker compose stop app firefly

docker compose exec -T postgres psql -U firefly_studio -d postgres \
  -c 'drop database firefly_studio' -c 'create database firefly_studio owner firefly_studio' \
  -c 'drop database firefly' -c 'create database firefly owner firefly'

docker compose exec -T postgres pg_restore -U firefly_studio -d firefly_studio \
  --no-owner --exit-on-error < studio.dump
docker compose exec -T postgres pg_restore -U firefly_studio -d firefly \
  --no-owner --role=firefly --exit-on-error < firefly.dump

docker compose up -d app firefly
docker compose exec -T firefly tar xzf - -C /var/www/html/storage/upload < uploads.tgz
```

Skip the `firefly` lines if Firefly III runs elsewhere.

## Check it

`curl -s $APP_URL/api/ready` should report `"status":"ready"`. Sign in and open
the dashboard: figures there prove the key matches the database.

Try a restore on a spare machine now and then. An untested backup is a guess.
