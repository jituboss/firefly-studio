/**
 * E24-05 — visual regression on the design-system primitives (card, input,
 * label, button), through the public pages that need no account or data.
 *
 * Only Linux baselines are committed. Refresh them in the Playwright image;
 * the command is in docs/TESTING.md.
 */
import { expect, test } from '@playwright/test';

for (const theme of ['light', 'dark'] as const) {
  for (const path of ['sign-up', 'forgot-password']) {
    test(`${path} (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(`/${path}`);
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`${path}-${theme}.png`, {
        fullPage: true,
        animations: 'disabled',
      });
    });
  }
}
