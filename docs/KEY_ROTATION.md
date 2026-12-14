# Rotating `APP_ENCRYPTION_KEY`

The key encrypts Firefly tokens, two-factor secrets, webhook secrets, managed Firefly passwords,
Capture message text and AI provider keys. Rotate it if it may have leaked, or
on your own schedule. Nobody has to reconnect.

[Back up](BACKUP.md) the database and keep the old key until you are done.

## Steps (one app container)

1. Generate a key: `openssl rand -base64 32`.
2. Set `APP_ENCRYPTION_KEY` to the new key and `APP_ENCRYPTION_KEY_PREVIOUS` to
   the old one. Run `docker compose up -d app`. Both keys can now be read, and
   anything saved from here on uses the new one.
3. Re-wrap the existing rows. This is safe while people are using the app:

   ```bash
   docker compose exec app node dist/rotate-key.cjs
   ```

4. Confirm nothing is left. It must exit without an error:

   ```bash
   docker compose exec app node dist/rotate-key.cjs --check
   ```

5. Remove `APP_ENCRYPTION_KEY_PREVIOUS` and run `docker compose up -d app`.

From source, use `pnpm key:rotate` and `pnpm key:rotate --check`.

## Several replicas, no downtime

An instance holding only the old key cannot read what a new-key instance writes.
So add one roll before step 2: keep the old `APP_ENCRYPTION_KEY`, set
`APP_ENCRYPTION_KEY_PREVIOUS` to the **new** key, and roll every instance. Each
can now read both. Then continue from step 2.

## "unreadable" rows

They open with neither key, so they were written under some third one. They are
left as they are. Restore that key into `APP_ENCRYPTION_KEY_PREVIOUS` and run
again, or have the owner reconnect.
