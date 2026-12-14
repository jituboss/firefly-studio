import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { agentEntries, ingestMessages } from '@/server/db/schema';
import { fireflyGet, fireflyWrite } from '@/server/firefly/api';
import type { Paged, Transaction } from '@/server/firefly/types';
import { tracked } from '@/server/transaction-history';
import { formatNumber } from '@/lib/money-format';
import { matchScheduled, MARK, type LedgerRow, type Pair } from '@/lib/recurring-match';
import { shiftDays } from '@/lib/notifications/rules';
import { logger } from '@/lib/logger';

/**
 * A recurring transaction and the SMS, agent, import or typed entry for the same
 * payment are one payment. The generated entry is the one that stays: Firefly
 * creates it again if it is removed, and it is the recurrence's own history.
 */

const read = <T>(path: string) => fireflyGet<T>(path, { noCache: true });

function rowsOf(groups: Transaction[]): LedgerRow[] {
  return groups.flatMap((group) => {
    const [split, ...more] = group.attributes.transactions;
    // A split transaction is never one scheduled payment.
    if (!split || more.length > 0) return [];
    return [
      {
        groupId: group.id,
        journalId: String(split.transaction_journal_id),
        type: split.type,
        date: split.date,
        amount: split.amount,
        currency: split.currency_code,
        description: split.description,
        sourceId: String(split.source_id ?? ''),
        sourceName: split.source_name ?? '',
        destinationId: String(split.destination_id ?? ''),
        destinationName: split.destination_name ?? '',
        recurrenceId: split.recurrence_id ? String(split.recurrence_id) : null,
        notes: split.notes ?? '',
        keep: split.reconciled || Boolean(split.has_attachments),
      },
    ];
  });
}

export interface Outcome {
  merged: Array<{ groupId: string; description: string; amount: string; currency: string }>;
  doubtful: Pair[];
}

/** Fold `actual` into `scheduled`. False when it has something worth keeping. */
async function merge(
  userId: string,
  { scheduled, actual }: Pair,
  groups: Map<string, Transaction>,
): Promise<boolean> {
  // Links between transactions would go with the removed one.
  const links = await read<{ data: unknown[] }>(
    `/v1/transaction-journals/${actual.journalId}/links`,
  );
  if (links.data.length > 0) return false;

  const real = groups.get(actual.groupId)!.attributes.transactions[0]!;
  const planned = groups.get(scheduled.groupId)!.attributes.transactions[0]!;
  const note = `Matched to the payment recorded on ${actual.date.slice(0, 10)}: “${actual.description}” (${actual.currency} ${formatNumber(actual.amount.replace(/^-/, ''))}). [matched:${actual.groupId}]`;

  await tracked(
    { userId, groupId: scheduled.groupId, action: 'edited', actor: 'recurring match' },
    () =>
      // Before the removal, so a failure in between loses nothing.
      fireflyWrite(`/v1/transactions/${encodeURIComponent(scheduled.groupId)}`, 'PUT', {
        apply_rules: false,
        fire_webhooks: false,
        transactions: [
          {
            transaction_journal_id: scheduled.journalId,
            date: real.date,
            description: real.description,
            source_id: real.source_id,
            destination_id: real.destination_id,
            category_name: real.category_name ?? planned.category_name ?? undefined,
            budget_id: real.budget_id ?? planned.budget_id ?? undefined,
            bill_id: real.bill_id ?? planned.bill_id ?? undefined,
            tags: [...new Set([...(planned.tags ?? []), ...(real.tags ?? [])])],
            external_id: real.external_id ?? undefined,
            notes: [planned.notes, note, real.notes].filter(Boolean).join('\n'),
          },
        ],
      }),
  );
  await remove(userId, actual.groupId, scheduled.groupId);
  return true;
}

async function remove(userId: string, groupId: string, survivor: string): Promise<void> {
  await fireflyWrite(`/v1/transactions/${encodeURIComponent(groupId)}`, 'DELETE');
  // Capture and agents remember what they booked; point them at what is left.
  await db
    .update(ingestMessages)
    .set({ fireflyGroupId: survivor })
    .where(and(eq(ingestMessages.userId, userId), eq(ingestMessages.fireflyGroupId, groupId)));
  await db
    .update(agentEntries)
    .set({ groupId: survivor })
    .where(and(eq(agentEntries.userId, userId), eq(agentEntries.groupId, groupId)));
}

/** Run inside `withConnection`. */
export async function reconcileScheduled(userId: string, today: string): Promise<Outcome> {
  const page = await read<Paged<Transaction>>(
    `/v1/transactions?start=${shiftDays(today, -14)}&end=${shiftDays(today, 1)}&limit=500`,
  );
  const rows = rowsOf(page.data);
  const groups = new Map(page.data.map((group) => [group.id, group]));
  const outcome: Outcome = { merged: [], doubtful: [] };
  if (!rows.some((row) => row.recurrenceId)) return outcome;

  // A removal that failed last time: the note already says which entry it was.
  for (const row of rows) {
    const left = row.recurrenceId ? row.notes.match(MARK)?.[1] : undefined;
    if (left && left !== row.groupId && rows.some((other) => other.groupId === left)) {
      await remove(userId, left, row.groupId);
    }
  }

  const { matched, doubtful } = matchScheduled(rows);
  outcome.doubtful = doubtful;
  for (const pair of matched) {
    try {
      if (await merge(userId, pair, groups)) {
        outcome.merged.push({
          groupId: pair.scheduled.groupId,
          description: pair.actual.description,
          amount: pair.actual.amount.replace(/^-/, ''),
          currency: pair.actual.currency,
        });
      } else outcome.doubtful.push(pair);
    } catch (error) {
      logger.warn(
        { err: error, groupId: pair.scheduled.groupId },
        'Could not match a scheduled payment',
      );
    }
  }
  return outcome;
}
