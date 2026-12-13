/**
 * E24-04 — replay the vendored spec against a real Firefly III.
 *
 * Every parameterless GET the app can rely on is called, and the reply is
 * checked for the shape the spec promises: the status is a success, and each
 * documented top-level field that is present has the documented JSON type.
 * Deeper fields are deliberately not asserted; the spec is loose about them.
 *
 * Skipped unless FIREFLY_CONTRACT_URL and FIREFLY_CONTRACT_TOKEN are set.
 */
import { describe, expect, it } from 'vitest';
import { resolve, spec } from '../mocks/firefly';

const URL_ = process.env.FIREFLY_CONTRACT_URL;
const TOKEN = process.env.FIREFLY_CONTRACT_TOKEN;

const READS = [
  '/v1/about',
  '/v1/about/user',
  '/v1/accounts',
  '/v1/attachments',
  '/v1/available-budgets',
  '/v1/bills',
  '/v1/budgets',
  '/v1/categories',
  '/v1/currencies',
  '/v1/currencies/primary',
  '/v1/link-types',
  '/v1/object-groups',
  '/v1/piggy-banks',
  '/v1/preferences',
  '/v1/recurrences',
  '/v1/rule-groups',
  '/v1/rules',
  '/v1/tags',
  '/v1/transactions',
];

const jsonType = (value: unknown) => (Array.isArray(value) ? 'array' : typeof value);

describe.skipIf(!URL_ || !TOKEN)('Firefly III contract', () => {
  it.each(READS)('GET %s matches the spec', async (path) => {
    const operation = spec.paths[path]?.get;
    expect(operation, 'path is in the vendored spec').toBeDefined();

    const response = await fetch(`${URL_}/api${path}`, {
      headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.api+json' },
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as Record<string, unknown>;
    const declared = Object.values(operation!.responses?.['200']?.content ?? {})[0]?.schema;
    expect(declared, 'spec declares a 200 body').toBeDefined();

    const properties = resolve(declared!).properties ?? {};
    expect(Object.keys(properties).length).toBeGreaterThan(0);
    expect(body).toHaveProperty('data');

    for (const [key, schema] of Object.entries(properties)) {
      const value = body[key];
      if (value === undefined || value === null) continue;
      const type = resolve(schema).type;
      if (type) expect(jsonType(value), `${path} → ${key}`).toBe(type);
    }
  });
});
