import { NextResponse } from 'next/server';
import { getEnv } from '@/lib/env';
import { safeEqual } from '@/server/auth/session';
import { tick } from '@/server/jobs/scheduler';

/**
 * One scheduler tick, for `SCHEDULER=external` or anyone who prefers real cron:
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://…/api/cron/notifications
 *
 * 404 unless CRON_SECRET is set, like the health endpoint.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request): Promise<NextResponse> {
  const secret = getEnv().CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'Cron endpoint is disabled.' }, { status: 404 });
  const presented = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!safeEqual(presented, secret)) {
    return NextResponse.json({ error: 'Unauthorised.' }, { status: 401 });
  }
  return NextResponse.json(await tick());
}
