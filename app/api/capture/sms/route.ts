import { NextResponse } from 'next/server';
import { readTextCapped } from '@/lib/read-body';
import { receive } from '@/server/ingest/receive';

/**
 * Capture's front door for SMS (and anything else that can POST text).
 *
 *   POST /api/capture/sms            Authorization: Bearer fsc_…
 *   POST /webhook/sms                (same handler — the address the old standalone webhook used)
 *
 * Public by design: it authenticates by token, not by session, so it is excluded from the
 * session middleware like every route under /api. A caller with a bad token learns nothing
 * except that it was refused.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request): Promise<NextResponse> {
  const rawBody = await readTextCapped(request, 80_000);
  if (rawBody === null || rawBody.length > 20_000) {
    return NextResponse.json({ success: false, message: 'Message too large.' }, { status: 413 });
  }
  const result = await receive({
    authorization: request.headers.get('authorization'),
    contentType: request.headers.get('content-type') ?? '',
    rawBody,
  });
  return NextResponse.json(result.body, { status: result.httpStatus });
}

/** Health check for monitors (the old webhook's /health). Reveals nothing about any source. */
export function GET(): NextResponse {
  return NextResponse.json({ status: 'ok' });
}
