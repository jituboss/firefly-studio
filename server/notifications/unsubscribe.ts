import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db } from '@/server/db';
import { notificationPreferences } from '@/server/db/schema';
import { CATALOG, isKind } from '@/lib/notifications/catalog';
import { getEnv } from '@/lib/env';

/**
 * E27-33 — turning one kind of email off without signing in. The link names the
 * person and the kind and is signed, and that is all it can do.
 */

const sign = (userId: string, kind: string) =>
  createHmac('sha256', getEnv().AUTH_SECRET)
    .update(`unsubscribe:${userId}:${kind}`)
    .digest('base64url');

export function unsubscribeUrl(userId: string, kind: string): string {
  const query = new URLSearchParams({ u: userId, k: kind, s: sign(userId, kind) });
  return `${getEnv().APP_URL}/api/notifications/unsubscribe?${query}`;
}

/** The kind the link is for, or null when it is not one we signed. */
export function readUnsubscribe(params: URLSearchParams) {
  const userId = params.get('u') ?? '';
  const kind = params.get('k') ?? '';
  const given = Buffer.from(params.get('s') ?? '');
  const expected = Buffer.from(sign(userId, kind));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return isKind(kind) ? { userId, kind } : null;
}

export async function unsubscribe(userId: string, kind: keyof typeof CATALOG): Promise<void> {
  const defaults = CATALOG[kind].defaults;
  await db
    .insert(notificationPreferences)
    .values({ userId, kind, ...defaults, email: false })
    .onConflictDoUpdate({
      target: [notificationPreferences.userId, notificationPreferences.kind],
      set: { email: false, updatedAt: new Date() },
    });
}
