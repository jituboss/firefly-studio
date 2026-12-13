import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { resetEnvCache } from '@/lib/env';
import { callFirefly, FireflyRequestError } from '@/server/firefly/client';
import { createMockFirefly, MOCK_BASE_URL, spec } from '../mocks/firefly';

// DNS and SSRF rules have their own tests in url-guard.test.ts.
vi.mock('@/server/firefly/url-guard', () => ({
  resolveAndCheck: vi.fn(),
  guardedLookup: vi.fn(),
  UrlGuardError: class extends Error {},
}));

const server = createMockFirefly();

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  process.env.AUTH_SECRET = Buffer.alloc(32, 2).toString('base64');
  process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
  resetEnvCache();
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const call = <T>(path: string, extra: object = {}) =>
  callFirefly<T>({ baseUrl: MOCK_BASE_URL, token: 't', path, ...extra });

const reply = (response: () => Response) =>
  server.use(http.get(`${MOCK_BASE_URL}/api/v1/about`, response));

const failure = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(FireflyRequestError);
  return error as FireflyRequestError;
};

describe('callFirefly', () => {
  it('returns parsed fixtures and keeps pagination', async () => {
    const body = await call<{ data: unknown[]; meta: { pagination: { total_pages: number } } }>(
      '/v1/accounts',
    );
    expect(body.data).toHaveLength(2);
    expect(body.meta.pagination.total_pages).toBe(1);
  });

  it('answers every parameterless GET in the spec', async () => {
    const paths = Object.keys(spec.paths).filter((p) => spec.paths[p]!.get && !p.includes('{'));
    expect(paths.length).toBeGreaterThan(20);
    for (const path of paths) await expect(call(path), path).resolves.not.toBe(null);
  });

  it('returns undefined for 204', async () => {
    await expect(call('/v1/budgets/1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it.each([
    [401, 'unauthorised'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [500, 'server_error'],
    [302, 'unreachable'],
  ])('maps HTTP %i to %s', async (status, code) => {
    reply(() => new HttpResponse(null, { status }));
    expect((await failure(call('/v1/about'))).code).toBe(code);
  });

  it('surfaces the field messages of a 422', async () => {
    reply(() =>
      HttpResponse.json(
        { message: 'invalid', errors: { name: ['Name taken.'], x: ['Name taken.'] } },
        { status: 422 },
      ),
    );
    const error = await failure(call('/v1/about'));
    expect(error.code).toBe('validation');
    expect(error.message).toBe('Name taken.');
  });

  it('recognises a web page where the API should be', async () => {
    reply(() => new HttpResponse('<html>login</html>'));
    expect((await failure(call('/v1/about'))).code).toBe('not_firefly');
  });

  it('reports a dropped connection as unreachable', async () => {
    reply(() => HttpResponse.error());
    expect((await failure(call('/v1/about'))).code).toBe('unreachable');
  });
});
