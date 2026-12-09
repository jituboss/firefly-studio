import 'server-only';
import type { EntryRef, EnvelopeBody, ErrorCode } from '@/lib/agent/envelope';
import { matchDuplicate, type DuplicateHit, type LedgerRow } from '@/lib/agent/dedupe';
import type { ToolInput } from '@/lib/agent/tools';
import { toIso } from '@/lib/ingest/dates';
import type { Candidate } from '@/lib/ingest/types';
import type { AgentContext } from '../context';
import { accountAfter, ownAccountOf, type AccountAfter } from '../account-after';
import { ledgerRows, record } from './record';
import { done } from './shared';

/**
 * `record_many`: a batch of structured entries (the rows of a statement or a receipt).
 *
 * Every row goes through exactly the same pipeline, rules and gates as `record` — this only loops.
 * What is added is the existing-entry check against ONE snapshot of the ledger taken before anything
 * is booked, so a row is never judged a duplicate of a row of this same batch, and each existing
 * entry accounts for one row only (two identical payments are two rows when the ledger holds one).
 * A row that fails does not undo the rows that were booked; each row has its own answer.
 */

interface Row {
  index: number;
  status: string;
  message: string;
  entry?: EntryRef;
  reasons?: string[];
  requires_confirmation?: unknown;
  error_code?: ErrorCode;
}

export async function recordMany(ctx: AgentContext, input: ToolInput<'record_many'>) {
  const ledger = await ctx.ledger();
  const today = toIso(ctx.today());

  const snapshot = new Map<string, LedgerRow[]>();
  const claimed = new Set<string>();
  const dedupe = async (c: Candidate): Promise<DuplicateHit | null> => {
    let rows = snapshot.get(c.date);
    if (!rows) {
      rows = await ledgerRows(ledger, c.date);
      snapshot.set(c.date, rows);
    }
    const hit = matchDuplicate(
      rows,
      {
        amount: c.amount,
        description: c.description,
        source: c.source,
        destination: c.destination,
      },
      claimed,
    );
    if (hit) claimed.add(hit.row.id);
    return hit;
  };
  // Look at the ledger before the first row is booked.
  if (input.skip_existing) {
    for (const date of new Set(input.entries.map((e) => e.date ?? today))) {
      snapshot.set(date, await ledgerRows(ledger, date));
    }
  }

  const rows: Row[] = [];
  let stopped: string | null = null;
  for (const [index, entry] of input.entries.entries()) {
    if (stopped) {
      rows.push({
        index,
        status: 'refused',
        message: `Not attempted: ${stopped}`,
        error_code: 'firefly_unreachable',
      });
      continue;
    }
    try {
      const out = await record(
        ctx,
        {
          entry,
          dry_run: input.dry_run,
          allow_duplicate: !input.skip_existing,
        },
        { index, balance: false, ...(input.skip_existing ? { dedupe } : {}) },
      );
      const b = out.body;
      rows.push({
        index,
        status: b.status,
        message: b.message,
        ...(b.entry ? { entry: b.entry } : {}),
        ...(b.reasons?.length ? { reasons: b.reasons } : {}),
        ...(b.requires_confirmation ? { requires_confirmation: b.requires_confirmation } : {}),
        ...(b.error ? { error_code: b.error.code } : {}),
      });
    } catch (error) {
      // Firefly gave up on this row. What was booked before it stays booked; stop rather than hammer it.
      stopped = 'an earlier row failed because Firefly did not answer. Send these rows again.';
      rows.push({
        index,
        status: 'refused',
        message: `Not booked: Firefly did not answer (${error instanceof Error ? error.message.slice(0, 80) : 'error'}).`,
        error_code: 'firefly_unreachable',
      });
    }
  }

  const count = (pick: (r: Row) => boolean) => rows.filter(pick).length;
  const booked = count((r) => r.status === 'booked');
  const flagged = count((r) => r.status === 'needs_review' && !!r.entry);
  const skipped = count((r) => r.status === 'duplicate');
  const waiting = count((r) => r.status === 'needs_review' && !r.entry);
  const refused = count((r) => r.status === 'refused');
  const wouldBook = count((r) => r.status === 'ok');

  const parts = input.dry_run
    ? [
        `would book ${wouldBook}`,
        skipped ? `skip ${skipped} already booked` : '',
        waiting ? `${waiting} need review` : '',
        refused ? `${refused} would be refused` : '',
      ]
    : [
        `Booked ${booked + flagged}`,
        flagged ? `${flagged} of them flagged for review` : '',
        skipped ? `skipped ${skipped} already booked` : '',
        waiting ? `${waiting} need${waiting === 1 ? 's' : ''} review (not booked)` : '',
        refused ? `${refused} refused` : '',
      ];
  const message = `${input.dry_run ? 'Dry run: ' : ''}${parts.filter(Boolean).join(', ')}.`;

  // Where the touched accounts stand now, once each.
  const touched = new Set<string>();
  for (const r of rows) {
    const summary = r.entry?.summary;
    const own =
      summary && (r.status === 'booked' || r.status === 'needs_review')
        ? ownAccountOf(summary)
        : null;
    if (own) touched.add(own);
  }
  const accountsAfter: AccountAfter[] = [];
  if (!input.dry_run) {
    for (const name of [...touched].slice(0, 5)) {
      const after = await accountAfter(ctx, name);
      if (after) accountsAfter.push(after);
    }
  }

  const needsAttention = flagged + waiting + refused > 0;
  const body: EnvelopeBody = {
    status: input.dry_run
      ? 'ok'
      : needsAttention
        ? 'needs_review'
        : booked > 0
          ? 'booked'
          : 'duplicate',
    message,
    data: {
      counts: { booked, flagged, skipped, needs_review: waiting, refused },
      results: rows,
      ...(accountsAfter.length ? { accounts_after: accountsAfter } : {}),
    },
  };
  return done(body);
}
