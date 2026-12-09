import { describe, expect, it } from 'vitest';
import { AGENT_DEFAULTS, agentSettingsOf, hasScope, withinWindow } from '@/lib/agent/scopes';
import { ERROR_CODES, httpStatusFor, refused } from '@/lib/agent/envelope';
import { entrySchema, toRead } from '@/lib/agent/structured';
import { parseNote } from '@/lib/agent/notes';
import { TOOLS, TOOL_NAMES, schemas } from '@/lib/agent/tools';
import { manifest, openApi } from '@/lib/agent/openapi';
import { mcpTools, toToolResult } from '@/lib/agent/mcp';
import { compileMappings } from '@/lib/ingest/mappings';
import { runPipeline } from '@/lib/ingest/pipeline';
import { DEFAULT_POLICY, type Directory, type Mapping } from '@/lib/ingest/types';
import { PACKS } from '@/lib/ingest/packs';

const today = { y: 2026, m: 12, d: 9 };

describe('agent settings', () => {
  it('fills defaults and clamps what is out of range', () => {
    expect(agentSettingsOf(null)).toEqual(AGENT_DEFAULTS);
    const s = agentSettingsOf({
      scopes: ['read', 'nonsense', 'capture'],
      windowDays: 9999,
      perMinute: 0,
      amountCeiling: ' 5000 ',
      plainNotes: 'yes',
    });
    expect(s.scopes).toEqual(['capture', 'read']);
    expect(s.windowDays).toBe(90);
    expect(s.perMinute).toBe(1);
    expect(s.amountCeiling).toBe('5000');
    expect(s.plainNotes).toBe(false);
  });

  it('rejects a ceiling that is not a plain number', () => {
    expect(agentSettingsOf({ amountCeiling: '5k' }).amountCeiling).toBeNull();
    expect(agentSettingsOf({ amountCeiling: '-5' }).amountCeiling).toBeNull();
  });

  it('scopes: a tool with no scope is open to any token', () => {
    const s = { scopes: ['capture' as const] };
    expect(hasScope(s, null)).toBe(true);
    expect(hasScope(s, 'capture')).toBe(true);
    expect(hasScope(s, 'read')).toBe(false);
    expect(hasScope({ scopes: [] }, 'adjust')).toBe(false);
  });

  it('the change window is measured in elapsed time', () => {
    const since = new Date('2026-12-01T00:00:00Z');
    expect(withinWindow(since, 7, new Date('2026-12-08T00:00:00Z'))).toBe(true);
    expect(withinWindow(since, 7, new Date('2026-12-08T00:00:01Z'))).toBe(false);
    expect(withinWindow(since, 0, since)).toBe(true);
  });
});

describe('envelope', () => {
  it('maps errors to their HTTP status and queued to 202', () => {
    expect(httpStatusFor(refused('forbidden_scope', 'x'))).toBe(403);
    expect(httpStatusFor(refused('rate_limited', 'x'))).toBe(429);
    expect(httpStatusFor({ status: 'queued' })).toBe(202);
    expect(httpStatusFor({ status: 'booked' })).toBe(200);
    expect(httpStatusFor({ status: 'needs_review' })).toBe(200);
  });

  it('every error code has a 4xx/5xx status', () => {
    for (const status of Object.values(ERROR_CODES)) expect(status).toBeGreaterThanOrEqual(400);
  });
});

describe('structured entries', () => {
  it('accepts numbers and strings for the amount, rejects nonsense', () => {
    expect(entrySchema.parse({ amount: 500 }).amount).toBe('500');
    expect(entrySchema.parse({ amount: '12.50' }).amount).toBe('12.50');
    expect(entrySchema.safeParse({ amount: '0' }).success).toBe(false);
    expect(entrySchema.safeParse({ amount: '-5' }).success).toBe(false);
    expect(entrySchema.safeParse({ amount: 'abc' }).success).toBe(false);
    expect(entrySchema.safeParse({ amount: 5, currency: 'US' }).success).toBe(false);
    expect(entrySchema.safeParse({ amount: 5, date: '9/12/2026' }).success).toBe(false);
  });

  it('turns an entry into what the pipeline reads', () => {
    const { read, body, budget } = toRead(
      entrySchema.parse({ amount: 500, currency: 'bdt', payee: 'Kimbap', budget: 'Food' }),
    );
    expect(read).toMatchObject({
      type: 'withdrawal',
      amount: '500',
      currency: 'BDT',
      counterparty: 'Kimbap',
    });
    expect(body).toContain('Kimbap');
    expect(budget).toBe('Food');
    expect(toRead(entrySchema.parse({ amount: 5, type: 'deposit' })).read.type).toBe('deposit');
  });
});

