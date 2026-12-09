import { NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMessages, ingestSources } from '@/server/db/schema';
import { getSession } from '@/server/auth/session';

/** What the setup wizard polls: has this source heard anything yet, and what became of it? */
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorised.' }, { status: 401 });
  const id = new URL(request.url).searchParams.get('source') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id))
    return NextResponse.json({ error: 'Bad request.' }, { status: 400 });

  const [source] = await db
    .select({ lastReceivedAt: ingestSources.lastReceivedAt })
    .from(ingestSources)
    .where(and(eq(ingestSources.id, id), eq(ingestSources.userId, session.user.id)))
    .limit(1);
  if (!source) return NextResponse.json({ error: 'Not found.' }, { status: 404 });

  const [latest] = await db
    .select({ id: ingestMessages.id, status: ingestMessages.status, reason: ingestMessages.reason })
    .from(ingestMessages)
    .where(eq(ingestMessages.sourceId, id))
    .orderBy(desc(ingestMessages.receivedAt))
    .limit(1);

  return NextResponse.json({
    lastReceivedAt: source.lastReceivedAt?.toISOString() ?? null,
    latest: latest ?? null,
  });
}
