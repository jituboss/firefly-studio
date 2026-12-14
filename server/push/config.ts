import 'server-only';
import { getEnv } from '@/lib/env';

/** What the browser needs to subscribe. Not secrets, but specific to this instance. */
export interface PushWebConfig {
  apiKey: string;
  appId: string;
  projectId: string;
  messagingSenderId: string;
  vapidKey: string;
}

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export function serviceAccount(): ServiceAccount | null {
  const raw = getEnv().FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as ServiceAccount;
    return value.project_id && value.client_email && value.private_key ? value : null;
  } catch {
    return null;
  }
}

export const pushEnabled = (): boolean => Boolean(getEnv().FIREBASE_SERVICE_ACCOUNT_JSON);

export function pushWebConfig(): PushWebConfig | null {
  const env = getEnv();
  const account = serviceAccount();
  if (!account) return null;
  const apiKey = env.FIREBASE_WEB_API_KEY;
  const appId = env.FIREBASE_WEB_APP_ID;
  const messagingSenderId = env.FIREBASE_MESSAGING_SENDER_ID;
  const vapidKey = env.FIREBASE_VAPID_PUBLIC_KEY;
  if (!apiKey || !appId || !messagingSenderId || !vapidKey) return null;
  return { apiKey, appId, projectId: account.project_id, messagingSenderId, vapidKey };
}
