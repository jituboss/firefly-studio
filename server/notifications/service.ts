import 'server-only';
import { and, count, desc, eq, isNotNull, isNull, lt, or, sql, inArray } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  notificationDeliveries,
  notificationPreferences,
  notifications,
  pushDevices,
  sessions,
  userPreferences,
  users,
} from '@/server/db/schema';
import { CATALOG, definitionOf, type Category, type Kind } from '@/lib/notifications/catalog';
import { parseSettings, releaseAt, type NotificationSettings } from '@/lib/notifications/settings';
import { pushEnabled } from '@/server/push/config';
import { isDemoAllowed } from '@/lib/demo';
import { logger } from '@/lib/logger';

export type NotificationRow = typeof notifications.$inferSelect;

export interface NotifyInput {
  userId: string;
  connectionId?: string | null;
  kind: Kind;
  payload?: Record<string, unknown>;
  /** Names the event and its period. A key fires once, read or not. */
  dedupeKey: string;
}

export interface KindPreference {
  inApp: boolean;
  push: boolean;
  email: boolean;
  params: Record<string, unknown>;
}

export async function preferencesFor(userId: string): Promise<Map<string, KindPreference>> {
  const rows = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId));
  return new Map(rows.map((row) => [row.kind, row]));
}

export function resolvePreference(kind: Kind, stored: Map<string, KindPreference>): KindPreference {
  const definition = CATALOG[kind];
  const value = stored.get(kind);
  const merged = { ...definition.defaults, params: {}, ...value };
  if ('locked' in definition && definition.locked) merged.inApp = true;
  return merged;
}

export async function settingsFor(userId: string): Promise<NotificationSettings> {
  const [row] = await db
    .select({ raw: userPreferences.notificationSettings })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);
  return parseSettings(row?.raw);
}

/**
 * Record an event and queue whatever should leave the building.
 * Returns the new row's id, or null when this event was already reported.
 * Never throws: a notification must not fail the work that noticed it.
 */
export async function notify(input: NotifyInput): Promise<string | null> {
  try {
    const definition = CATALOG[input.kind];
    const [user] = await db
      .select({ timezone: users.timezone, isDemo: users.isDemo })
      .from(users)
      .where(and(eq(users.id, input.userId), isNull(users.deletedAt)))
      .limit(1);
    if (!user) return null;

    const preference = resolvePreference(input.kind, await preferencesFor(input.userId));
    const external = !user.isDemo || isDemoAllowed('changeCredentials');
    const wantsPush = preference.push && external && pushEnabled();
    const wantsEmail = preference.email && external;
    if (!preference.inApp && !wantsPush && !wantsEmail) return null;

    // In-app off but still pushed or mailed: keep the row so the link works, out of the way.
    const hidden = preference.inApp ? null : new Date();
    const [row] = await db
      .insert(notifications)
      .values({
        userId: input.userId,
        connectionId: input.connectionId ?? null,
        kind: input.kind,
        category: definition.category,
        severity: definition.severity,
        payload: input.payload ?? {},
        dedupeKey: input.dedupeKey,
        readAt: hidden,
        archivedAt: hidden,
      })
      .onConflictDoNothing({ target: [notifications.userId, notifications.dedupeKey] })
      .returning({ id: notifications.id });
    if (!row) return null;

    const settings = await settingsFor(input.userId);
    const now = new Date();
    const notBefore =
      definition.severity === 'critical' ? now : releaseAt(now, user.timezone ?? 'UTC', settings);

    const deliveries: Array<typeof notificationDeliveries.$inferInsert> = [];
    if (wantsEmail) deliveries.push({ notificationId: row.id, channel: 'email', notBefore });
    if (wantsPush) {
      // Signed out or revoked means silent, even before the row is pruned.
      const devices = await db
        .select({ id: pushDevices.id })
        .from(pushDevices)
        .innerJoin(sessions, eq(pushDevices.sessionId, sessions.id))
        .where(
          and(
            eq(pushDevices.userId, input.userId),
            isNull(pushDevices.disabledAt),
            isNull(sessions.revokedAt),
          ),
        );
      for (const device of devices) {
        deliveries.push({
          notificationId: row.id,
          deviceId: device.id,
          channel: 'push',
          notBefore,
        });
      }
    }
    if (deliveries.length > 0) await db.insert(notificationDeliveries).values(deliveries);
    return row.id;
  } catch (error) {
    logger.warn({ err: error, kind: input.kind }, 'Could not record a notification');
    return null;
  }
}

