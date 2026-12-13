import 'server-only';
import { loadCompiledMappings } from '@/server/ingest/mappings';
import { policyOf } from '@/server/ingest/sources';
import { runPipeline, resolveAccount } from '@/lib/ingest/pipeline';
import { activePacks } from '@/lib/ingest/packs';
import { Decimal } from '@/lib/money';
import { fromIso, daysBetween } from '@/lib/ingest/dates';
import type { Candidate, Extracted, TraceStep } from '@/lib/ingest/types';
import { ok, refused, type EnvelopeBody } from '@/lib/agent/envelope';
import { bindNoteAccount, parseNote } from '@/lib/agent/notes';
import { toRead, type StructuredEntry } from '@/lib/agent/structured';
import { describe, summaryOf } from '@/lib/agent/summary';
import type { ToolInput } from '@/lib/agent/tools';
import { heardIn } from '@/lib/history/learning';
import { matchDuplicate, type DuplicateHit, type LedgerRow } from '@/lib/agent/dedupe';
import type { AgentContext } from '../context';
import { accountAfter, ownAccountOf } from '../account-after';
import { createDraft, spendDraft } from '../drafts';
import { findEntryByGroup, rememberEntry } from '../entries';
import { done, entryRef } from './shared';

/**
 * `record`: one entry in, one verdict out.
 *
 * It runs Capture's own pipeline with the owner's own rules and mappings (account maps, rules,
 * payee aliases, category and budget maps, ignores). An agent reads that configuration; it can
 * never change it. A structured entry or a plain note skips *reading* the text — nothing after it.
 */

const REVIEW_STAGES = new Set(['change', 'fail']);

const reasonsOf = (trace: TraceStep[]): string[] =>
  trace
    .filter((t) => REVIEW_STAGES.has(t.outcome) && t.stage !== 'date')
    .map((t) => (t.detail ? `${t.label} — ${t.detail}` : t.label))
    .slice(0, 6);

function plainReason(reason: string): string {
  return reason.startsWith('No template reads this message')
    ? 'Studio could not read that text as a transaction. Send a structured `entry` instead, or ask the owner to switch on plain notes for this agent.'
    : reason;
}

export interface RecordOptions {
  /** The row's position in a batch: keeps each booking's external id distinct. */
  index?: number;
  /** The caller's own id for the entry, stored as the Firefly external id. */
  externalId?: string;
  /** Replaces the ledger look-up for an existing entry (a batch matches against one snapshot). */
  dedupe?: (candidate: Candidate) => Promise<DuplicateHit | null>;
  /** Add `data.account_after`. Default true. */
  balance?: boolean;
}