describe('plain notes', () => {
  it('reads a casual spend', () => {
    const note = parseNote('lunch 500 at Kimbap', today)!;
    expect(note.read).toMatchObject({
      type: 'withdrawal',
      amount: '500',
      description: 'lunch',
      counterparty: 'Kimbap',
    });
  });

  it('reads a deposit with a currency and a day', () => {
    const note = parseNote('salary 5,000.50 USD from Acme yesterday', today)!;
    expect(note.read).toMatchObject({
      type: 'deposit',
      amount: '5000.50',
      currency: 'USD',
      counterparty: 'Acme',
      date: '2026-12-08',
    });
  });

  it('does not take an ISO date for an amount, and ignores text with no amount', () => {
    expect(parseNote('coffee 4.50 on 2026-12-01', today)!.read).toMatchObject({
      amount: '4.50',
      date: '2026-12-01',
    });
    expect(parseNote('remind me to pay rent', today)).toBeNull();
    expect(parseNote('', today)).toBeNull();
  });

  it('reads a currency symbol', () => {
    expect(parseNote('€12 bakery', today)!.read).toMatchObject({ amount: '12', currency: 'EUR' });
  });
});

describe('structured entries still meet the gates', () => {
  const row = (kind: Mapping['kind'], pattern: string, value: Record<string, unknown> = {}) =>
    ({ id: `${kind}-${pattern}`, kind, pattern, value, enabled: true }) as Mapping;
  const directory: Directory = {
    asset: new Set(['Main Account']),
    liability: new Set(),
    expense: new Set(['Fallback', 'Kimbap', 'Groceries Co']),
    revenue: new Set(['Black Hole']),
    budget: new Set(['Food']),
    category: new Set(['Dining', 'Groceries']),
    card: new Set(),
  };
  const run = (entry: object, mappings: Mapping[] = []) =>
    runPipeline('ignored', {
      mappings: compileMappings(mappings),
      packs: PACKS,
      policy: { ...DEFAULT_POLICY, defaultAccount: 'Main Account', sourceTag: 'agent' },
      directory,
      today,
      primaryCurrency: 'BDT',
      preRead: { ...toRead(entrySchema.parse(entry)), parser: 'agent:entry' },
    });

  it('books a known payee to the default account, tagged with the agent', async () => {
    const out = await run({ amount: 500, payee: 'Kimbap' });
    expect(out.kind).toBe('candidate');
    if (out.kind !== 'candidate') return;
    expect(out.candidate).toMatchObject({
      type: 'withdrawal',
      amount: '500.00',
      source: 'Main Account',
      destination: 'Kimbap',
    });
    expect(out.candidate.tags).toEqual(['agent']);
    expect(out.parser).toBe('agent:entry');
  });

  it('never invents a payee: an unknown one goes to the fallback, flagged', async () => {
    const out = await run({ amount: 80, payee: 'Totally New Shop' });
    if (out.kind !== 'candidate') throw new Error('expected a candidate');
    expect(out.candidate.destination).toBe('Fallback');
    expect(out.candidate.tags).toContain('needs-review');
  });

  it('applies the owner’s own Capture rules and payee aliases', async () => {
    const out = await run({ amount: 200, payee: 'kimbap dhaka' }, [
      row('payee_alias', 'kimbap', { name: 'Kimbap', category: 'Dining' }),
      row('rule', 'kimbap', { set: { description: 'Team lunch' } }),
    ]);
    if (out.kind !== 'candidate') throw new Error('expected a candidate');
    expect(out.candidate.destination).toBe('Kimbap');
    expect(out.candidate.description).toBe('Team lunch');
  });

  it('honours a stated date as given, even long ago, where a guessed one is not trusted', async () => {
    const out = await run({ amount: 10, payee: 'Kimbap', date: '2026-10-01' });
    if (out.kind !== 'candidate') throw new Error('expected a candidate');
    expect(out.candidate.date).toBe('2026-10-01');
  });

  it('uses a named budget only when it exists', async () => {
    const good = await run({ amount: 10, payee: 'Kimbap', budget: 'food' });
    const bad = await run({ amount: 10, payee: 'Kimbap', budget: 'Nope' });
    if (good.kind !== 'candidate' || bad.kind !== 'candidate')
      throw new Error('expected candidates');
    expect(good.candidate.budget).toBe('Food');
    expect(bad.candidate.budget).toBeNull();
  });

  it('with no account and no default, it is not guessed', async () => {
    const out = await runPipeline('x', {
      mappings: compileMappings([]),
      packs: PACKS,
      policy: { ...DEFAULT_POLICY, defaultAccount: null },
      directory,
      today,
      primaryCurrency: 'BDT',
      preRead: {
        ...toRead(entrySchema.parse({ amount: 5, payee: 'Kimbap' })),
        parser: 'agent:entry',
      },
    });
    expect(out.kind).toBe('needs_input');
  });
});

