'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '@/server/auth/session';
import { getDefaultConnection } from '@/server/connections';
import { demoRefusal } from '@/server/auth/demo';
import { FireflyRequestError } from '@/server/firefly/api';
import { disableWebhook, enableWebhook } from './webhooks';

export async function setWebhookAction(on: boolean): Promise<{ error?: string }> {
  const refusal = await demoRefusal('manageConnections');
  if (refusal) return { error: refusal };
  const session = await requireSession();
  const connection = await getDefaultConnection(session.user.id);
  if (!connection) return { error: 'Connect a Firefly instance first.' };
  try {
    await (on ? enableWebhook(connection.id) : disableWebhook(connection.id));
  } catch (error) {
    if (!(error instanceof FireflyRequestError)) throw error;
    return {
      error:
        error.code === 'not_found'
          ? 'Your Firefly III has webhooks switched off. An administrator can allow them under Administration → Settings in Firefly III.'
          : error.message,
    };
  }
  revalidatePath('/settings/notifications');
  return {};
}
