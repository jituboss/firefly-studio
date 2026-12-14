import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { connectionWatermarks } from '@/server/db/schema';
import { open, seal } from '@/server/crypto';
import { sealContext } from '@/server/crypto/contexts';
import { fireflyWrite } from '@/server/firefly/api';
import { withConnection } from '@/server/firefly/connection-context';
import { loadConnection } from './ledger-sweep';
import { getEnv } from '@/lib/env';
import { validSignature } from '@/lib/webhook-signature';
import { logger } from '@/lib/logger';

/**
 * E27-26 — opt-in: Firefly calls us when a transaction changes, instead of us
 * finding out at the next five-minute sweep. The delivery only says "look";
 * nothing in its body is believed.
 */

async function row(connectionId: string) {
  const [found] = await db
    .select()
    .from(connectionWatermarks)
    .where(eq(connectionWatermarks.connectionId, connectionId))
    .limit(1);
  return found;
}

export async function webhookEnabled(connectionId: string): Promise<boolean> {
  return Boolean((await row(connectionId))?.webhookId);
}

export async function enableWebhook(connectionId: string): Promise<void> {
  const loaded = await loadConnection(connectionId);
  if (!loaded || (await webhookEnabled(connectionId))) return;
  const created = await withConnection(loaded.active, () =>
    // Firefly makes the secret itself and ignores any it is sent.
    fireflyWrite<{ data: { id: string; attributes: { secret: string } } }>('/v1/webhooks', 'POST', {
      title: 'Firefly Studio notifications',
      url: `${getEnv().APP_URL}/api/hooks/firefly/${connectionId}`,
      triggers: ['STORE_TRANSACTION'],
      responses: ['TRANSACTIONS'],
      deliveries: ['JSON'],
      active: true,
    }),
  );
  const sealed = seal(created.data.attributes.secret, sealContext.webhookSecret(connectionId));
  const columns = {
    webhookId: created.data.id,
    webhookSecretCiphertext: sealed.ciphertext,
    webhookSecretNonce: sealed.nonce,
    webhookSecretAuthTag: sealed.authTag,
    webhookKeyVersion: sealed.keyVersion,
  };
  await db
    .insert(connectionWatermarks)
    .values({ connectionId, ...columns })
    .onConflictDoUpdate({ target: connectionWatermarks.connectionId, set: columns });
}

export async function disableWebhook(connectionId: string): Promise<void> {
  const found = await row(connectionId);
  if (!found?.webhookId) return;
  const loaded = await loadConnection(connectionId);
  if (loaded) {
    // Firefly being away must not stop the person turning this off here.
    await withConnection(loaded.active, () =>
      fireflyWrite(`/v1/webhooks/${found.webhookId}`, 'DELETE'),
    ).catch((error: unknown) => logger.warn({ err: error, connectionId }, 'Webhook not deleted'));
  }
  await db
    .update(connectionWatermarks)
    .set({
      webhookId: null,
      webhookSecretCiphertext: null,
      webhookSecretNonce: null,
      webhookSecretAuthTag: null,
      webhookKeyVersion: null,
    })
    .where(eq(connectionWatermarks.connectionId, connectionId));
}

/** `null` when there is no such webhook; otherwise whether the signature holds. */
export async function checkDelivery(
  connectionId: string,
  header: string | null,
  body: string,
): Promise<boolean | null> {
  const found = await row(connectionId);
  if (!found?.webhookSecretCiphertext) return null;
  const secret = open(
    {
      ciphertext: found.webhookSecretCiphertext,
      nonce: found.webhookSecretNonce!,
      authTag: found.webhookSecretAuthTag!,
      keyVersion: found.webhookKeyVersion!,
    },
    sealContext.webhookSecret(connectionId),
  );
  return validSignature(header, body, secret, Math.floor(Date.now() / 1000));
}
