import 'server-only';
import { isActiveAccount } from '@/server/auth/active';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMessages, users } from '@/server/db/schema';
import { consumeRateLimit } from '@/server/auth/rate-limit';
import { parseInbound } from '@/lib/ingest/body';
import { logger } from '@/lib/logger';
import { contentHash, storeMessage } from './messages';
import { processMessage, type ProcessResult } from './process';
import { findSourceByToken, touchSource } from './sources';

/**
 * The public side of Capture: a bearer token and a message in, a verdict out.
 *
 * Order matters. The message is STORED before anything is parsed, so a model outage, a Firefly
 * 5xx or a crash loses nothing — the sweeper picks it up. The response waits for the result only
 * as long as a phone's automation will (a Shortcut gives up after ~30 s); past that the message
 * carries on in the background and the answer is "queued".
 */

const PER_MINUTE = 120;
const WAIT_MS = 20_000;
const REPEAT_WINDOW_HOURS = 24;

export interface ReceiveResult {
  httpStatus: number;
  body: {
    success: boolean;
    message: string;
    status?: string;
    transaction_id?: string;
    parsed?: unknown;
  };
}

const unauthorised: ReceiveResult = {
  httpStatus: 401,
  body: { success: false, message: 'Unauthorized' },
};

export async function receive(input: {
  authorization: string | null;
  contentType: string;
  rawBody: string;
  /** The setup wizard's "send a test": read it fully, book nothing. */
  dryRun?: boolean;
}): Promise<ReceiveResult> {
  const token = /^Bearer\s+(.+)$/i.exec(input.authorization ?? '')?.[1]?.trim();
  if (!token) return unauthorised;
  const source = await findSourceByToken(token);
  if (!source) return unauthorised;

  // A shared demo account must never accept inbound messages, even if a source somehow exists
  // (an older seed, a hand-made row). The actions refuse to create one; this is the second lock.
  const [owner] = await db
    .select({ isDemo: users.isDemo })
    .from(users)
    .where(and(eq(users.id, source.userId), isActiveAccount))
    .limit(1);
  // Suspended or deleted: the same answer as a revoked token.
  if (!owner) return unauthorised;
  if (owner.isDemo) {
    return {
      httpStatus: 403,
      body: { success: false, message: 'Capture is switched off for the demo account.' },
    };
  }

  const limit = await consumeRateLimit(`capture:${source.id}`, PER_MINUTE, 60_000);
  if (!limit.allowed) {
    return { httpStatus: 429, body: { success: false, message: 'Too many messages. Slow down.' } };
  }

  const inbound = parseInbound(input.contentType, input.rawBody);
  if (!inbound)
    return { httpStatus: 400, body: { success: false, message: 'Empty or unreadable message.' } };

  await touchSource(source.id);

  // The same text again (a Shortcut that retried) is recorded and ignored, not booked twice.
  const [repeat] = input.dryRun
    ? [undefined]
    : await db
        .select({ id: ingestMessages.id })
        .from(ingestMessages)
        .where(
          and(
            eq(ingestMessages.sourceId, source.id),
            eq(ingestMessages.contentHash, contentHash(inbound.text)),
            sql`${ingestMessages.receivedAt} > now() - make_interval(hours => ${REPEAT_WINDOW_HOURS})`,
            sql`${ingestMessages.status} in ('booked', 'processing', 'received', 'duplicate')`,
          ),
        )
        .limit(1);

  const stored = await storeMessage({
    sourceId: source.id,
    userId: source.userId,
    text: inbound.text,
    sender: inbound.sender,
    ...(repeat ? { status: 'duplicate', reason: 'The same message was received again.' } : {}),
  });
  logger.info(
    { sourceId: source.id, messageId: stored.id, repeat: !!repeat },
    'Capture: message received',
  );

  if (repeat) {
    return {
      httpStatus: 200,
      body: { success: true, status: 'duplicate', message: 'Duplicate message skipped.' },
    };
  }

  const work = processMessage(stored.id, { dryRun: input.dryRun }).catch(
    (error: unknown): ProcessResult => {
      logger.error({ err: error, messageId: stored.id }, 'Capture: processing crashed');
      return { status: 'failed', message: 'Stored, but processing failed. It will be retried.' };
    },
  );
  const result = await Promise.race([
    work,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), WAIT_MS)),
  ]);

  if (!result) {
    return {
      httpStatus: 202,
      body: { success: true, status: 'queued', message: 'Received. Still being read.' },
    };
  }
  const ok = result.status !== 'failed';
  return {
    httpStatus: 200,
    body: {
      success: ok,
      status: result.status,
      message: result.message,
      ...(result.transactionId ? { transaction_id: result.transactionId } : {}),
      ...(result.candidate ? { parsed: result.candidate } : {}),
    },
  };
}
