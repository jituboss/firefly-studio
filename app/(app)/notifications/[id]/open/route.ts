import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getSession } from '@/server/auth/session';
import { listConnections, setDefaultConnection } from '@/server/connections';
import { applyToNotifications, getNotification } from '@/server/notifications/service';
import { targetOf } from '@/lib/notifications/catalog';
import { getEnv } from '@/lib/env';

/**
 * The one way in from the bell, the centre, a push or an email.
 *
 * Scoped to the session user (any other id is simply not found), and the
 * destination comes from the catalogue's fixed table, never from the payload.
 */
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const to = (path: string) => NextResponse.redirect(new URL(path, getEnv().APP_URL), 303);
  const { id } = await params;
  const session = await getSession();
  if (!session) return to(`/sign-in?next=${encodeURIComponent(`/notifications/${id}/open`)}`);

  const row = await getNotification(session.user.id, id);
  if (!row) return to('/notifications');
  await applyToNotifications(session.user.id, [row.id], 'read');

  // "View transaction" has to open the ledger it came from (E2-23).
  if (row.connectionId) {
    const connections = await listConnections(session.user.id);
    const connection = connections.find((entry) => entry.id === row.connectionId);
    if (connection && !connection.isDefault) {
      await setDefaultConnection(session.user.id, connection.id);
    }
  }
  revalidatePath('/', 'layout');
  return to(targetOf(row.kind, row.payload));
}
