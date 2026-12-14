import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { and, desc, eq } from 'drizzle-orm';
import { getSession } from '@/server/auth/session';
import { db } from '@/server/db';
import { notificationDeliveries, notifications, pushDevices } from '@/server/db/schema';
import { preferencesFor, resolvePreference, settingsFor } from '@/server/notifications/service';
import { pushWebConfig } from '@/server/push/config';
import { CATALOG, CATEGORIES, describeNotification, isKind } from '@/lib/notifications/catalog';
import { formatDate } from '@/lib/date';
import { Card, CardContent } from '@/components/ui/card';
import { NotificationSettingsForm } from './settings-form';
import { PushPanel } from './push-panel';
import { WebhookPanel } from './webhook-panel';
import { webhookEnabled } from '@/server/notifications/webhooks';
import { getDefaultConnection } from '@/server/connections';
import { getEnv } from '@/lib/env';

export const metadata: Metadata = { title: 'Notification settings' };

export default async function NotificationSettingsPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const userId = session.user.id;
  const push = pushWebConfig();
  const connection = await getDefaultConnection(userId);

  const [stored, settings, devices, deliveries] = await Promise.all([
    preferencesFor(userId),
    settingsFor(userId),
    db.select().from(pushDevices).where(eq(pushDevices.userId, userId)),
    db
      .select({ delivery: notificationDeliveries, notification: notifications })
      .from(notificationDeliveries)
      .innerJoin(notifications, eq(notificationDeliveries.notificationId, notifications.id))
      .where(and(eq(notifications.userId, userId)))
      .orderBy(desc(notificationDeliveries.createdAt))
      .limit(50),
  ]);

  const groups = Object.entries(CATEGORIES).map(([category, label]) => ({
    label,
    rows: Object.entries(CATALOG)
      .filter(([kind, definition]) => definition.category === category && kind !== 'test')
      .filter(([kind]) => kind !== 'admin.user_signed_up' || session.user.role === 'admin')
      .map(([kind, definition]) => {
        const preference = resolvePreference(kind as keyof typeof CATALOG, stored);
        return {
          kind,
          label: definition.label,
          locked: Boolean((definition as { locked?: boolean }).locked),
          inApp: preference.inApp,
          push: preference.push,
          email: preference.email,
          params: preference.params,
        };
      }),
  }));

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-muted-foreground text-sm">What you hear about, and where.</p>
      </header>

      <Card>
        <CardContent className="space-y-4 p-5">
          <h2 className="text-sm font-medium">Push notifications</h2>
          <PushPanel
            config={push}
            isDemo={session.user.isDemo}
            devices={devices.map((device) => ({
              id: device.id,
              label: device.label,
              current: device.sessionId === session.sessionId,
              disabled: device.disabledAt !== null,
              lastSeen: formatDate(device.lastSeenAt.toISOString(), {
                timezone: session.user.timezone,
                locale: session.user.locale,
              }),
            }))}
          />
        </CardContent>
      </Card>

      {connection && !session.user.isDemo ? (
        <Card>
          <CardContent className="space-y-3 p-5">
            <h2 className="text-sm font-medium">Instant updates</h2>
            <WebhookPanel
              enabled={await webhookEnabled(connection.id)}
              address={getEnv().APP_URL}
            />
          </CardContent>
        </Card>
      ) : null}

      <NotificationSettingsForm
        groups={groups.filter((group) => group.rows.length > 0)}
        settings={settings}
        pushAvailable={push !== null}
      />

      {deliveries.length > 0 ? (
        <Card>
          <CardContent className="space-y-3 p-5">
            <h2 className="text-sm font-medium">Delivery log</h2>
            <ul className="divide-border divide-y text-sm">
              {deliveries.map(({ delivery, notification }) => (
                <li key={delivery.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="min-w-0 truncate">
                    {isKind(notification.kind)
                      ? describeNotification(notification.kind, notification.payload).title
                      : notification.kind}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {delivery.channel} · {delivery.status}
                    {delivery.lastError ? ` · ${delivery.lastError}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
