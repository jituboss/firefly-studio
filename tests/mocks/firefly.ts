/**
 * E24-01 — a mock Firefly III built from the vendored OpenAPI spec.
 *
 * Every operation in the spec gets a handler. The reply is a minimal value
 * synthesised from that operation's success schema, unless `fixtures` holds a
 * realistic one for the path. A request the spec does not describe is an error.
 */
import { readFileSync } from 'node:fs';
import { http, HttpResponse, type HttpHandler } from 'msw';
import { setupServer } from 'msw/node';
import { parse } from 'yaml';
import { fixtures } from './fixtures';

export const MOCK_BASE_URL = 'http://firefly.test';

type Schema = {
  $ref?: string;
  type?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  allOf?: Schema[];
  enum?: unknown[];
  example?: unknown;
  format?: string;
};

interface Operation {
  responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>;
}

export interface Spec {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
}

export const spec = parse(readFileSync('spec/firefly-iii-v1.yaml', 'utf8'), {
  maxAliasCount: -1,
}) as Spec;

export const resolve = (schema: Schema): Schema =>
  schema.$ref ? resolve(spec.components.schemas[schema.$ref.split('/').pop()!]!) : schema;

function sample(input: Schema, depth = 0): unknown {
  const schema = resolve(input);
  if (schema.allOf) {
    return Object.assign({}, ...schema.allOf.map((part) => sample(part, depth) as object));
  }
  if (schema.example !== undefined) return schema.example;
  if (schema.enum) return schema.enum[0];
  if (schema.type === 'array') return depth > 4 ? [] : [sample(schema.items ?? {}, depth + 1)];
  if (schema.properties) {
    return Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [
        key,
        depth > 6 ? null : sample(value, depth + 1),
      ]),
    );
  }
  if (schema.type === 'integer' || schema.type === 'number') return 1;
  if (schema.type === 'boolean') return true;
  if (schema.format === 'date-time') return '2026-01-15T00:00:00+00:00';
  return 'string';
}

const METHODS = ['get', 'post', 'put', 'delete'] as const;

export const handlers: HttpHandler[] = Object.entries(spec.paths)
  // Literal paths first, so `/x/search` is not swallowed by `/x/{id}`.
  .sort(([a], [b]) => a.split('{').length - b.split('{').length)
  .flatMap(([path, operations]) =>
    METHODS.filter((method) => operations[method]).map((method) => {
      const url = `${MOCK_BASE_URL}/api${path.replace(/\{(\w+)\}/g, ':$1')}`;
      return http[method](url, ({ request }) => {
        if (!request.headers.get('authorization')) {
          return HttpResponse.json({ message: 'Unauthenticated.' }, { status: 401 });
        }
        const fixture = method === 'get' ? fixtures[path] : undefined;
        if (fixture) return HttpResponse.json(fixture as object);

        const responses = operations[method]!.responses ?? {};
        const status = Object.keys(responses).find((code) => code.startsWith('2')) ?? '200';
        const schema = Object.values(responses[status]?.content ?? {})[0]?.schema;
        if (status === '204' || !schema) return new HttpResponse(null, { status: 204 });
        return HttpResponse.json(sample(schema) as object, { status: Number(status) });
      });
    }),
  );

export const createMockFirefly = () => setupServer(...handlers);
