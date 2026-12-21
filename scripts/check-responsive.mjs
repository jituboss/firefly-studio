/**
 * Responsive regression check.
 *
 * Asserts that no page scrolls horizontally at phone widths, which is the
 * failure mode that clipped the dashboard off the left edge. Grid and flex
 * items default to min-width:auto, so a chart or a long currency-prefixed
 * amount can widen its track and push the whole page sideways — and it is
 * invisible until someone opens the app on a phone.
 *
 * Needs the app running and a valid session cookie:
 *   FS_SESSION=<cookie> pnpm check:responsive
 *   FS_SESSION=<cookie> PORT=3001 pnpm check:responsive   # against a branch build
 */
import { chromium } from 'playwright';

const COOKIE = process.env.FS_SESSION ?? '';
const PORT = process.env.PORT ?? '3000';
const BASE = `http://127.0.0.1:${PORT}`;
const PAGES = [
  '/dashboard',
  '/accounts',
  '/transactions',
  '/accounts/1',
  // E4-06. The reconcile list is a row of flex children with an amount at the
  // far right and a sticky bar under it, which is the shape that pushed pages
  // sideways before.
  '/accounts/1/reconcile',
  '/transactions/new',
  '/budgets',
  '/budgets/new',
  '/categories',
  '/bills',
  '/piggy-banks',
  '/piggy-banks/new',
  // M5 reports. The month grids and the Sankey are the widest things in the
  // app, so they are exactly what this check exists for.
  '/reports',
  '/reports/net-worth',
  '/reports/income-expense',
  '/reports/categories',
  '/reports/budgets',
  '/reports/accounts',
  '/reports/tags',
  '/reports/bills',
  '/reports/cash-flow',
  '/reports/custom',
  '/settings/security',
  '/settings/notifications',
  '/notifications',
  '/transactions/rapid',
  '/year-in-review',
  '/tags/map',
  '/attachments',
];
const WIDTHS = [360, 390, 768, 1440];

/*
 * The iPhone Duo, installed to the Home Screen: folded and unfolded, each way
 * up. Folded, a system strip covers 84 points of one side (lib/screen.ts), so
 * these also assert that nothing but the bar is drawn under it.
 */
const DUO = [
  { name: 'duo-folded', width: 466, height: 678, insets: { right: 84, bottom: 34 } },
  { name: 'duo-folded-l', width: 678, height: 466, insets: { right: 84, bottom: 21 } },
  { name: 'duo-open', width: 669, height: 951, insets: { bottom: 21 } },
  { name: 'duo-open-l', width: 951, height: 669, insets: { bottom: 21 } },
];
const SCREENS = [...WIDTHS.map((width) => ({ name: `${width}px`, width, height: 800 })), ...DUO];

if (!COOKIE) {
  console.error('Set FS_SESSION to a valid session cookie value.');
  process.exit(1);
}

const browser = await chromium.launch();

let failures = 0;

async function measure(page, strip = 0) {
  return page.evaluate((strip) => {
    const doc = document.documentElement;
    const overflow = [];
    let hidden = 0;
    // Anything sticking out past the viewport is what creates sideways scroll.
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      const covered =
        strip > 0 &&
        r.right > window.innerWidth - strip + 1 &&
        !el.closest('nav[aria-label="Primary"]') &&
        el.matches('a, button, input, select, textarea, [data-slot="amount"]') &&
        // A row that scrolls sideways clips what is past its edge.
        !el.closest('.overflow-x-auto');
      if (covered) hidden++;
      if (r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1 || covered)) {
        overflow.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.className?.toString?.() ?? '').slice(0, 60),
          right: Math.round(r.right),
          left: Math.round(r.left),
        });
      }
    }
    return {
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      scrolls: doc.scrollWidth > window.innerWidth + 1 || hidden > 0,
      offenders: overflow.slice(0, 4),
    };
  }, strip);
}

async function checkScreen({ name, width, height, insets }) {
  const context = await browser.newContext({
    viewport: { width, height },
    ...(insets ? { hasTouch: true, isMobile: true } : {}),
  });
  await context.addCookies([{ name: 'fs_session', value: COOKIE, domain: '127.0.0.1', path: '/' }]);
  const page = await context.newPage();
  if (insets) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { top: 0, left: 0, right: 0, bottom: 0, ...insets },
    });
  }

  for (const path of PAGES) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    const r = await measure(page, insets?.right);
    const status = r.scrolls ? 'OVERFLOW' : 'ok';
    if (r.scrolls) failures++;
    console.log(
      `${name.padEnd(12)} ${path.padEnd(20)} scrollW=${String(r.scrollWidth).padStart(5)} vw=${r.innerWidth}  ${status}`,
    );
    for (const o of r.offenders) {
      console.log(`            └─ <${o.tag} class="${o.cls}"> left=${o.left} right=${o.right}`);
    }
  }

  // The reported bug: content clipped once the mobile drawer opens.
  if (width < 1024) {
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' });
  }
  // Phones have the bottom bar instead; the drawer button only shows above that.
  if (width < 1024 && (await page.getByLabel('Open navigation').isVisible())) {
    await page.getByLabel('Open navigation').click();
    await page.waitForTimeout(250);
    const r = await measure(page);
    const aside = page.locator('aside[aria-label="Main navigation"]');
    const drawer = (await aside.count()) ? await aside.boundingBox() : null;
    const bodyLocked = await page.evaluate(() => getComputedStyle(document.body).overflow);
    if (r.scrolls) failures++;
    console.log(
      `${name.padEnd(12)} /dashboard [DRAWER OPEN] scrollW=${r.scrollWidth} vw=${r.innerWidth}  ${r.scrolls ? 'OVERFLOW' : 'ok'}  drawer=${Math.round(drawer?.width ?? 0)}px@x${Math.round(drawer?.x ?? 0)}  body.overflow=${bodyLocked}`,
    );
  }

  await context.close();
}

// A few at a time: every page is rendered by the server under test.
const queue = [...SCREENS];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length > 0) await checkScreen(queue.shift());
  }),
);

await browser.close();
console.log(
  failures === 0
    ? '\nRESULT: no horizontal overflow at any tested width'
    : `\nRESULT: ${failures} overflow(s)`,
);
process.exit(failures === 0 ? 0 : 1);
