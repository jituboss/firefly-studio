import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The agent front door: authentication, scopes, rate limit, idempotency, pause and demo — everything
 * that must hold no matter what a tool does. Storage and the tools are replaced; the dispatcher is real.
 */

const state = vi.hoisted(() => ({
  source: null as null | Record<string, unknown>,
  owner: { timezone: 'UTC', isDemo: false },
  rate: { allowed: true, remaining: 5, retryAfterSeconds: 12 },
  calls: new Map<string, Record<string, unknown>>(),
  handlerRuns: 0,
  handlerResult: null as null | Record<string, unknown>,
  seq: 0,
}));

vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/server/audit', () => ({ recordAudit: vi.fn() }));
vi.mock('@/server/auth/rate-limit', () => ({ consumeRateLimit: async () => state.rate }));
vi.mock('@/server/firefly/client', () => ({
  FireflyRequestError: class extends Error {
    code = 'unreachable';
  },
}));
vi.mock('@/server/agent/sources', () => ({
  findAgentByToken: async (token: string) => (token === 'good' ? state.source : null),
  touchAgent: async () => {},
}));
vi.mock('@/server/agent/context', () => ({
  ownerOf: async () => state.owner,
  ConnectionGone: class extends Error {},
  buildContext: (source: { settings: Record<string, unknown>; id: string }) => ({
    settings: {
      scopes: source.settings.scopes,
      perMinute: 60,
      windowDays: 7,
      amountCeiling: null,
      plainNotes: false,
      defaultAccount: null,
      sourceTag: 'agent',
    },
  }),
}));
vi.mock('@/server/agent/calls', () => ({
  requestHash: (tool: string, input: unknown) => `${tool}:${JSON.stringify(input)}`,
  beginCall: async (i: { key: string | null; hash: string }) => {
    if (i.key && state.calls.has(i.key)) return { id: null, existing: state.calls.get(i.key) };
    const id = `call-${(state.seq += 1)}`;
    const row = { id, requestHash: i.hash, status: 'running', envelope: null, httpStatus: null };
    if (i.key) state.calls.set(i.key, row);
    return { id, existing: null };
  },
  finishCall: async (id: string, r: { envelope: unknown; httpStatus: number }) => {
    for (const row of state.calls.values()) {
      if (row.id === id)
        Object.assign(row, { status: 'done', envelope: r.envelope, httpStatus: r.httpStatus });
    }
  },
  forgetCall: async (id: string) => {
    for (const [key, row] of state.calls) if (row.id === id) state.calls.delete(key);
  },
}));
vi.mock('@/server/agent/handlers', () => ({
  handlers: new Proxy(
    {},
    {
      get: () => async () => {
        state.handlerRuns += 1;
        return { body: state.handlerResult ?? { status: 'booked', message: 'Booked.' } };
      },
    },
  ),
}));

const { dispatch } = await import('@/server/agent/dispatch');

const call = (over: Partial<Parameters<typeof dispatch>[0]> = {}) =>
  dispatch({
    authorization: 'Bearer good',
    tool: 'record',
    raw: { text: 'lunch 500' },
    idempotencyKey: null,
    origin: 'https://x.test',
    via: 'rest',
    ...over,
  });

beforeEach(() => {
  state.source = {
    id: 's1',
    userId: 'u1',
    label: 'Bot',
    status: 'active',
    settings: { scopes: ['capture'] },
  };
  state.owner = { timezone: 'UTC', isDemo: false };
  state.rate = { allowed: true, remaining: 5, retryAfterSeconds: 12 };
  state.calls.clear();
  state.handlerRuns = 0;
  state.handlerResult = null;
  state.seq = 0;
});

