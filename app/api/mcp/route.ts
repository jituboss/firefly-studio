import { NextResponse } from 'next/server';
import { readTextCapped } from '@/lib/read-body';
import { dispatch } from '@/server/agent/dispatch';
import { appVersion } from '@/server/version';
import {
  isRpcRequest,
  MCP_PROTOCOL,
  MCP_SUPPORTED,
  mcpTools,
  rpcError,
  rpcResult,
  toToolResult,
  type RpcRequest,
} from '@/lib/agent/mcp';
import { originOf } from '@/lib/agent/origin';

/**
 * The same agent tools over MCP (streamable HTTP, stateless, JSON replies).
 *
 * A different front door, not a different feature: `tools/list` is the registry and `tools/call`
 * goes through the same dispatcher as REST, so the token, scopes, limits and answers are identical.
 * Listing tools needs no token; calling one does.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY = 200_000;
const HEADERS = {
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
  'access-control-allow-headers':
    'authorization, content-type, idempotency-key, mcp-protocol-version, mcp-session-id',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

async function answer(request: Request, message: RpcRequest) {
  const { method, id, params } = message;
  switch (method) {
    case 'initialize': {
      const wanted = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
      return rpcResult(id, {
        protocolVersion: MCP_SUPPORTED.includes(wanted) ? wanted : MCP_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'firefly-studio', version: appVersion() },
        instructions:
          'Call `me` first. `record` answers with one sentence you can relay; it never asks you a question back. Quote report figures, do not recompute them.',
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: mcpTools() });
    case 'tools/call': {
      const name = typeof params?.name === 'string' ? params.name : '';
      const result = await dispatch({
        authorization: request.headers.get('authorization'),
        tool: name,
        raw: (params?.arguments as unknown) ?? {},
        idempotencyKey: request.headers.get('idempotency-key'),
        origin: originOf(request),
        via: 'mcp',
      });
      if (result.status === 401) return { unauthorized: true as const };
      return rpcResult(id, toToolResult(result.envelope));
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method.slice(0, 60)}`);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const text = await readTextCapped(request, MAX_BODY);
  if (text === null) {
    return NextResponse.json(rpcError(null, -32600, 'Request too large'), {
      status: 413,
      headers: HEADERS,
    });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json(rpcError(null, -32700, 'Parse error'), {
      status: 400,
      headers: HEADERS,
    });
  }
  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as unknown[];
  if (messages.length === 0 || messages.length > 20) {
    return NextResponse.json(rpcError(null, -32600, 'Invalid request'), {
      status: 400,
      headers: HEADERS,
    });
  }

  const replies: unknown[] = [];
  for (const message of messages) {
    if (!isRpcRequest(message)) {
      replies.push(rpcError(null, -32600, 'Invalid request'));
      continue;
    }
    // A notification has no id and gets no reply.
    if (message.id === undefined) continue;
    const reply = await answer(request, message);
    if ('unauthorized' in reply) {
      return NextResponse.json(
        rpcError(message.id, -32001, 'This token is not valid. It may have been revoked.'),
        {
          status: 401,
          headers: { ...HEADERS, 'www-authenticate': 'Bearer realm="firefly-studio-agent"' },
        },
      );
    }
    replies.push(reply);
  }
  if (replies.length === 0) return new NextResponse(null, { status: 202, headers: HEADERS });
  return NextResponse.json(batch ? replies : replies[0], { headers: HEADERS });
}

/** This server has no streaming channel to offer; the spec says to answer GET with 405. */
export function GET(): NextResponse {
  return new NextResponse(null, { status: 405, headers: { ...HEADERS, allow: 'POST, OPTIONS' } });
}

export function OPTIONS(): NextResponse {
  return new NextResponse(null, { status: 204, headers: HEADERS });
}
