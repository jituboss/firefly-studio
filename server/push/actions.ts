'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { notificationDeliveries, pushDevices } from '@/server/db/schema';
import { requireSession } from '@/server/auth/session';
import { demoRefusal } from '@/server/auth/demo';
import { consumeRateLimit } from '@/server/auth/rate-limit';
import { describeDevice } from '@/lib/audit-labels';
import { notify } from '@/server/notifications/service';
import { drainDeliveries } from '@/server/notifications/delivery';
import { pushEnabled } from './config';

export interface PushState {
  error?: string;
  notice?: string;
}

/** Register this browser, or refresh it: FCM rotates tokens without warning. */
export async function registerDeviceAction(token: string): Promise<PushState> {
  const refusal = await demoRefusal('changeCredentials');
  if (refusal) return { error: refusal };
  const session = await requireSession();
  if (!pushEnabled()) return { error: 'Push is not set up on this server.' };
  if (!/^[\w:\-.]{20,4096}$/.test(token)) return { error: 'That device token is not valid.' };

  const label = describeDevice((await headers()).get('user-agent'));
  const values = {
    userId: session.user.id,
    sessionId: session.sessionId,
    label,
    lastSeenAt: new Date(),
    disabledAt: null,
    lastError: null,
  };
  await db
    .insert(pushDevices)
    .values({ ...values, token })
    .onConflictDoUpdate({ target: pushDevices.token, set: values });
  return { notice: 'This device will get notifications.' };
}

export async function removeDeviceAction(id: string): Promise<void> {
  const session = await requireSession();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await db
    .delete(pushDevices)
    .where(and(eq(pushDevices.id, id), eq(pushDevices.userId, session.user.id)));
  revalidatePath('/settings/notifications');
}

export async function testPushAction(): Promise<PushState> {
  const session = await requireSession();
  const limit = await consumeRateLimit(`testpush:${session.user.id}`, 5, 60_000);
  if (!limit.allowed) return { error: 'Wait a minute before sending another.' };

  const id = await notify({
    userId: session.user.id,
    kind: 'test',
    dedupeKey: `test:${Date.now()}`,
  });
  if (!id) return { error: 'Nothing was sent.' };
  await drainDeliveries();
  const sent = await db
    .select({ status: notificationDeliveries.status, error: notificationDeliveries.lastError })
    .from(notificationDeliveries)
    .where(eq(notificationDeliveries.notificationId, id));
  revalidatePath('/settings/notifications');
  if (sent.length === 0) return { error: 'No device is registered for this account.' };
  const failed = sent.find((row) => row.status !== 'sent');
  return failed
    ? { error: `Not delivered yet: ${failed.error ?? failed.status}` }
    : { notice: 'Sent. It should arrive in a few seconds.' };
}
