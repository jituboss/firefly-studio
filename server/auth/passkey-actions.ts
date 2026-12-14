'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { db } from '@/server/db';
import { users } from '@/server/db/schema';
import { createSession, requireSession } from '@/server/auth/session';
import { verifyPassword } from '@/server/auth/password';
import { clearMfaChallenge, readMfaChallenge } from '@/server/auth/mfa';
import {
  authenticationOptions,
  registrationOptions,
  removePasskey,
  saveRegistration,
  verifyPasskey,
} from '@/server/auth/passkeys';
import { recordAudit } from '@/server/audit';
import { requestMeta } from '@/server/auth/request-meta';
import { consumeRateLimit } from '@/server/auth/rate-limit';
import { demoRefusal } from '@/server/auth/demo';
import { getLandingPage } from '@/server/preferences';

/** A new way into the account, so it re-authenticates first — as TOTP does. */
async function reauthenticate(password: string) {
  const refusal = await demoRefusal('changeCredentials');
  if (refusal) return { error: refusal };
  const session = await requireSession();
  const limit = await consumeRateLimit(`reauth:${session.user.id}`, 5, 15 * 60_000);
  if (!limit.allowed) return { error: 'Too many attempts. Wait a few minutes and try again.' };
  const digest = session.user.passwordHash;
  if (!digest || !(await verifyPassword(digest, password))) {
    return { error: 'That password is not correct.' };
  }
  return { session };
}

export async function beginPasskeyAction(password: string) {
  const auth = await reauthenticate(password);
  if (!auth.session) return { error: auth.error };
  const options = await registrationOptions(auth.session.user.id, auth.session.user.email);
  return options ? { options } : { error: 'You have as many passkeys as one account can hold.' };
}

export async function finishPasskeyAction(
  response: RegistrationResponseJSON,
  name: string,
): Promise<{ error?: string }> {
  const session = await requireSession();
  if (!(await saveRegistration(session.user.id, response, name))) {
    return { error: 'That passkey could not be saved. Try again.' };
  }
  await recordAudit({
    userId: session.user.id,
    action: 'auth.passkey.added',
    ...(await requestMeta()),
  });
  revalidatePath('/settings/security');
  return {};
}

export async function removePasskeyAction(
  id: string,
  password: string,
): Promise<{ error?: string }> {
  const auth = await reauthenticate(password);
  if (!auth.session) return { error: auth.error };
  if (await removePasskey(auth.session.user.id, id)) {
    await recordAudit({
      userId: auth.session.user.id,
      action: 'auth.passkey.removed',
      ...(await requestMeta()),
    });
  }
  revalidatePath('/settings/security');
  return {};
}

async function withinIpLimit(ip: string | null | undefined): Promise<boolean> {
  return (await consumeRateLimit(`passkey:i:${ip ?? 'unknown'}`, 30, 15 * 60_000)).allowed;
}

export async function beginPasskeySignInAction() {
  const meta = await requestMeta();
  if (!(await withinIpLimit(meta.ip))) return { error: 'Too many attempts. Try again later.' };
  return { options: await authenticationOptions() };
}

async function signIn(userId: string, secondFactor: boolean): Promise<never> {
  const meta = await requestMeta();
  await createSession(userId, {
    ip: meta.ip ?? undefined,
    userAgent: meta.userAgent ?? undefined,
  });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  await recordAudit({
    userId,
    action: secondFactor ? 'auth.signed_in' : 'auth.login',
    ...meta,
    metadata: { passkey: true },
  });
  redirect(await getLandingPage(userId));
}

/**
 * A passkey on its own is two factors: the device, and the PIN or fingerprint
 * that unlocks it (user verification is required). No code is asked for after.
 */
export async function finishPasskeySignInAction(
  response: AuthenticationResponseJSON,
): Promise<{ error: string }> {
  const meta = await requestMeta();
  if (!(await withinIpLimit(meta.ip))) return { error: 'Too many attempts. Try again later.' };
  const userId = await verifyPasskey(response);
  const [user] = userId ? await db.select().from(users).where(eq(users.id, userId)).limit(1) : [];
  if (!user || user.deletedAt || user.status !== 'active' || !user.emailVerifiedAt) {
    await recordAudit({ action: 'auth.login.failed', ...meta, metadata: { passkey: true } });
    return { error: 'That passkey did not sign you in.' };
  }
  return signIn(user.id, false);
}

/** The second step after a password, in place of a code. */
export async function beginPasskeyMfaAction() {
  const userId = await readMfaChallenge();
  if (!userId) return { error: 'That took too long. Sign in again.' };
  return { options: await authenticationOptions(userId) };
}

export async function finishPasskeyMfaAction(
  response: AuthenticationResponseJSON,
): Promise<{ error: string }> {
  const userId = await readMfaChallenge();
  if (!userId) return { error: 'That took too long. Sign in again.' };
  const limit = await consumeRateLimit(`mfa:${userId}`, 10, 10 * 60 * 1000);
  if (!limit.allowed) return { error: 'Too many attempts. Try again in a few minutes.' };
  // Somebody else's key must not finish this person's sign-in.
  if ((await verifyPasskey(response)) !== userId) {
    await recordAudit({ userId, action: 'auth.mfa.failed', ...(await requestMeta()) });
    return { error: 'That passkey did not match this account.' };
  }
  await clearMfaChallenge();
  return signIn(userId, true);
}
