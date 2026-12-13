import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetEnvCache } from '@/lib/env';
import { matchTotpStep, totp, TOTP_PERIOD_SECONDS } from '@/lib/totp';
import { rowsToCsv } from '@/lib/csv';
import { isKnownPath } from '@/server/firefly/api';
import { assertAddressAllowed, guardedLookup } from '@/server/firefly/url-guard';

// Set before the imports run: the proxy module opens its database pool on load.
vi.hoisted(() => {
  process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  process.env.AUTH_SECRET = Buffer.alloc(32, 2).toString('base64');
  process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
  process.env.FIREFLY_ALLOW_PRIVATE_NETWORKS = 'false';
});

const env = (allowPrivate: boolean) => {
  process.env.FIREFLY_ALLOW_PRIVATE_NETWORKS = String(allowPrivate);
  resetEnvCache();
};

afterEach(() => env(false));

const lookup = (host: string, all: boolean) =>
  new Promise<unknown>((resolve, reject) =>
    guardedLookup(host, { all }, (error, address) => (error ? reject(error) : resolve(address))),
  );

describe('connect-time address check', () => {
  it('refuses a name that resolves to a private address', async () => {
    await expect(lookup('localhost', false)).rejects.toMatchObject({ code: 'blocked_address' });
    await expect(lookup('localhost', true)).rejects.toMatchObject({ code: 'blocked_address' });
  });

  it('answers in the shape asked for when private networks are allowed', async () => {
    env(true);
    expect(typeof (await lookup('localhost', false))).toBe('string');
    expect(Array.isArray(await lookup('localhost', true))).toBe(true);
  });

  it.each(['fe80::1', 'fe90::1', 'febf::1'])('always refuses link-local %s', (address) => {
    env(true);
    expect(() => assertAddressAllowed(address, 6)).toThrow();
  });
});

describe('proxy path', () => {
  it.each(['..%2F..%2Fdata%2Fdestroy', '..%5Cusers', '%2e%2e%2fusers', '%E0%A4%A'])(
    'refuses %s',
    (segment) => expect(isKnownPath('DELETE', `/v1/accounts/${segment}`)).toBe(false),
  );

  it('still allows an ordinary id and a slash in a tag', () => {
    expect(isKnownPath('GET', '/v1/accounts/12')).toBe(true);
    expect(isKnownPath('GET', '/v1/tags/food%2Fdrink')).toBe(true);
  });
});

describe('TOTP step', () => {
  it('names the step a code belongs to', () => {
    // The published RFC 6238 test secret, not a credential.
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // gitleaks:allow
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 1000 / TOTP_PERIOD_SECONDS);
    expect(matchTotpStep(secret, totp(secret, now), now)).toBe(step);
    expect(matchTotpStep(secret, totp(secret, now - 30_000), now)).toBe(step - 1);
    expect(matchTotpStep(secret, 'nope', now)).toBeNull();
  });
});

describe('CSV export', () => {
  const cell = (value: string | number) => rowsToCsv([{ v: value }]).split('\r\n')[1];

  it.each(['=1+1', '@SUM(A1)', '+cmd|calc', '-2+3+cmd', '\t=1'])('neutralises %s', (value) => {
    expect(cell(value)!.replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it.each(['-42.10', '+1,234.56 EUR', '-€42.10', 'Corner Market'])('leaves %s alone', (value) => {
    expect(cell(value)!.replace(/^"|"$/g, '')).toBe(value);
  });
});
