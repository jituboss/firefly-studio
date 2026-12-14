import { NextResponse, type NextRequest } from 'next/server';
import { readUnsubscribe, unsubscribe } from '@/server/notifications/unsubscribe';
import { CATALOG } from '@/lib/notifications/catalog';

export const dynamic = 'force-dynamic';

const page = (message: string, status = 200) =>
  new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Email preferences</title></head><body style="font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem"><h1 style="font-size:1.25rem">Firefly Studio</h1>${message}</body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8' } },
  );

const invalid = () => page('<p>That link is not valid.</p>', 404);

/** Asks first: mail scanners follow links, and must not unsubscribe anyone. */
export function GET(request: NextRequest) {
  const found = readUnsubscribe(request.nextUrl.searchParams);
  if (!found) return invalid();
  return page(
    `<p>Stop emailing you “${CATALOG[found.kind].label}”?</p><form method="post"><button type="submit">Stop these emails</button></form>`,
  );
}

/** Also the RFC 8058 one-click target, which mail clients post to directly. */
export async function POST(request: NextRequest) {
  const found = readUnsubscribe(request.nextUrl.searchParams);
  if (!found) return invalid();
  await unsubscribe(found.userId, found.kind);
  return page(
    `<p>Done. You will not be emailed “${CATALOG[found.kind].label}” again. Turn it back on under Settings → Notifications.</p>`,
  );
}