/** The condition cleared: say so, and stop counting it as unread. */
export async function resolveByKey(userId: string, dedupePrefix: string): Promise<void> {
  await db
    .update(notifications)
    .set({ resolvedAt: new Date(), readAt: sql`coalesce(${notifications.readAt}, now())` })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.resolvedAt),
        sql`starts_with(${notifications.dedupeKey}, ${dedupePrefix})`,
      ),
    );
}

export type Tab = 'all' | 'unread' | 'archived';

export interface ListOptions {
  tab?: Tab;
  category?: Category;
  connectionId?: string;
  /** `createdAt|id` of the last row already shown. */
  cursor?: string;
  limit?: number;
}

export async function listNotifications(userId: string, options: ListOptions = {}) {
  const { tab = 'all', category, connectionId, cursor, limit = 30 } = options;
  const [at, lastId] = cursor?.split('|') ?? [];
  const before = at && !Number.isNaN(Date.parse(at)) ? new Date(Date.parse(at) + 0) : null;
  const rows = await db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        tab === 'archived' ? isNotNull(notifications.archivedAt) : isNull(notifications.archivedAt),
        tab === 'unread' ? isNull(notifications.readAt) : undefined,
        category ? eq(notifications.category, category) : undefined,
        connectionId ? eq(notifications.connectionId, connectionId) : undefined,
        before && lastId
          ? or(
              lt(notifications.createdAt, before),
              and(eq(notifications.createdAt, before), lt(notifications.id, lastId)),
            )
          : undefined,
      ),
    )
    // Truncated to milliseconds so the cursor, a JS date, compares exactly.
    .orderBy(
      desc(sql`date_trunc('milliseconds', ${notifications.createdAt})`),
      desc(notifications.id),
    )
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    rows: page,
    nextCursor: rows.length > limit && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
  };
}

export async function unreadCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        isNull(notifications.archivedAt),
      ),
    );
  return row?.value ?? 0;
}

export async function getNotification(userId: string, id: string): Promise<NotificationRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.id, id)))
    .limit(1);
  return row ?? null;
}

export type BulkAction = 'read' | 'unread' | 'archive' | 'unarchive';

export async function applyToNotifications(
  userId: string,
  ids: string[] | 'all',
  action: BulkAction,
): Promise<void> {
  if (ids !== 'all' && ids.length === 0) return;
  const now = new Date();
  const set = {
    read: { readAt: now },
    unread: { readAt: null },
    archive: { archivedAt: now, readAt: now },
    unarchive: { archivedAt: null },
  }[action];
  await db
    .update(notifications)
    .set({ ...set, updatedAt: now })
    .where(
      and(
        eq(notifications.userId, userId),
        ids === 'all' ? isNull(notifications.archivedAt) : inArray(notifications.id, ids),
        ids === 'all' && action === 'read' ? isNull(notifications.readAt) : undefined,
      ),
    );
}

export const knownCategory = (value: string | undefined): Category | undefined =>
  Object.values(CATALOG).find((definition) => definition.category === value)?.category;

export const categoryOfKind = (kind: string) => definitionOf(kind)?.category ?? 'system';

/** Archive read rows after 90 days; delete everything after a year. */
export async function applyRetention(): Promise<void> {
  await db
    .update(notifications)
    .set({ archivedAt: new Date() })
    .where(
      and(
        isNull(notifications.archivedAt),
        isNotNull(notifications.readAt),
        sql`${notifications.createdAt} < now() - interval '90 days'`,
      ),
    );
  await db
    .delete(notifications)
    .where(sql`${notifications.createdAt} < now() - interval '365 days'`);
  await db.delete(pushDevices).where(sql`${pushDevices.lastSeenAt} < now() - interval '60 days'`);
}
