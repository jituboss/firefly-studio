import 'server-only';
import { and, count, eq, gt, inArray, isNull, lt, ne } from 'drizzle-orm';
import { db } from '@/server/db';
import { auditLog, mfaCredentials, mfaRecoveryCodes, users } from '@/server/db/schema';
import { describeDevice } from '@/lib/audit-labels';
import { notify } from './service';

/** Studio's own events, raised from the audit trail so every path is covered once. */

interface AuditEntry {
  id: string;
  userId?: string | null;
  action: string;
  ip?: string | null;
  userAgent?: string | null;
}

const DAY = 86_400_000;

/** A password or passkey sign-in, and one finished with a second factor. */
const SIGN_INS = ['auth.login', 'auth.signed_in'];

async function newSignIn(entry: AuditEntry & { userId: string }) {
  const history = await db
    .select({ ip: auditLog.ip, userAgent: auditLog.userAgent })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.userId, entry.userId),
        inArray(auditLog.action, SIGN_INS),
        ne(auditLog.id, entry.id),
        gt(auditLog.createdAt, new Date(Date.now() - 90 * DAY)),
        lt(auditLog.createdAt, new Date()),
      ),
    );
  // A first sign-in is not news; a device and address pair unseen in 90 days is.
  if (history.length === 0) return;
  const device = describeDevice(entry.userAgent ?? null);
  const known = history.some(
    (row) => row.ip === (entry.ip ?? null) && describeDevice(row.userAgent) === device,
  );
  if (known) return;
  await notify({
    userId: entry.userId,
    kind: 'security.new_sign_in',
    payload: { device, ip: entry.ip ?? '' },
    dedupeKey: `security.new_sign_in:${entry.id}`,
  });
}

async function recoveryCodes(userId: string) {
  const [factor] = await db
    .select({ id: mfaCredentials.id })
    .from(mfaCredentials)
    .where(eq(mfaCredentials.userId, userId))
    .limit(1);
  if (!factor) return;
  const [row] = await db
    .select({ value: count() })
    .from(mfaRecoveryCodes)
    .where(and(eq(mfaRecoveryCodes.userId, userId), isNull(mfaRecoveryCodes.usedAt)));
  const left = row?.value ?? 0;
  if (left > 2) return;
  await notify({
    userId,
    kind: 'security.recovery_codes_low',
    payload: { count: left },
    dedupeKey: `security.recovery_codes_low:${factor.id}:${left}`,
  });
}

export async function onAudit(entry: AuditEntry): Promise<void> {
  const { userId, action } = entry;
  if (!userId) return;
  const once = (kind: 'security.password_changed' | 'security.mfa_disabled') =>
    notify({ userId, kind, payload: {}, dedupeKey: `${kind}:${entry.id}` });

  if (SIGN_INS.includes(action)) {
    await newSignIn({ ...entry, userId });
    await recoveryCodes(userId);
  } else if (action === 'auth.password.changed' || action === 'auth.password_reset.completed') {
    await once('security.password_changed');
  } else if (action === 'auth.mfa.disabled') {
    await once('security.mfa_disabled');
  } else if (action === 'auth.signup') {
    const [signedUp] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId));
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.status, 'active'), ne(users.id, userId)));
    for (const admin of admins) {
      await notify({
        userId: admin.id,
        kind: 'admin.user_signed_up',
        payload: { email: signedUp?.email },
        dedupeKey: `admin.user_signed_up:${userId}`,
      });
    }
  }
}
