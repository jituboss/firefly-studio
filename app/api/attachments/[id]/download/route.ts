import { NextResponse, type NextRequest } from 'next/server';
import { guardedFetch } from '@/server/firefly/guarded-fetch';
import { getSession } from '@/server/auth/session';
import { getActiveConnection } from '@/server/firefly/api';
import { resolveAndCheck, UrlGuardError } from '@/server/firefly/url-guard';
import { attachmentHeaders, isAttachmentId } from '@/lib/attachment-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** E16-03 — stream an attachment back through the proxy. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });

  const connection = await getActiveConnection();
  if (!connection) return NextResponse.json({ error: 'No Firefly connection' }, { status: 409 });

  const { id } = await params;

  // `id` goes straight into the upstream path. Next hands it over percent-
  // decoded, so "..%2f..%2fusers" arrives as "../../users" and walks out of
  // /attachments. Firefly ids are integers; hold it to that.
  if (!isAttachmentId(id)) {
    return NextResponse.json({ error: 'Attachment not available' }, { status: 404 });
  }

  // Every other call to Firefly passes the SSRF guard in `callFirefly`; this
  // one fetches directly, so it has to ask for itself.
  try {
    await resolveAndCheck(connection.baseUrl);
  } catch (error) {
    if (error instanceof UrlGuardError) {
      return NextResponse.json({ error: 'Attachment not available' }, { status: 502 });
    }
    throw error;
  }

  const upstream = await guardedFetch(`${connection.baseUrl}/api/v1/attachments/${id}/download`, {
    headers: { authorization: `Bearer ${connection.token}` },
    redirect: 'manual',
  });

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: 'Attachment not available' }, { status: 404 });
  }

  // The body is streamed rather than buffered, so a large receipt does not sit
  // in this process's memory.
  return new NextResponse(upstream.body, {
    headers: attachmentHeaders(
      id,
      upstream.headers.get('content-type'),
      upstream.headers.get('content-disposition'),
    ),
  });
}