describe('one registry, three surfaces', () => {
  it('REST manifest, OpenAPI and MCP list exactly the same tools', () => {
    const names = TOOLS.map((t) => t.name).sort();
    expect(names).toEqual([...TOOL_NAMES].sort());
    expect(
      manifest('https://x.test', '1')
        .tools.map((t) => t.name)
        .sort(),
    ).toEqual(names);
    expect(
      mcpTools()
        .map((t) => t.name)
        .sort(),
    ).toEqual(names);
    const doc = openApi('https://x.test', '1') as { paths: Record<string, unknown> };
    expect(Object.keys(doc.paths).sort()).toEqual(names.map((n) => `/${n}`).sort());
  });

  it('every input schema renders as JSON Schema', () => {
    for (const tool of TOOLS) {
      const schema = mcpTools().find((t) => t.name === tool.name)!.inputSchema as { type: string };
      expect(schema.type).toBe('object');
      expect(schemas[tool.name]).toBeDefined();
    }
  });

  it('an MCP result carries the same envelope REST would send', () => {
    const envelope = { status: 'booked' as const, message: 'Booked it.', trace_id: 't1' };
    const result = toToolResult(envelope);
    expect(result.structuredContent).toEqual(envelope);
    expect(result.content[0]!.text.startsWith('Booked it.')).toBe(true);
    expect(result.isError).toBe(false);
    expect(toToolResult({ ...refused('forbidden_scope', 'no'), trace_id: 't' }).isError).toBe(true);
  });

  it('the manifest names the scope each tool needs, and me needs none', () => {
    const tools = manifest('https://x.test', '1').tools;
    expect(tools.find((t) => t.name === 'me')!.scope).toBeNull();
    expect(tools.find((t) => t.name === 'adjust')!.scope).toBe('adjust');
    expect(tools.find((t) => t.name === 'record')!.mutates).toBe(true);
  });

  it('query-string flags parse the way people write them', () => {
    expect(schemas.record.parse({ text: 'x', dry_run: 'true' }).dry_run).toBe(true);
    expect(schemas.record.parse({ text: 'x', dry_run: 'false' }).dry_run).toBe(false);
    expect(schemas.list.parse({ limit: '10' }).limit).toBe(10);
    expect(schemas.list.safeParse({ limit: '500' }).success).toBe(false);
  });
});

describe('agents use the owner’s Capture mappings', () => {
  const row = (kind: Mapping['kind'], pattern: string, value: Record<string, unknown> = {}) =>
    ({ id: `${kind}-${pattern}`, kind, pattern, value, enabled: true }) as Mapping;
  const directory: Directory = {
    asset: new Set(['Main Account', 'Wallet']),
    liability: new Set(),
    expense: new Set(['Fallback', 'Kimbap']),
    revenue: new Set(['Black Hole']),
    budget: new Set(['Food']),
    category: new Set(['Dining']),
    card: new Set(),
  };
  const run = (entry: object, mappings: Mapping[]) =>
    runPipeline('x', {
      mappings: compileMappings(mappings),
      packs: PACKS,
      policy: { ...DEFAULT_POLICY, defaultAccount: 'Main Account' },
      directory,
      today,
      primaryCurrency: 'BDT',
      preRead: { ...toRead(entrySchema.parse(entry)), parser: 'agent:entry' },
    });

  it('an account mapping resolves the name an agent uses', async () => {
    const out = await run({ amount: 50, payee: 'Kimbap', account: 'bkash' }, [
      row('account_ref', 'bkash', { account: 'Wallet' }),
    ]);
    if (out.kind !== 'candidate') throw new Error('expected a candidate');
    expect(out.candidate.source).toBe('Wallet');
  });

  it('a payee alias, its category and the category’s budget all apply', async () => {
    const out = await run({ amount: 50, payee: 'KIMBAP DHAKA' }, [
      row('payee_alias', 'kimbap', { name: 'Kimbap', category: 'Dining' }),
      row('category_budget', 'Dining', { budget: 'Food' }),
    ]);
    if (out.kind !== 'candidate') throw new Error('expected a candidate');
    expect(out.candidate).toMatchObject({
      destination: 'Kimbap',
      category: 'Dining',
      budget: 'Food',
    });
  });

  it('the owner’s rules decide over what the agent asked for', async () => {
    const out = await run({ amount: 50, payee: 'Kimbap', category: 'Dining' }, [
      row('rule', 'kimbap', { set: { category: 'Dining', description: 'Team lunch' } }),
    ]);
    if (out.kind !== 'candidate') throw new Error('expected a candidate');
    expect(out.candidate.description).toBe('Team lunch');
  });
});
