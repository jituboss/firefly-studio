import 'server-only';
import { and, asc, count, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  notificationDeliveries,
  notifications,
  pushDevices,
  sessions,
  users,
} from '@/server/db/schema';
import { definitionOf, describeNotification, pushText } from '@/lib/notifications/catalog';
import { sendMail } from '@/server/mail';
import { sendPush } from '@/server/push/fcm';
import { getEnv } from '@/lib/env';
import { settingsFor } from './service';
import { unsubscribeUrl } from './unsubscribe';

const BACKOFF_MINUTES = [1, 5, 30];
/** A detector bug or a large import must not flood someone's phone. */
export const HOURLY_PUSH_CAP = 20;

type Delivery = typeof notificationDeliveries.$inferSelect;

async function finish(delivery: Delivery, status: string, error?: string) {
  await db
    .update(notificationDeliveries)
    .set({
      status,
      lastError: error ?? null,
      attempts: delivery.attempts + 1,
      sentAt: status === 'sent' ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(notificationDeliveries.id, delivery.id));
}

async function retry(delivery: Delivery, error: string) {
  const wait = BACKOFF_MINUTES[delivery.attempts];
  if (wait === undefined) return finish(delivery, 'failed', error);
  await db
    .update(notificationDeliveries)
    .set({
      attempts: delivery.attempts + 1,
      lastError: error,
      notBefore: new Date(Date.now() + wait * 60_000),
      updatedAt: new Date(),
    })
    .where(eq(notificationDeliveries.id, delivery.id));
}

async function sentInTheLastHour(userId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(notificationDeliveries)
    .innerJoin(notifications, eq(notificationDeliveries.notificationId, notifications.id))
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notificationDeliveries.channel, 'push'),
        eq(notificationDeliveries.status, 'sent'),
        gte(notificationDeliveries.sentAt, new Date(Date.now() - 3_600_000)),
      ),
    );
  return row?.value ?? 0;
}

export async function drainDeliveries(limit = 50): Promise<number> {
  const due = await db
    .select({
      delivery: notificationDeliveries,
      notification: notifications,
      email: users.email,
      status: users.status,
    })
    .from(notificationDeliveries)
    .innerJoin(notifications, eq(notificationDeliveries.notificationId, notifications.id))
    .innerJoin(users, eq(notifications.userId, users.id))
    .where(
      and(
        eq(notificationDeliveries.status, 'queued'),
        lte(notificationDeliveries.notBefore, new Date()),
      ),
    )
    .orderBy(asc(notificationDeliveries.notBefore))
    .limit(limit);

  for (const { delivery, notification, email, status } of due) {
    const definition = definitionOf(notification.kind);
    const security = definition?.category === 'security';
    // Held back and overtaken: read in the meantime, or no longer true.
    const stale =
      status !== 'active' ||
      (!security && (notification.resolvedAt !== null || notification.readAt !== null));
    if (stale && !(notification.archivedAt && notification.resolvedAt === null)) {
      await finish(delivery, 'dropped');
      continue;
    }
    const open = `/notifications/${notification.id}/open`;

    if (delivery.channel === 'email') {
      const { title, detail } = describeNotification(notification.kind, notification.payload);
      try {
        await sendMail({
          to: email,
          subject: title,
          body: `${detail ?? title}\n\nChange what you are emailed under Settings → Notifications.`,
          // Security mail is not something a link in an inbox should switch off.
          unsubscribeUrl: security
            ? undefined
            : unsubscribeUrl(notification.userId, notification.kind),
          actionUrl: `${getEnv().APP_URL}${open}`,
          actionLabel: 'Open in Firefly Studio',
        });
        await finish(delivery, 'sent');
      } catch (error) {
        await retry(delivery, error instanceof Error ? error.message.slice(0, 200) : 'send failed');
      }
      continue;
    }

    const [device] = delivery.deviceId
      ? await db.select().from(pushDevices).where(eq(pushDevices.id, delivery.deviceId)).limit(1)
      : [];
    const [session] = device?.sessionId
      ? await db.select().from(sessions).where(eq(sessions.id, device.sessionId)).limit(1)
      : [];
    if (!device || device.disabledAt || !session || session.revokedAt) {
      await finish(delivery, 'dropped');
      continue;
    }
    if (!security && (await sentInTheLastHour(notification.userId)) >= HOURLY_PUSH_CAP) {
      await finish(delivery, 'dropped', 'Hourly limit reached');
      continue;
    }
    const { pushShowAmounts } = await settingsFor(notification.userId);
    const result = await sendPush({
      token: device.token,
      data: {
        nid: notification.id,
        ...pushText(notification.kind, notification.payload, pushShowAmounts),
        url: open,
        tag: notification.dedupeKey ?? notification.id,
      },
    });
    if (result.status === 'sent') await finish(delivery, 'sent');
    else if (result.status === 'retry') await retry(delivery, result.error);
    else {
      await finish(delivery, 'failed', result.error);
      if (result.status === 'gone') {
        await db
          .update(pushDevices)
          .set({ disabledAt: new Date(), lastError: result.error })
          .where(eq(pushDevices.id, device.id));
      }
    }
  }
  return due.length;
}
