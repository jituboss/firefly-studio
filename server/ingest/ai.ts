import 'server-only';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMessages, userAiSettings } from '@/server/db/schema';
import { open, seal, tokenHint } from '@/server/crypto';
import { sealContext } from '@/server/crypto/contexts';
import { getEnv } from '@/lib/env';
import type { AiConfig, Provider } from './llm';

const context = sealContext.aiKey;

export interface PublicAiSettings {
  provider: Provider;
  baseUrl: string | null;
  model: string;
  keyHint: string | null;
  sendBalance: boolean;
  enabled: boolean;
  dailyLimit: number;
}

export async function getAiSettings(userId: string): Promise<PublicAiSettings | null> {
  const [row] = await db
    .select()
    .from(userAiSettings)
    .where(eq(userAiSettings.userId, userId))
    .limit(1);
  if (!row) return null;
  return {
    provider: row.provider as Provider,
    baseUrl: row.baseUrl,
    model: row.model,
    keyHint: row.keyHint,
    sendBalance: row.sendBalance,
    enabled: row.enabled,
    dailyLimit: row.dailyLimit,
  };
}

/** What the instance operator configured, if anything. */
export function instanceAi(): AiConfig | null {
  const env = getEnv();
  if (!env.CAPTURE_AI_PROVIDER || !env.CAPTURE_AI_MODEL) return null;
  return {
    provider: env.CAPTURE_AI_PROVIDER,
    baseUrl: env.CAPTURE_AI_BASE_URL ?? null,
    model: env.CAPTURE_AI_MODEL,
    apiKey: env.CAPTURE_AI_API_KEY ?? null,
    sendBalance: false,
  };
}

/** The model this user's messages are read with: their own, else the instance's, else none. */
export async function resolveAi(
  userId: string,
): Promise<{ config: AiConfig; origin: 'user' | 'instance'; dailyLimit: number } | null> {
  const [row] = await db
    .select()
    .from(userAiSettings)
    .where(eq(userAiSettings.userId, userId))
    .limit(1);
  if (row) {
    if (!row.enabled) return null;
    const apiKey =
      row.keyCiphertext && row.keyNonce && row.keyAuthTag
        ? open(
            {
              ciphertext: row.keyCiphertext,
              nonce: row.keyNonce,
              authTag: row.keyAuthTag,
              keyVersion: row.keyVersion,
            },
            context(userId),
          )
        : null;
    return {
      origin: 'user',
      dailyLimit: row.dailyLimit,
      config: {
        provider: row.provider as Provider,
        baseUrl: row.baseUrl,
        model: row.model,
        apiKey,
        sendBalance: row.sendBalance,
      },
    };
  }
  const instance = instanceAi();
  return instance ? { config: instance, origin: 'instance', dailyLimit: 200 } : null;
}

export async function saveAiSettings(
  userId: string,
  input: {
    provider: Provider;
    baseUrl: string | null;
    model: string;
    /** undefined = keep the stored key; '' = remove it */
    apiKey?: string;
    sendBalance: boolean;
    enabled: boolean;
    dailyLimit: number;
  },
): Promise<void> {
  const keyColumns =
    input.apiKey === undefined
      ? {}
      : input.apiKey === ''
        ? { keyCiphertext: null, keyNonce: null, keyAuthTag: null, keyHint: null }
        : (() => {
            const sealed = seal(input.apiKey, context(userId));
            return {
              keyCiphertext: sealed.ciphertext,
              keyNonce: sealed.nonce,
              keyAuthTag: sealed.authTag,
              keyVersion: sealed.keyVersion,
              keyHint: tokenHint(input.apiKey),
            };
          })();

  const values = {
    provider: input.provider,
    baseUrl: input.baseUrl,
    model: input.model,
    sendBalance: input.sendBalance,
    enabled: input.enabled,
    dailyLimit: input.dailyLimit,
    updatedAt: new Date(),
    ...keyColumns,
  };
  await db
    .insert(userAiSettings)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userAiSettings.userId, set: values });
}

export async function removeAiSettings(userId: string): Promise<void> {
  await db.delete(userAiSettings).where(eq(userAiSettings.userId, userId));
}

/** How many messages the model has read for this user in the last 24 hours. */
export async function modelCallsToday(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ingestMessages)
    .where(
      and(
        eq(ingestMessages.userId, userId),
        eq(ingestMessages.parser, 'model'),
        gte(ingestMessages.receivedAt, new Date(Date.now() - 24 * 3600 * 1000)),
      ),
    );
  return row?.n ?? 0;
}
