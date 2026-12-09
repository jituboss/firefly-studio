import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMessages } from '@/server/db/schema';
import { combineLegs, holdMs, otherRole, type Booking } from '@/lib/ingest/pairs';
import type { PackPair } from '@/lib/ingest/packs/types';
import type { Candidate, Directory, PairTag, Policy, TraceStep } from '@/lib/ingest/types';
import type { Ledger } from './firefly';

/**
 * The server half of pairs (`lib/ingest/pairs.ts` is the pure half).
 *
 * A half that arrives first is *held*: its message row keeps the fully-resolved candidate and the
 * pair tag, status `held`, and `nextAttemptAt` is the moment to stop waiting. When the other half
 * arrives it claims the held row with one conditional UPDATE (so two arrivals cannot both take
 * it), and books both. The sweeper books any half whose time ran out on its own.
 *
 * Nothing is waiting in memory: a restart in the middle changes nothing.
 */

export type PairDecision =
  /** Not paired — go on and book this message by itself. */
  | { kind: 'solo'; trace: TraceStep[] }
  /** Wait for the other half. */
  | { kind: 'hold'; until: Date; message: string; trace: TraceStep[] }
  /** The same half arrived twice. */
  | { kind: 'duplicate'; reason: string; trace: TraceStep[] }
  /** Both halves are booked. */
  | { kind: 'paired'; groupId: string; message: string; trace: TraceStep[] };

interface HeldRow {
  id: string;
  candidate: Candidate;
  receivedAt: Date;
}

const asCandidate = (value: unknown): Candidate => {
  const {
    pair: _pair,
    fingerprint: _fingerprint,
    ...rest
  } = (value ?? {}) as Record<string, unknown>;
  return rest as unknown as Candidate;
};

/** Held messages of this pair and role for the same source, newest first. */
async function held(
  userId: string,
  sourceId: string,
  tag: PairTag,
  role: string,
  exclude: string,
): Promise<HeldRow[]> {
  const rows = await db
    .select({
      id: ingestMessages.id,
      candidate: ingestMessages.candidate,
      receivedAt: ingestMessages.receivedAt,
    })
    .from(ingestMessages)
    .where(
      and(
        eq(ingestMessages.userId, userId),
        eq(ingestMessages.sourceId, sourceId),
        eq(ingestMessages.status, 'held'),
        sql`${ingestMessages.id} <> ${exclude}`,
        sql`${ingestMessages.candidate}->'pair'->>'id' = ${tag.id}`,
        sql`${ingestMessages.candidate}->'pair'->>'role' = ${role}`,
        sql`${ingestMessages.candidate}->'pair'->>'key' = ${tag.key}`,
      ),
    )
    .orderBy(desc(ingestMessages.receivedAt))
    .limit(5);
  return rows.map((r) => ({
    id: r.id,
    candidate: asCandidate(r.candidate),
    receivedAt: r.receivedAt,
  }));
}

/** Take a held row for ourselves. Only one caller can win. */
async function claim(id: string): Promise<boolean> {
  const taken = await db
    .update(ingestMessages)
    .set({ status: 'processing', updatedAt: new Date() })
    .where(and(eq(ingestMessages.id, id), eq(ingestMessages.status, 'held')))
    .returning({ id: ingestMessages.id });
  return taken.length > 0;
}

async function release(id: string): Promise<void> {
  await db
    .update(ingestMessages)
    .set({ status: 'held', updatedAt: new Date() })
    .where(and(eq(ingestMessages.id, id), eq(ingestMessages.status, 'processing')));
}

/** Book each transaction once. A retry after a half-finished attempt finds what already exists. */
async function book(
  ledger: Ledger,
  bookings: Booking[],
  opts: { applyRules: boolean; note: string },
): Promise<Map<string, string>> {
  const owned = new Map<string, string>();
  for (const booking of bookings) {
    let groupId: string | null = null;
    for (const part of booking.splits) {
      groupId = (await ledger.groupByExternalId(part.externalId)) ?? groupId;
    }
    if (!groupId) {
      groupId = (
        await ledger.createGroup(booking.splits, {
          applyRules: opts.applyRules,
          note: opts.note,
          title: booking.title,
        })
      ).groupId;
    }
    for (const owner of booking.owners) owned.set(owner, groupId);
  }
  return owned;
}

export async function decidePair(args: {
  messageId: string;
  userId: string;
  sourceId: string;
  candidate: Candidate;
  tag: PairTag;
  pair: PackPair;
  ledger: Ledger;
  policy: Policy;
  directory: Directory | null;
  note: string;
}): Promise<PairDecision> {
  const { messageId, userId, sourceId, candidate, tag, pair, ledger, policy, directory } = args;
  const other = otherRole(pair, tag.role);

  // The same half twice (the phone retried) must not wait for itself.
  const twins = await held(userId, sourceId, tag, tag.role, messageId);
  if (
    twins.some(
      (t) => t.candidate.amount === candidate.amount && t.candidate.date === candidate.date,
    )
  ) {
    return {
      kind: 'duplicate',
      reason: `The same ${tag.role} message is already waiting for its other half`,
      trace: [],
    };
  }

  // Is the other half already here?
  let partner: HeldRow | null = null;
  for (const row of await held(userId, sourceId, tag, other, messageId)) {
    if (await claim(row.id)) {
      partner = row;
      break;
    }
  }

  if (!partner) {
    const minutes = Math.max(1, Math.round(pair.windowSeconds / 60));
    return {
      kind: 'hold',
      until: new Date(Date.now() + holdMs(pair)),
      message: `Waiting for the ${other} half of “${pair.label}” — up to ${minutes} min, then it is booked on its own.`,
      trace: [
        {
          stage: 'pair',
          outcome: 'info',
          label: `Holding for the ${other} message`,
          detail: `“${pair.label}” arrives as two messages; booking waits up to ${minutes} min for both`,
        },
      ],
    };
  }

  const mine = { messageId, role: tag.role, candidate };
  const theirs = { messageId: partner.id, role: other, candidate: partner.candidate };
  const [first, second] = tag.role === pair.roles[0] ? [mine, theirs] : [theirs, mine];
  const combined = combineLegs(pair, first, second, { policy, directory });
  if (!combined.ok) {
    await release(partner.id);
    return {
      kind: 'solo',
      trace: [
        {
          stage: 'pair',
          outcome: 'info',
          label: 'Not combined — booked on its own',
          detail: combined.reason,
        },
      ],
    };
  }

  let owned: Map<string, string>;
  try {
    owned = await book(ledger, combined.bookings, {
      applyRules: policy.applyRules,
      note: args.note,
    });
  } catch (error) {
    await release(partner.id);
    throw error;
  }

  const trace: TraceStep[] = [
    ...combined.trace,
    {
      stage: 'pair',
      outcome: 'pass',
      label: `Matched with the ${other} message`,
      detail: combined.summary,
    },
  ];
  await db
    .update(ingestMessages)
    .set({
      status: 'booked',
      fireflyGroupId: owned.get(partner.id) ?? null,
      reason: `Booked together with the ${tag.role} message — ${combined.summary}`,
      error: null,
      processedAt: new Date(),
      nextAttemptAt: null,
      updatedAt: new Date(),
      trace: sql`coalesce(${ingestMessages.trace}, '[]'::jsonb) || ${JSON.stringify(trace)}::jsonb`,
    })
    .where(eq(ingestMessages.id, partner.id));

  return {
    kind: 'paired',
    groupId: owned.get(messageId) ?? [...owned.values()][0] ?? '',
    message: combined.summary,
    trace,
  };
}