export async function record(
  ctx: AgentContext,
  input: ToolInput<'record'>,
  opts: RecordOptions = {},
) {
  const ledger = await ctx.ledger();

  if (input.confirm_token) {
    const spent = await spendDraft(ctx.sourceId, 'record', input.confirm_token);
    if (!spent.ok) {
      return done(
        spent.reason === 'expired'
          ? refused('confirm_expired', 'That confirmation has expired. Send the entry again.')
          : refused(
              'confirm_token_invalid',
              'That confirm_token is not valid, or was already used.',
            ),
      );
    }
    const candidate = spent.payload.candidate as unknown as Candidate;
    const kept =
      typeof spent.payload.externalId === 'string' ? spent.payload.externalId : undefined;
    return book(ctx, candidate, [], [], { ...opts, externalId: kept });
  }

  if (!!input.text === !!input.entry) {
    return done(refused('invalid_input', 'Send exactly one of `text` or `entry`.'));
  }

  const entry: StructuredEntry | null = input.entry ?? null;
  const text = (entry ? toRead(entry).body : input.text!) as string;

  const today = ctx.today();
  if (entry?.date) {
    const stated = fromIso(entry.date);
    const age = stated ? daysBetween(today, stated) : null;
    if (!stated || age === null || age < -1 || age > 366 * 5) {
      return done(
        refused(
          'invalid_input',
          `The date ${entry.date} is not usable: it must be a real day, not in the future, and within five years.`,
        ),
      );
    }
  }

  const [firstDirectory, mappings, connection] = await Promise.all([
    ledger.directory(),
    loadCompiledMappings(ctx.userId),
    ctx.connection(),
  ]);
  let directory = firstDirectory;

  const policy = policyOf({
    defaultAccount: ctx.settings.defaultAccount,
    sourceTag: ctx.settings.sourceTag,
  });
  const primaryCurrency = connection.primaryCurrency;

  const lookupOwn = async (name: string, currency: string) => {
    const find = () => resolveAccount(null, name, currency, mappings, directory);
    let known = find();
    if (!known) {
      // The names are cached for a few minutes; an account made a moment ago is not in them yet.
      directory = await ledger.directory(true);
      known = find();
    }
    return known;
  };
  const ownerAccounts = (): ReadonlySet<string> =>
    new Set([...(directory?.asset ?? []), ...(directory?.liability ?? [])]);

  if (entry?.account) {
    const known = await lookupOwn(entry.account, entry.currency ?? primaryCurrency);
    if (!known) {
      return done(
        refused(
          'unknown_account',
          `“${entry.account}” is not one of the owner’s accounts. Use a name from \`vocabulary\`, or leave \`account\` out to use the agent’s default.`,
        ),
      );
    }
  }

  // A transfer names two of the owner's accounts. The receiving one is looked up exactly like the
  // sending one, and is never swapped for the source or a default.
  if (entry?.type === 'transfer') {
    if (!entry.payee) {
      return done(
        refused('invalid_input', 'A transfer needs `payee`: the account the money goes to.'),
      );
    }
    const target = await lookupOwn(entry.payee, entry.currency ?? primaryCurrency);
    if (!target || (directory && !ownerAccounts().has(target.name))) {
      return done(
        refused(
          'unknown_account',
          `“${entry.payee}” is not one of the owner’s accounts, so a transfer cannot go there. Use a name from \`vocabulary\`.`,
        ),
      );
    }
  }

  let preRead: {
    read: Extracted;
    body: string;
    budget: string | null;
    parser: string;
  } | null = null;
  if (entry) {
    preRead = { ...toRead(entry), parser: 'agent:entry' };
  } else if (ctx.settings.plainNotes) {
    const note = parseNote(text, today);
    if (note) {
      const currency = note.read.currency ?? primaryCurrency;
      // Words that name an account are used when they resolve, and are never dropped when they
      // look like an account but do not: booking to the default one would be a silent guess.
      const isOwn = (name: string) => !!resolveAccount(null, name, currency, mappings, directory);
      let bound = bindNoteAccount(note, isOwn);
      if (bound.unresolved) {
        directory = await ledger.directory(true);
        bound = bindNoteAccount(note, isOwn);
      }
      const { unresolved } = bound;
      note.read = bound.read;
      if (unresolved) {
        const reason = `“${unresolved}” looks like an account, but it is not one of the owner’s accounts or nicknames.`;
        return done({
          status: 'needs_review',
          message: `Nothing was booked. ${reason} Name one of their accounts (see \`vocabulary\`), or send a structured \`entry\`.`,
          reasons: [reason],
        });
      }
      preRead = { read: note.read, body: note.body, budget: null, parser: 'agent:note' };
    }
  }

  // The names are cached for a few minutes. A payee that is not in them may simply be new in
  // Firefly: look once more before sending the entry to the fallback account.
  const named = preRead?.read.counterparty;
  if (directory && named && preRead!.read.type !== 'transfer') {
    const known = new Set(
      [directory.expense, directory.revenue, directory.liability, directory.asset].flatMap((set) =>
        [...set].map((n) => n.toLowerCase()),
      ),
    );
    if (!known.has(named.trim().toLowerCase()))
      directory = (await ledger.directory(true)) ?? directory;
  }

  const outcome = await runPipeline(text, {
    mappings,
    packs: activePacks(undefined),
    policy,
    directory,
    today,
    primaryCurrency,
    preRead: preRead ?? undefined,
  });

  switch (outcome.kind) {
    case 'skip':
      return done(
        refused('not_a_transaction', `Not recorded: ${outcome.reason}`, [outcome.reason]),
        outcome.trace,
      );
    case 'failed':
      return done(refused('invalid_input', `Not recorded: ${outcome.reason}`), outcome.trace);
    case 'needs_input': {
      const reason = plainReason(outcome.reason);
      return done(
        {
          status: 'needs_review',
          message: `Nothing was booked. ${reason}${
            policy.defaultAccount
              ? ''
              : ' (This agent has no default account; pass `account`, or ask the owner to set one.)'
          }`,
          reasons: [reason, ...reasonsOf(outcome.trace)].slice(0, 6),
        },
        outcome.trace,
      );
    }
    case 'candidate':
      break;
  }

  const candidate = outcome.candidate;
  const trace = outcome.trace;
  const notes: string[] = [];
  if (entry?.type === 'transfer' && candidate.type === 'deposit') {
    notes.push(
      `Booked as a deposit into ${candidate.destination}, not a transfer: money moving from the card ${candidate.source} into an asset account is a card cash advance / top-up.`,
    );
  }
  if (entry?.category && candidate.category?.toLowerCase() !== entry.category.toLowerCase()) {
    notes.push(
      candidate.category
        ? `Category is “${candidate.category}”, not “${entry.category}”: the owner’s rules for this payee decide it.`
        : `Category “${entry.category}” is not one of the owner’s categories, so none was set.`,
    );
  }
  if (entry?.budget && candidate.budget?.toLowerCase() !== entry.budget.toLowerCase()) {
    notes.push(
      `Budget “${entry.budget}” was not used: it does not exist, so the category’s budget applies.`,
    );
  }

  // Duplicates: the same entry already in the ledger (unless told it is intended).
  if (!input.allow_duplicate) {
    let hit: DuplicateHit | null = null;
    let sameRef = false;
    let sameId = false;
    // The id the entry came with is the strongest evidence there is: check it before guessing.
    if (entry?.external_id && (await ledger.hasExternalId(entry.external_id))) {
      sameId = true;
    } else if (
      candidate.externalRef &&
      (await ledger.hasExternalId(`trx:${candidate.externalRef}`))
    ) {
      sameRef = true;
    } else if (opts.dedupe) {
      hit = await opts.dedupe(candidate);
    } else {
      hit = matchDuplicate(await ledgerRows(ledger, candidate.date), {
        amount: candidate.amount,
        description: candidate.description,
        source: candidate.source,
        destination: candidate.destination,
      });
    }
    if (sameId || sameRef || hit) {
      return done(
        {
          status: 'duplicate',
          message: `Not booked again: ${describe(candidate)} is already in the ledger. Send \`allow_duplicate: true\` if it is a separate payment.`,
          reasons: [
            sameId
              ? `An entry with external_id “${entry!.external_id}” is already booked.`
              : sameRef
                ? 'The same provider reference is already booked.'
                : `Matches an entry already booked: ${hit!.why}.`,
          ],
        },
        trace,
      );
    }
  }

  const ceiling = ctx.settings.amountCeiling;
  const over = !!ceiling && new Decimal(candidate.amount).gt(new Decimal(ceiling));

  if (input.dry_run) {
    return done(
      ok(
        `Dry run: would book ${describe(candidate)}${over ? ', after a confirming call (above this agent’s ceiling)' : ''}. Nothing was booked.`,
        {
          would_book: summaryOf(candidate),
          needs_confirmation: over,
          review: candidate.tags.includes(policy.needsReviewTag),
        },
        { reasons: [...notes, ...reasonsOf(trace)].slice(0, 6) },
      ),
      trace,
    );
  }

  if (over) {
    const token = await createDraft({
      userId: ctx.userId,
      sourceId: ctx.sourceId,
      kind: 'record',
      payload: {
        candidate,
        ...(entry?.external_id ? { externalId: entry.external_id } : {}),
      } as unknown as Record<string, unknown>,
    });
    return done(
      {
        status: 'needs_review',
        message: `Not booked yet: ${describe(candidate)} is above this agent’s limit of ${ceiling}. Ask your user, then call record again with the confirm_token.`,
        requires_confirmation: {
          what: describe(candidate),
          why: `Above the ${ceiling} limit the owner set for this agent.`,
          confirm_token: token,
        },
      },
      trace,
    );
  }

  return book(ctx, candidate, notes, trace, { ...opts, externalId: entry?.external_id });
}

