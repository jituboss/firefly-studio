# Testing

| Layer      | Command              | Needs                                  |
| ---------- | -------------------- | -------------------------------------- |
| Unit       | `pnpm test`          | Node 20.11 or newer (CI uses 24)       |
| Contract   | `pnpm test:contract` | A running Firefly III and a token      |
| End-to-end | `pnpm test:e2e`      | A running app with a managed Firefly   |
| Visual     | `pnpm test:visual`   | A running app; Linux, via Docker below |

## Mock Firefly III

`tests/mocks/firefly.ts` builds an [MSW](https://mswjs.io) server from
`spec/firefly-iii-v1.yaml`: every operation answers with a value matching its
schema. `tests/mocks/fixtures.ts` overrides the common reads with realistic data.

```ts
const server = createMockFirefly();
server.listen({ onUnhandledRequest: 'error' });
```

## Contract test

Checks that the live API still has the shape the vendored spec describes.

```bash
FIREFLY_CONTRACT_URL=http://127.0.0.1:8080 \
FIREFLY_CONTRACT_TOKEN=<personal access token> pnpm test:contract
```

Without both variables it is skipped.

## End-to-end

The app must have `MANAGED_FIREFLY_URL` set and use the console mail transport.
The test reads the verification link from the app's log. Each run creates a new
user and ledger and leaves them behind, so use a disposable stack.

```bash
pnpm exec playwright install chromium
pnpm test:e2e
```

`E2E_BASE_URL` defaults to `http://localhost:3000`, and `E2E_LOG_COMMAND` to
`docker compose logs app --since 5m`.

## Visual regression

Snapshots the sign-up and forgot-password pages in both themes. Fonts render
differently per operating system, so the only baselines are Linux ones:

```bash
docker run --rm --add-host=host.docker.internal:host-gateway -v "$PWD:/work" -w /work \
  -e E2E_BASE_URL=http://host.docker.internal:3000 \
  mcr.microsoft.com/playwright:v1.66.0-noble \
  node node_modules/@playwright/test/cli.js test --project=visual
```

Add `--update-snapshots` after an intended design change, and review the images.

## A disposable stack, as CI builds it

```bash
MANAGED_FIREFLY_URL=http://firefly:8080 \
  docker compose --profile app --profile firefly up -d --build --wait
./scripts/ci-firefly-setup.sh --profile app --profile firefly
```

The setup script opens registration on Firefly III. Run it only on a throwaway
instance.

## Load test

A k6 script against a ledger of about 50,000 transactions. How to run it, what
it checks and the last result are in [LOADTEST.md](LOADTEST.md).
