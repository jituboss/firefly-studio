import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/server/auth/session';
import { getActiveConnection } from '@/server/firefly/api';
import { guardedFetch } from '@/server/firefly/guarded-fetch';
import { resolveAndCheck, UrlGuardError } from '@/server/firefly/url-guard';
import { consumeRateLimit } from '@/server/auth/rate-limit';
import { recordAudit } from '@/server/audit';
import { buildExportQuery, exportFilename, isExportResource } from '@/lib/export-resources';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * E19-01 — download one resource as CSV, straight from Firefly's own export.
 *
 * A route rather than a link to the proxy: the proxy answers JSON for the
 * browser's own calls and is rate-limited for that, while this streams a file,
 * names it, and leaves a line in the security trail — an export is a copy of
 * the ledger leaving the app, which is exactly what that trail is for.
 *
 * The resource is matched against a fixed list and the upstream URL is built
 * from the match, never from the request.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ resource: string }> },
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });

  const { resource } = await params;
  if (!isExportResource(resource)) {
    return NextResponse.json({ error: 'Unknown export' }, { status: 404 });
  }

  const url = new URL(request.url);
  const built = buildExportQuery(
    resource,
    url.searchParams.get('start'),
    url.searchParams.get('end'),
  );
  if (!built.ok) return NextResponse.json({ error: built.error }, { status: 400 });

  // A full export is a heavy read on Firefly; a few a minute is plenty.
  const limit = await consumeRateLimit(`export:${session.user.id}`, 10, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many exports. Try again in a minute.' },
      { status: 429, headers: { 'retry-after': String(limit.retryAfterSeconds) } },
    );
  }

  const connection = await getActiveConnection();
  if (!connection) return NextResponse.json({ error: 'No Firefly connection' }, { status: 409 });

  try {
    await resolveAndCheck(connection.baseUrl);
  } catch (error) {
    if (error instanceof UrlGuardError) {
      return NextResponse.json({ error: 'Export not available' }, { status: 502 });
    }
    throw error;
  }

  const upstream = await guardedFetch(
    `${connection.baseUrl}/api/v1/data/export/${resource}?${built.query}`,
    { headers: { authorization: `Bearer ${connection.token}` }, redirect: 'manual' },
  );

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json(
      { error: 'Firefly could not produce this export.' },
      { status: upstream.status === 404 ? 404 : 502 },
    );
  }

  await recordAudit({
    userId: session.user.id,
    action: 'data.exported',
    entity: 'firefly',
    entityId: resource,
    metadata: { resource, scoped: built.query.includes('start=') },
  });

  return new NextResponse(upstream.body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${exportFilename(resource, new Date().toISOString().slice(0, 10))}"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}
