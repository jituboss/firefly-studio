import 'server-only';
import { cookies } from 'next/headers';
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { db } from '@/server/db';
import { passkeys, webauthnChallenges } from '@/server/db/schema';
import { getEnv } from '@/lib/env';

/**
 * E2-07 — WebAuthn. The relying party is whatever APP_URL names: a passkey made
 * for one hostname will not work on another, and browsers only offer them over
 * HTTPS or on localhost.
 */
const COOKIE = 'fs_webauthn';
const TTL_MS = 5 * 60 * 1000;
const MAX_PER_USER = 20;

function relyingParty() {
  const url = new URL(getEnv().APP_URL);
  return { rpID: url.hostname, origin: url.origin };
}

async function issueChallenge(challenge: string): Promise<void> {
  await db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, new Date()));
  const [row] = await db
    .insert(webauthnChallenges)
    .values({ challenge, expiresAt: new Date(Date.now() + TTL_MS) })
    .returning({ id: webauthnChallenges.id });
  (await cookies()).set(COOKIE, row!.id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: TTL_MS / 1000,
  });
}

/** Deleting is how it is read, so an answer cannot be sent twice. */
async function takeChallenge(): Promise<string | null> {
  const store = await cookies();
  const id = store.get(COOKIE)?.value;
  store.delete(COOKIE);
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db
    .delete(webauthnChallenges)
    .where(and(eq(webauthnChallenges.id, id), gt(webauthnChallenges.expiresAt, new Date())))
    .returning({ challenge: webauthnChallenges.challenge });
  return row?.challenge ?? null;
}

export function listPasskeys(userId: string) {
  return db
    .select({
      id: passkeys.id,
      name: passkeys.name,
      createdAt: passkeys.createdAt,
      lastUsedAt: passkeys.lastUsedAt,
    })
    .from(passkeys)
    .where(eq(passkeys.userId, userId))
    .orderBy(desc(passkeys.createdAt));
}

async function credentialsOf(userId: string) {
  const rows = await db.select().from(passkeys).where(eq(passkeys.userId, userId));
  return rows.map((row) => ({
    id: row.credentialId,
    transports: (row.transports ?? undefined) as AuthenticatorTransportFuture[] | undefined,
  }));
}

export async function registrationOptions(userId: string, email: string) {
  const existing = await credentialsOf(userId);
  if (existing.length >= MAX_PER_USER) return null;
  const options = await generateRegistrationOptions({
    rpName: 'Firefly Studio',
    rpID: relyingParty().rpID,
    userName: email,
    userID: new TextEncoder().encode(userId),
    attestationType: 'none',
    excludeCredentials: existing,
    // Discoverable and verified, so it can sign in on its own.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  await issueChallenge(options.challenge);
  return options;
}

export async function saveRegistration(
  userId: string,
  response: RegistrationResponseJSON,
  name: string,
): Promise<boolean> {
  const challenge = await takeChallenge();
  if (!challenge) return false;
  const { rpID, origin } = relyingParty();
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) return false;

  const { credential } = result.registrationInfo;
  const inserted = await db
    .insert(passkeys)
    .values({
      userId,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter,
      transports: credential.transports ?? null,
      name: name.trim().slice(0, 100) || 'Passkey',
    })
    .onConflictDoNothing()
    .returning({ id: passkeys.id });
  return inserted.length > 0;
}

/** With a user, only their keys are asked for; without, the browser offers any. */
export async function authenticationOptions(userId?: string) {
  const options = await generateAuthenticationOptions({
    rpID: relyingParty().rpID,
    userVerification: 'required',
    allowCredentials: userId ? await credentialsOf(userId) : undefined,
  });
  await issueChallenge(options.challenge);
  return options;
}

/** The owner of the key that signed, or null. */
export async function verifyPasskey(response: AuthenticationResponseJSON): Promise<string | null> {
  const challenge = await takeChallenge();
  if (!challenge || typeof response?.id !== 'string') return null;
  const [row] = await db
    .select()
    .from(passkeys)
    .where(eq(passkeys.credentialId, response.id))
    .limit(1);
  if (!row) return null;
  const { rpID, origin } = relyingParty();
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
    credential: {
      id: row.credentialId,
      publicKey: new Uint8Array(Buffer.from(row.publicKey, 'base64url')),
      counter: row.counter,
    },
  }).catch(() => null);
  if (!result?.verified) return null;
  await db
    .update(passkeys)
    .set({
      counter: result.authenticationInfo.newCounter,
      lastUsedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(passkeys.id, row.id));
  return row.userId;
}

export async function removePasskey(userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  const removed = await db
    .delete(passkeys)
    .where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)))
    .returning({ id: passkeys.id });
  return removed.length > 0;
}
