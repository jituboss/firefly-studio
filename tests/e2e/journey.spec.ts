/**
 * E24-03 — sign-up → verify → onboard → dashboard, then the transaction and
 * budget lifecycles.
 *
 * Needs an app with MANAGED_FIREFLY_URL set and the console mail transport.
 * E2E_LOG_COMMAND prints that app's log, which is where the verification link
 * goes. Every run creates a new user and ledger, so never aim it at production.
 */
import { execSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';

const LOG_COMMAND = process.env.E2E_LOG_COMMAND ?? 'docker compose logs app --since 5m';

const run = Date.now().toString(36);
const email = `e2e+${run}@example.com`;
const password = `Correct-horse-${run}-battery!`;

const verificationLink = () => {
  const log = execSync(LOG_COMMAND, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const mail = log.slice(log.lastIndexOf(`MAIL → ${email}`));
  return log.includes(`MAIL → ${email}`)
    ? (mail.match(/\/verify-email\/confirm\?token=[^\s"]+/)?.[0] ?? null)
    : null;
};

test.describe.configure({ mode: 'serial' });

let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
});
test.afterAll(async () => {
  await page.close();
});

test('sign up, verify, onboard, land on the dashboard', async () => {
  await page.goto('/sign-up');
  await page.locator('#displayName').fill('E2E');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect.poll(verificationLink, { timeout: 30_000 }).not.toBeNull();
  await page.goto(verificationLink()!);

  await page.goto('/sign-in');
  // Verification may already have signed us in.
  if (new URL(page.url()).pathname === '/sign-in') {
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: /sign in/i }).click();
  }

  await page.waitForURL(/\/onboarding/);
  await page.getByRole('button', { name: 'Use this one' }).click();
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/onboarding'));
  await page.goto('/dashboard');
  await expect(page.locator('#main')).toBeVisible();
});

test('create, split and delete a transaction', async () => {
  await page.goto('/accounts/new');
  await page.locator('#name').fill(`Checking ${run}`);
  await page.locator('#opening_balance').fill('1000');
  await page.locator('#opening_balance_date').fill('2026-01-01');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname !== '/accounts/new');

  await page.goto('/transactions/new');
  await page.locator('#desc-0').fill(`Groceries ${run}`);
  await page.locator('#amount-0').fill('30');
  await page.locator('#source-0').fill(`Checking ${run}`);
  await page.getByRole('option', { name: new RegExp(`Checking ${run}`) }).click();
  await page.locator('#dest-0').fill('Corner Market');
  await page.locator('#dest-0').press('Tab');

  await page.getByRole('button', { name: 'Add split' }).click();
  await page.locator('#group_title').fill(`Shop ${run}`);
  await page.locator('#desc-1').fill(`Cleaning ${run}`);
  await page.locator('#amount-1').fill('12.50');
  await page.locator('#source-1').fill(`Checking ${run}`);
  await page.getByRole('option', { name: new RegExp(`Checking ${run}`) }).click();
  await page.locator('#dest-1').fill('Corner Market');
  await page.locator('#dest-1').press('Tab');
  await page.getByRole('button', { name: 'Create transaction' }).click();
  await page.waitForURL((url) => url.pathname !== '/transactions/new');

  await page.goto('/transactions');
  await page
    .getByRole('link', { name: new RegExp(`(Shop|Groceries) ${run}`) })
    .first()
    .click();
  await expect(page.getByText(`Cleaning ${run}`).first()).toBeVisible();

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete transaction' }).click();
  await page.waitForURL(/\/transactions(\?|$)/);
  await expect(page.getByText(`Shop ${run}`)).toHaveCount(0);
});

test('budget lifecycle: create, set a limit, delete', async () => {
  await page.goto('/budgets/new');
  await page.locator('#name').fill(`Food ${run}`);
  await page.getByRole('button', { name: 'Create budget' }).click();
  await page.waitForURL((url) => url.pathname !== '/budgets/new');

  await page.goto('/budgets');
  await page
    .getByRole('link', { name: new RegExp(`Food ${run}`) })
    .first()
    .click();
  await page.waitForURL(/\/budgets\/\d+/);
  await page.getByRole('link', { name: 'Limits', exact: true }).click();
  await page.getByRole('button', { name: /add a limit/i }).click();
  await page.locator('#start-new').fill('2026-01-01');
  await page.locator('#end-new').fill('2026-01-31');
  await page.locator('#amount-new').fill('400');
  await page.getByRole('button', { name: 'Add limit' }).last().click();
  await expect(page.locator('#amount-new')).toHaveCount(0);
  await expect(page.getByText(/400/).first()).toBeVisible();

  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Delete budget' }).first().click();
  await page.getByRole('button', { name: 'Delete budget' }).last().click();
  await page.waitForURL(/\/budgets(\?|$)/);
  await expect(page.getByText(`Food ${run}`)).toHaveCount(0);
});
