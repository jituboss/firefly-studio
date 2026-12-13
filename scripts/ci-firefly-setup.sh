#!/bin/sh
# CI only: prepare a brand-new Firefly III so the app can provision accounts on
# it. Opens registration and creates Passport's personal access client.
# Pass the same -p / -f flags you gave `docker compose up`.
set -eu
docker compose "$@" exec -T postgres psql -U firefly_studio -d firefly -v ON_ERROR_STOP=1 -c \
  "delete from configuration where name = 'single_user_mode';
   insert into configuration (name, data, created_at, updated_at)
   values ('single_user_mode', 'false', now(), now());"
docker compose "$@" exec -T firefly php artisan passport:client --personal --provider=users --name=ci --no-interaction
docker compose "$@" exec -T firefly php artisan cache:clear
