import { z } from 'zod';
import type { Envelope } from './envelope';
import { TOOLS, schemas } from './tools';

/**
 * The Model Context Protocol surface (streamable HTTP, stateless, JSON replies).
 *
 * It is only a different front door onto the same tools: `tools/list` is the registry, and
 * `tools/call` runs the same dispatcher as REST and returns the same envelope. Nothing here knows
 * what a tool does.
 */

export const MCP_PROTOCOL = '2025-03-26';
export const MCP_SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];

export interface RpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export const rpcResult = (id: RpcRequest['id'], result: unknown) => ({
  jsonrpc: '2.0' as const,
  id: id ?? null,
  result,
});

export const rpcError = (id: RpcRequest['id'], code: number, message: string) => ({
  jsonrpc: '2.0' as const,
  id: id ?? null,
  error: { code, message },
});

export function mcpTools() {
  return TOOLS.map((tool) => {
    const schema = z.toJSONSchema(schemas[tool.name], {
      io: 'input',
      unrepresentable: 'any',
    }) as Record<string, unknown>;
    delete schema.$schema;
    return {
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: schema,
      annotations: { readOnlyHint: !tool.mutates, openWorldHint: false },
    };
  });
}

/** An envelope as an MCP tool result: the sentence first (what a model reads), the structure beside it. */
export function toToolResult(envelope: Envelope) {
  return {
    content: [{ type: 'text', text: `${envelope.message}\n\n${JSON.stringify(envelope)}` }],
    structuredContent: envelope,
    isError: envelope.status === 'refused',
  };
}

export const isRpcRequest = (value: unknown): value is RpcRequest =>
  !!value &&
  typeof value === 'object' &&
  (value as RpcRequest).jsonrpc === '2.0' &&
  typeof (value as RpcRequest).method === 'string';
