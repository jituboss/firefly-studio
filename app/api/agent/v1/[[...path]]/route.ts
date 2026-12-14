import { NextResponse } from 'next/server';
import { readTextCapped } from '@/lib/read-body';
import { dispatch } from '@/server/agent/dispatch';
import { appVersion } from '@/server/version';
import { manifest, openApi } from '@/lib/agent/openapi';
import { refused } from '@/lib/agent/envelope';
import { toolDef } from '@/lib/agent/tools';
import { originOf } from '@/lib/agent/origin';

/**
 * The agent API, version 1: `/api/agent/v1/<tool>`.
 *
 * Authenticated by `Authorization: Bearer <token>` alone — no cookies, no user-agent rules, no
 * CSRF token — so it works the same from the LAN address and from a public one. Every tool is a
 * POST with a JSON body; the read tools also answer GET with a query string. The generated
 * `openapi.json` and `tools` documents describe it and need no token.
 *
 * Additive only within /v1: fields and tools may be added, never renamed or removed.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY = 100_000;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, idempotency-key',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-max-age': '86400',
};
const NO_STORE = { 'cache-control': 'no-store', ...CORS };

type Params = { params: Promise<{ path?: string[] }> };

async function handle(request: Request, { params }: Params): Promise<NextResponse> {
  const segments = (await params).path ?? [];
  const origin = originOf(request);
  const get = request.method === 'GET';

  if (segments.length === 0) {
    return NextResponse.json(manifest(origin, appVersion()), { headers: NO_STORE });
  }
  if (segments.length === 1 && get && segments[0] === 'openapi.json') {
    return NextResponse.json(openApi(origin, appVersion()), { headers: NO_STORE });
  }
  if (segments.length === 1 && get && segments[0] === 'tools') {
    return NextResponse.json(manifest(origin, appVersion()), { headers: NO_STORE });
  }
  if (segments.length !== 1) {
    return NextResponse.json(
      { trace_id: 'none', ...refused('unknown_tool', 'There is no such tool.') },
      { status: 404, headers: NO_STORE },
    );
  }

  let raw: unknown = {};
  if (get) {
    raw = Object.fromEntries(new URL(request.url).searchParams.entries());
  } else {
    const text = await readTextCapped(request, MAX_BODY);
    if (text === null) {
      return NextResponse.json(
        { trace_id: 'none', ...refused('payload_too_large', 'That request is too large.') },
        { status: 413, headers: NO_STORE },
      );
    }
    if (text.trim()) {
      try {
        raw = JSON.parse(text);
      } catch {
        return NextResponse.json(
          { trace_id: 'none', ...refused('invalid_input', 'The body must be JSON.') },
          { status: 422, headers: NO_STORE },
        );
      }
    }
  }

  const result = await dispatch({
    authorization: request.headers.get('authorization'),
    tool: segments[0]!,
    raw,
    idempotencyKey: request.headers.get('idempotency-key'),
    origin,
    via: 'rest',
  });

  return NextResponse.json(result.envelope, {
    status: result.status,
    headers: { ...NO_STORE, ...result.headers },
  });
}

export async function GET(request: Request, context: Params): Promise<NextResponse> {
  const segments = (await context.params).path ?? [];
  const tool = segments[0];
  if (segments.length === 1 && tool && !['openapi.json', 'tools'].includes(tool)) {
    const def = toolDef(tool);
    if (def && !def.get) {
      return NextResponse.json(
        {
          trace_id: 'none',
          ...refused('method_not_allowed', `“${tool}” changes things, so it only answers POST.`),
        },
        { status: 405, headers: { ...NO_STORE, allow: 'POST, OPTIONS' } },
      );
    }
  }
  return handle(request, context);
}

export const POST = handle;

export function OPTIONS(): NextResponse {
  return new NextResponse(null, { status: 204, headers: CORS });
}
