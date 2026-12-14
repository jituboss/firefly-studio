import 'server-only';
import { db } from '@/server/db';
import { auditLog } from '@/server/db/schema';
import { logger } from '@/lib/logger';

/** E2-09 — security trail. Never throws: a failed audit write must not break the request. */
export async function recordAudit(entry: {
  userId?: string | null;
  action: string;
  entity?: string;
  entityId?: string;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const [row] = await db
      .insert(auditLog)
      .values({
        userId: entry.userId ?? null,
        action: entry.action,
        entity: entry.entity ?? null,
        entityId: entry.entityId ?? null,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent ?? null,
        metadata: entry.metadata ?? null,
      })
      .returning({ id: auditLog.id });
    // Loaded on demand: the notification service is far heavier than this trail.
    const { onAudit } = await import('@/server/notifications/system');
    await onAudit({ ...entry, id: row!.id });
  } catch (error) {
    logger.error({ err: error, action: entry.action }, 'Failed to write audit log entry');
  }
}
