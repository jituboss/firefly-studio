#!/usr/bin/env node
/**
 * Fill a THROWAWAY Firefly III with transactions, for the load test.
 *
 *   FIREFLY_URL=http://127.0.0.1:8180 FIREFLY_TOKEN=... COUNT=50000 \
 *     node scripts/loadtest/seed-transactions.mjs
 *
 * Never point this at a ledger you care about: it writes COUNT withdrawals and
 * deposits across a few accounts and categories, and does not clean up.
 */
const base = process.env.FIREFLY_URL;
const token = process.env.FIREFLY_TOKEN;
const count = Number.parseInt(process.env.COUNT ?? '50000', 10);
const workers = Number.parseInt(process.env.CONCURRENCY ?? '8', 10);
if (!base || !token) {
  console.error('Set FIREFLY_URL and FIREFLY_TOKEN.');
  process.exit(1);
}

const call = async (path, init = {}) => {
  const response = await fetch(`${base}/api/v1${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json',
      'content-type': 'application/json',
    },
  });
  if (!response.ok)
    throw new Error(`${path} ${response.status} ${(await response.text()).slice(0, 200)}`);
  return response.json();
};

const ensureAsset = async (name) => {
  const found = await call(
    `/search/accounts?query=${encodeURIComponent(name)}&type=asset&field=name`,
  );
  const hit = found.data.find((entry) => entry.attributes.name === name);
  if (hit) return hit.id;
  const made = await call('/accounts', {
    method: 'POST',
    body: JSON.stringify({
      name,
      type: 'asset',
      account_role: 'defaultAsset',
      opening_balance: '100000',
      opening_balance_date: '2020-01-01',
    }),
  });
  return made.data.id;
};

const accounts = [await ensureAsset('Load test: current'), await ensureAsset('Load test: savings')];
const categories = ['Food', 'Transport', 'Home', 'Health', 'Fun', 'Bills', 'Travel', 'Gifts'];
const payees = Array.from({ length: 60 }, (_, index) => `Shop ${index + 1}`);

let next = 0;
let done = 0;
const started = Date.now();

const worker = async () => {
  for (;;) {
    const index = next++;
    if (index >= count) return;
    const day = new Date(Date.UTC(2023, 0, 1) + (index % 1400) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const deposit = index % 9 === 0;
    const split = deposit
      ? {
          type: 'deposit',
          date: day,
          amount: String(2000 + (index % 50) * 10),
          description: `Income ${index}`,
          source_name: `Employer ${index % 4}`,
          destination_id: accounts[0],
        }
      : {
          type: 'withdrawal',
          date: day,
          amount: String(5 + ((index * 37) % 900)),
          description: `Purchase ${index} at ${payees[index % payees.length]}`,
          source_id: accounts[index % 2],
          destination_name: payees[index % payees.length],
          category_name: categories[index % categories.length],
        };
    try {
      await call('/transactions', {
        method: 'POST',
        body: JSON.stringify({ apply_rules: false, fire_webhooks: false, transactions: [split] }),
      });
    } catch (error) {
      console.error(String(error).slice(0, 160));
    }
    done += 1;
    if (done % 1000 === 0) {
      const rate = Math.round(done / ((Date.now() - started) / 1000));
      console.log(`${done}/${count} (${rate}/s)`);
    }
  }
};

await Promise.all(Array.from({ length: workers }, worker));
console.log(`Seeded ${done} transactions in ${Math.round((Date.now() - started) / 1000)}s.`);
