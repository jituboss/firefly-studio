'use server';

import { revalidatePath } from 'next/cache';
import { db } from '@/server/db';
import { notificationPreferences, userPreferences } from '@/server/db/schema';
import { requireSession } from '@/server/auth/session';
import { demoRefusal } from '@/server/auth/demo';
import { CATALOG, isKind } from '@/lib/notifications/catalog';
import { parseSettings } from '@/lib/notifications/settings';
import {
  applyToNotifications,
  preferencesFor,
  resolvePreference,
  type BulkAction,
} from './service';

export interface NotificationFormState {
  error?: string;
  notice?: string;
}

const BULK: BulkAction[] = ['read', 'unread', 'archive', 'unarchive'];

/** The bell renders in every layout, so revalidate from the root. */
const refresh = () => revalidatePath('/', 'layout');

export async function updateNotificationsAction(
  ids: string[] | 'all',
  action: BulkAction,
): Promise<void> {
  const session = await requireSession();
  if (!BULK.includes(action)) return;
  const clean = ids === 'all' ? ids : ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 500);
  await applyToNotifications(session.user.id, clean, action);
  refresh();
}

async function savePreference(
  userId: string,
  kind: string,
  value: { inApp: boolean; push: boolean; email: boolean; params: Record<string, unknown> },
): Promise<void> {
  await db
    .insert(notificationPreferences)
    .values({ userId, kind, ...value })
    .onConflictDoUpdate({
      target: [notificationPreferences.userId, notificationPreferences.kind],
      set: { ...value, updatedAt: new Date() },
    });
}

export async function muteKindAction(kind: string): Promise<void> {
  const session = await requireSession();
  if (!isKind(kind)) return;
  const current = resolvePreference(kind, await preferencesFor(session.user.id));
  const locked =
    'locked' in CATALOG[kind] && Boolean((CATALOG[kind] as { locked?: boolean }).locked);
  await savePreference(session.user.id, kind, {
    inApp: locked,
    push: false,
    email: false,
    params: current.params,
  });
  refresh();
}

const amount = (value: FormDataEntryValue | null): string | undefined => {
  const text = String(value ?? '').trim();
  return /^\d{1,12}(\.\d{1,8})?$/.test(text) ? text : undefined;
};
const bounded = (value: FormDataEntryValue | null, min: number, max: number) => {
  const n = Number.parseInt(String(value), 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

export async function saveNotificationPreferencesAction(
  _prev: NotificationFormState,
  formData: FormData,
): Promise<NotificationFormState> {
  const session = await requireSession();
  const userId = session.user.id;
  const stored = await preferencesFor(userId);
  // A channel this server cannot use is not on the form: keep what was there.
  const offered = new Set(String(formData.get('channels') ?? '').split(','));

  for (const kind of Object.keys(CATALOG)) {
    if (!isKind(kind) || !formData.has(`present:${kind}`)) continue;
    const current = resolvePreference(kind, stored);
    const checked = (channel: 'inApp' | 'push' | 'email') =>
      offered.has(channel) ? formData.get(`${channel}:${kind}`) === 'on' : current[channel];
    const params = { ...current.params };
    if (kind === 'budget.threshold') {
      params.thresholdPct = bounded(formData.get('thresholdPct'), 50, 95) ?? 80;
    }
    if (kind === 'bill.upcoming') {
      params.daysBefore = bounded(formData.get('daysBefore'), 1, 14) ?? 3;
    }
    if (kind === 'transaction.large') params.minAmount = amount(formData.get('largeAmount'));
    if (kind === 'transaction.income') params.minAmount = amount(formData.get('incomeAmount'));
    const locked = Boolean((CATALOG[kind] as { locked?: boolean }).locked);
    await savePreference(userId, kind, {
      inApp: locked || checked('inApp'),
      push: checked('push'),
      email: checked('email'),
      params,
    });
  }

  const settings = parseSettings({
    quietStart: formData.get('quietStart') || null,
    quietEnd: formData.get('quietEnd') || null,
    digestDay: formData.get('digestDay'),
    digestHour: formData.get('digestHour'),
    pushShowAmounts: formData.get('pushShowAmounts') === 'on',
  });
  const notificationSettings = { ...settings };
  await db
    .insert(userPreferences)
    .values({ userId, notificationSettings })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: { notificationSettings, updatedAt: new Date() },
    });

  refresh();
  return { notice: 'Saved.' };
}

/** The per-account floor lives on the account page. */
export async function setLowBalanceFloorAction(
  accountId: string,
  floor: string,
): Promise<NotificationFormState> {
  const refusal = await demoRefusal('changeCredentials');
  if (refusal) return { error: refusal };
  const session = await requireSession();
  if (!/^\d{1,20}$/.test(accountId)) return { error: 'Unknown account.' };
  const value = floor.trim();
  if (value && !/^-?\d{1,12}(\.\d{1,8})?$/.test(value)) return { error: 'Enter an amount.' };

  const current = resolvePreference('account.low_balance', await preferencesFor(session.user.id));
  const floors = { ...((current.params.floors ?? {}) as Record<string, string>) };
  if (value) floors[accountId] = value;
  else delete floors[accountId];
  await savePreference(session.user.id, 'account.low_balance', {
    inApp: current.inApp,
    push: current.push,
    email: current.email,
    params: { ...current.params, floors },
  });
  revalidatePath(`/accounts/${accountId}`);
  return { notice: value ? 'You will be told when it drops below that.' : 'Alert removed.' };
}