async function book(
  ctx: AgentContext,
  candidate: Candidate,
  notes: string[],
  trace: TraceStep[],
  opts: RecordOptions = {},
): Promise<ReturnType<typeof done>> {
  const ledger = await ctx.ledger();
  const policy = policyOf({ sourceTag: ctx.settings.sourceTag });
  const booked = await ledger.create(candidate, {
    externalId:
      opts.externalId ?? `agent:${ctx.callId}${opts.index === undefined ? '' : `:${opts.index}`}`,
    applyRules: policy.applyRules,
    note: `Recorded by the agent “${ctx.label}” via Firefly Studio`,
  });
  await rememberEntry({
    userId: ctx.userId,
    sourceId: ctx.sourceId,
    callId: ctx.callId,
    groupId: booked.groupId,
    candidate,
    heard: heardIn(trace),
  });
  const row = await findEntryByGroup(ctx.sourceId, booked.groupId);
  const flagged = candidate.tags.includes(policy.needsReviewTag);
  const after =
    opts.balance === false
      ? null
      : await accountAfter(
          ctx,
          ownAccountOf({
            type: candidate.type,
            source: candidate.source,
            destination: candidate.destination,
          }),
        );
  const body: EnvelopeBody = {
    status: flagged ? 'needs_review' : 'booked',
    message: flagged
      ? `Booked ${describe(candidate)}, but flagged for the owner to review.`
      : `Booked ${describe(candidate)}.`,
    ...(row ? { entry: entryRef(row, summaryOf(candidate)) } : {}),
    ...(flagged || notes.length ? { reasons: [...notes, ...reasonsOf(trace)].slice(0, 6) } : {}),
    ...(after ? { data: { account_after: after } } : {}),
  };
  return done(body, trace);
}

/** What is booked on a day, as the duplicate matcher reads it. */
export async function ledgerRows(
  ledger: Awaited<ReturnType<AgentContext['ledger']>>,
  date: string,
): Promise<LedgerRow[]> {
  return (await ledger.rowsOn(date)).map((row, i) => ({
    id: row.transaction_journal_id ?? `${date}#${i}`,
    amount: row.amount,
    description: row.description,
    source_name: row.source_name,
    destination_name: row.destination_name,
  }));
}