describe('agent dispatch', () => {
  it('refuses a missing or unknown token with 401 and runs nothing', async () => {
    expect((await call({ authorization: null })).status).toBe(401);
    expect((await call({ authorization: 'Bearer nope' })).status).toBe(401);
    expect((await call({ authorization: 'Basic abc' })).status).toBe(401);
    expect(state.handlerRuns).toBe(0);
  });

  it('refuses a tool the token has no scope for', async () => {
    const r = await call({ tool: 'report', raw: { report: 'spending' } });
    expect(r.status).toBe(403);
    expect(r.envelope.error?.code).toBe('forbidden_scope');
    expect(state.handlerRuns).toBe(0);
  });

  it('every read tool needs `read`: subscriptions, alerts, list and the new reports', async () => {
    for (const [tool, raw] of [
      ['subscriptions', {}],
      ['alerts', {}],
      ['list', {}],
      ['report', { report: 'networth' }],
      ['report', { report: 'compare', range: 'month:2026-03' }],
    ] as const) {
      const denied = await call({ tool, raw });
      expect(denied.envelope.error?.code).toBe('forbidden_scope');
    }
    expect(state.handlerRuns).toBe(0);
    state.source!.settings = { scopes: ['read'] };
    for (const [tool, raw] of [
      ['subscriptions', { what: 'changes' }],
      ['alerts', { big_amount: '500' }],
    ] as const) {
      expect((await call({ tool, raw })).status).toBe(200);
    }
  });

  it('lets a token with no scopes at all call `me`', async () => {
    state.source!.settings = { scopes: [] };
    const r = await call({ tool: 'me', raw: {} });
    expect(r.status).toBe(200);
    expect(state.handlerRuns).toBe(1);
  });

  it('a paused agent is refused before anything else', async () => {
    state.source!.status = 'paused';
    const r = await call();
    expect(r.status).toBe(403);
    expect(r.envelope.error?.code).toBe('source_paused');
  });

  it('the demo account cannot use agents even with a valid token', async () => {
    state.owner = { timezone: 'UTC', isDemo: true };
    const r = await call();
    expect(r.envelope.error?.code).toBe('demo_account');
  });

  it('rate limits per token, and says when to come back', async () => {
    state.rate = { allowed: false, remaining: 0, retryAfterSeconds: 12 };
    const r = await call();
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBe('12');
    expect(state.handlerRuns).toBe(0);
  });

  it('an unknown tool is a 404, after authentication', async () => {
    expect((await call({ tool: 'drop_tables' })).status).toBe(404);
    expect((await call({ tool: 'drop_tables', authorization: null })).status).toBe(401);
  });

  it('invalid input is a 422 that says which field', async () => {
    const r = await call({ raw: { entry: { amount: 'abc' } } });
    expect(r.status).toBe(422);
    expect(r.envelope.error?.code).toBe('invalid_input');
    expect(r.envelope.reasons?.join(' ')).toContain('amount');
  });

  it('every answer carries a trace id', async () => {
    const r = await call();
    expect(r.envelope.trace_id).toBe('call-1');
    expect(r.envelope.status).toBe('booked');
  });

  it('the same Idempotency-Key and body replays the first answer without running again', async () => {
    const first = await call({ idempotencyKey: 'k1' });
    const second = await call({ idempotencyKey: 'k1' });
    expect(state.handlerRuns).toBe(1);
    expect(second.envelope.replayed).toBe(true);
    expect(second.envelope.message).toBe(first.envelope.message);
  });

  it('the same key with a different body is a conflict', async () => {
    await call({ idempotencyKey: 'k2' });
    const r = await call({ idempotencyKey: 'k2', raw: { text: 'something else' } });
    expect(r.status).toBe(409);
    expect(r.envelope.error?.code).toBe('idempotency_conflict');
    expect(state.handlerRuns).toBe(1);
  });

  it('a transient failure does not poison the key', async () => {
    state.handlerResult = {
      status: 'refused',
      message: 'Firefly did not answer.',
      error: { code: 'firefly_unreachable' },
    };
    await call({ idempotencyKey: 'k3' });
    state.handlerResult = null;
    const retry = await call({ idempotencyKey: 'k3' });
    expect(retry.envelope.status).toBe('booked');
    expect(state.handlerRuns).toBe(2);
  });

  it('a key on a read tool is ignored: reads are never replayed', async () => {
    state.source!.settings = { scopes: ['read'] };
    await call({ tool: 'report', raw: { report: 'spending' }, idempotencyKey: 'k4' });
    await call({ tool: 'report', raw: { report: 'spending' }, idempotencyKey: 'k4' });
    expect(state.handlerRuns).toBe(2);
  });

  it('rejects a malformed Idempotency-Key', async () => {
    const r = await call({ idempotencyKey: 'bad key with spaces' });
    expect(r.status).toBe(422);
  });

  it('queued is HTTP 202', async () => {
    state.handlerResult = { status: 'queued', message: 'Waiting for the other half.' };
    expect((await call()).status).toBe(202);
  });
});
