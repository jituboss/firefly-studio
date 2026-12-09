import { z } from 'zod';
import { ERROR_CODES, STATUSES } from './envelope';
import { SCOPE_INFO } from './scopes';
import { TOOLS, schemas, type ToolDef } from './tools';

/** The manifest and OpenAPI document, generated from the registry. Pure: the route supplies the version and origin. */

export const API_PREFIX = '/api/agent/v1';

type JsonSchema = Record<string, unknown>;

const inputSchema = (tool: ToolDef): JsonSchema => {
  const out = z.toJSONSchema(schemas[tool.name], {
    io: 'input',
    unrepresentable: 'any',
  }) as JsonSchema;
  delete out.$schema;
  return out;
};

const ENVELOPE: JsonSchema = {
  type: 'object',
  required: ['status', 'message', 'trace_id'],
  properties: {
    status: { type: 'string', enum: [...STATUSES] },
    message: { type: 'string', description: 'A sentence you can relay to your user as it is.' },
    trace_id: { type: 'string', description: 'Open this in Studio to see what happened.' },
    entry: {
      type: 'object',
      description: 'The entry that was booked. `id` is what `revise` and `undo` take.',
      properties: {
        id: { type: 'string' },
        firefly_id: { type: 'string' },
        summary: { type: 'object' },
      },
    },
    reasons: { type: 'array', items: { type: 'string' } },
    requires_confirmation: {
      type: 'object',
      properties: {
        what: { type: 'string' },
        why: { type: 'string' },
        confirm_token: { type: 'string' },
      },
    },
    error: {
      type: 'object',
      properties: { code: { type: 'string', enum: Object.keys(ERROR_CODES) } },
    },
    data: { description: 'The result of a read, or what a dry run would have done.' },
    replayed: { type: 'boolean', description: 'A stored answer to a repeated Idempotency-Key.' },
  },
};

export function manifest(origin: string, version: string) {
  return {
    name: 'Firefly Studio agent API',
    api_version: 'v1',
    studio_version: version,
    base_url: `${origin}${API_PREFIX}`,
    auth: { type: 'bearer', header: 'Authorization: Bearer <token>' },
    openapi: `${origin}${API_PREFIX}/openapi.json`,
    mcp: `${origin}/api/mcp`,
    scopes: Object.entries(SCOPE_INFO).map(([name, info]) => ({ name, ...info })),
    tools: TOOLS.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      scope: tool.scope,
      mutates: tool.mutates,
      http: {
        method: 'POST',
        path: `${API_PREFIX}/${tool.name}`,
        ...(tool.get ? { also: 'GET' } : {}),
      },
      input_schema: inputSchema(tool),
    })),
    envelope: ENVELOPE,
    notes: [
      'Every answer has the same shape; `message` is a sentence you can relay.',
      'Send `Idempotency-Key` on writes you may retry.',
      'Studio never asks a follow-up question. If something is unclear it says so and leaves the decision to you.',
    ],
  };
}

export function openApi(origin: string, version: string): JsonSchema {
  const paths: Record<string, unknown> = {};
  for (const tool of TOOLS) {
    const schema = inputSchema(tool);
    const responses = {
      '200': {
        description: 'Done, or the answer',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Envelope' } } },
      },
      '202': { description: 'Accepted; still being worked on' },
      '4XX': {
        description: 'Refused — see error.code',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Envelope' } } },
      },
    };
    const parameters = Object.entries((schema.properties ?? {}) as Record<string, JsonSchema>)
      .filter(([, value]) => value.type !== 'object' && value.type !== 'array')
      .map(([key, value]) => ({
        name: key,
        in: 'query',
        required: ((schema.required as string[] | undefined) ?? []).includes(key),
        schema: value,
      }));
    paths[`/${tool.name}`] = {
      post: {
        operationId: tool.name,
        summary: tool.title,
        description: `${tool.description}${tool.scope ? ` Needs the \`${tool.scope}\` scope.` : ''}`,
        security: [{ bearer: [] }],
        ...(tool.mutates
          ? {
              parameters: [
                {
                  name: 'Idempotency-Key',
                  in: 'header',
                  required: false,
                  schema: { type: 'string', maxLength: 120 },
                  description:
                    'A repeated call with the same key and body returns the first answer.',
                },
              ],
            }
          : {}),
        requestBody: { required: true, content: { 'application/json': { schema } } },
        responses,
      },
      ...(tool.get
        ? {
            get: {
              operationId: `${tool.name}_get`,
              summary: `${tool.title} (query string)`,
              security: [{ bearer: [] }],
              parameters,
              responses,
            },
          }
        : {}),
    };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Firefly Studio agent API',
      version: 'v1',
      description: `Record, correct and query money in Firefly Studio ${version}. Additive within v1.`,
    },
    servers: [{ url: `${origin}${API_PREFIX}` }],
    security: [{ bearer: [] }],
    paths,
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
      schemas: { Envelope: ENVELOPE },
    },
  };
}
