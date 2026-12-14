import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/server/db';
import {
  emailTokens,
  fireflyConnections,
  managedFireflyUsers,
  mfaCredentials,
  mfaRecoveryCodes,
  notificationPreferences,
  notifications,
  passkeys,
  pushDevices,
  savedReports,
  userAiSettings,
} from '@/server/db/schema';

/**
 * Account deletion keeps a tombstone user row (audit entries point at it), so
 * nothing cascades from it. Everything that is a credential goes explicitly.
 * Deleting the connections takes their Capture sources, agents, imports and
 * history with them through their own foreign keys.
 */
export async function eraseAccountSecrets(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    for (const table of [
      fireflyConnections,
      managedFireflyUsers,
      mfaCredentials,
      mfaRecoveryCodes,
      userAiSettings,
      emailTokens,
      // Deliveries go with their notifications; scheduled reports must stop firing.
      notifications,
      notificationPreferences,
      pushDevices,
      savedReports,
      passkeys,
    ]) {
      await tx.delete(table).where(eq(table.userId, userId));
    }
  });
}
