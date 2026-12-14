'use server';

import { requireActiveConnection } from './api';
import { callFirefly, FireflyRequestError } from './client';
import { requireSession } from '@/server/auth/session';
import { demoRefusal } from '@/server/auth/demo';
import { consumeRateLimit } from '@/server/auth/rate-limit';
import { recordAudit } from '@/server/audit';

export async function runFireflyCronAction(
  cliToken: string,
): Promise<{ error?: string; notice?: string }> {
  const refusal = await demoRefusal('dangerZone');
  if (refusal) return { error: refusal };
  const session = await requireSession();
  const token = cliToken.trim();
  // It goes into a path: letters and digits only.
  if (!/^[A-Za-z0-9]{16,128}$/.test(token)) return { error: 'That is not a command line token.' };
  const limit = await consumeRateLimit(`ffcron:${session.user.id}`, 3, 60_000);
  if (!limit.allowed) return { error: 'Wait a minute before running it again.' };

  const connection = await requireActiveConnection();
  try {
    await callFirefly({
      baseUrl: connection.baseUrl,
      token: connection.token,
      path: `/v1/cron/${token}`,
    });
  } catch (error) {
    return {
      error: error instanceof FireflyRequestError ? error.message : 'Firefly did not answer.',
    };
  }
  await recordAudit({ userId: session.user.id, action: 'firefly.cron_run' });
  return { notice: 'Firefly ran its scheduled jobs.' };
}
