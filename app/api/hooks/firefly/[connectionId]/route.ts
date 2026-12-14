import { after, NextResponse, type NextRequest } from 'next/server';
import { checkDelivery } from '@/server/notifications/webhooks';
import { sweepConnection } from '@/server/notifications/ledger-sweep';
import { claim } from '@/server/jobs/scheduler';
import { consumeRateLimit } from '@/server/auth/rate-limit';
import { readTextCapped } from '@/lib/read-body';

export const dynamic = 'force-dynamic';

/**
 * E27-26 — Firefly's webhook. Not a browser request, so there is no session or
 * CSRF token: the signature is the whole of the authentication.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ connectionId: string }> },
) {
  const { connectionId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(connectionId)) return new NextResponse(null, { status: 404 });
  if (!(await consumeRateLimit(`hook:${connectionId}`, 120, 60_000)).allowed) {
    return new NextResponse(null, { status: 429 });
  }
  const body = await readTextCapped(request, 512 * 1024);
  if (body === null) return new NextResponse(null, { status: 413 });

  const genuine = await checkDelivery(connectionId, request.headers.get('signature'), body);
  if (genuine === null) return new NextResponse(null, { status: 404 });
  if (!genuine) return new NextResponse(null, { status: 401 });

  after(async () => {
    // A burst of deliveries is one look, not one each.
    if (await claim('sweep', connectionId, 15_000)) await sweepConnection(connectionId);
  });
  return NextResponse.json({ ok: true });
}
