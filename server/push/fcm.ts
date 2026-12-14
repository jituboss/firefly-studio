import 'server-only';
import { createSign } from 'node:crypto';
import { googleError } from '@/lib/push-error';
import { serviceAccount } from './config';

/**
 * Firebase Cloud Messaging over HTTP v1. Hand-rolled: `firebase-admin` is a
 * very large dependency for one signed JWT and one POST.
 */

let cached: { token: string; expires: number } | null = null;

export const resetFcmToken = () => {
  cached = null;
};

async function accessToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 5 * 60_000) return cached.token;
  const account = serviceAccount();
  if (!account) throw new Error('Push is not configured.');

  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign('RSA-SHA256')
    .update(unsigned)
    .sign(account.private_key, 'base64url');

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const said = await response.text();
    throw new Error(googleError('Google refused the service account', response.status, said));
  }
  const body = (await response.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return body.access_token;
}

export type PushResult =
  | { status: 'sent' }
  /** The device token is dead: forget it. */
  | { status: 'gone'; error: string }
  | { status: 'retry' | 'failed'; error: string };

export interface PushMessage {
  token: string;
  data: { nid: string; title: string; body: string; url: string; tag: string };
}

export async function sendPush(message: PushMessage): Promise<PushResult> {
  const account = serviceAccount();
  if (!account) return { status: 'failed', error: 'Push is not configured.' };
  try {
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await accessToken()}`,
          'content-type': 'application/json',
        },
        // Data only, so our service worker decides what is shown in every browser.
        body: JSON.stringify({
          message: {
            token: message.token,
            data: message.data,
            webpush: { headers: { Urgency: 'normal', TTL: '86400' } },
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (response.ok) return { status: 'sent' };

    const text = await response.text();
    const error = googleError('FCM', response.status, text);
    if (response.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(text)) {
      return { status: 'gone', error };
    }
    if (response.status === 429 || response.status >= 500) {
      return { status: 'retry', error };
    }
    if (response.status === 401) cached = null;
    return { status: 'failed', error };
  } catch (error) {
    return { status: 'retry', error: error instanceof Error ? error.message : 'Network error' };
  }
}
