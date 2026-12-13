import 'server-only';
import { TZDate } from '@date-fns/tz';
import { toIso } from '@/lib/ingest/dates';
import { planCardInterest } from './card-interest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMessages, ingestSources, users, fireflyConnections } from '@/server/db/schema';
import { logger } from '@/lib/logger';
import { now } from '@/lib/date';
import { runPipeline } from '@/lib/ingest/pipeline';
import { formatMoney } from '@/lib/money';
import type { Candidate, MessageStatus, PipelineOutcome, TraceStep } from '@/lib/ingest/types';
import { modelCallsToday, resolveAi } from './ai';
import { Ledger, FireflyRequestError } from './firefly';
import { extractWithModel, ModelError } from './llm';
import { loadCompiledMappings } from './mappings';
import { openText } from './messages';
import { activePacks, findPair } from '@/lib/ingest/packs';
import { decidePair } from './pairing';
import { getDefaultConnection } from '@/server/connections';
import { packsOf, policyOf } from './sources';

/** What the source's active packs tell the model about their region's message formats. */
const hintsOf = (settings: Record<string, unknown>): string[] =>
  activePacks(packsOf(settings)).flatMap((p) => [...(p.promptHints ?? [])]);

/**
 * One stored message → one decision → (maybe) one Firefly transaction.
 *
 * Idempotent and re-entrant by design: the message row is the unit of work, `processing` is taken
 * with a single UPDATE so two workers cannot both book it, and every outcome — including "the
 * model was down" — is written back so the inbox can show it and the sweeper can retry it.
 */

export interface ProcessResult {
  status: MessageStatus;
  message: string;
  transactionId?: string;
  candidate?: Candidate;
  trace?: TraceStep[];
}

/** Minutes to wait before attempt n+1 after a transient failure. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 720];
const GENERIC_LINES = new Set([
  'bank debit',
  'bank credit',
  'debit transaction',
  'credit transaction',
  'debit',
  'credit',
]);

const fingerprint = (c: Candidate) =>
  [c.source, c.destination, c.amount, c.date].map((part) => (part ?? '').toLowerCase()).join('|');

export function describeCandidate(c: Candidate): string {
  const money = formatMoney(c.amount, { currency: c.currency });
  const who = c.type === 'deposit' ? c.source : c.destination;
  return `${c.type === 'deposit' ? 'Deposit' : c.type === 'transfer' ? 'Transfer' : 'Withdrawal'} ${money}${who ? ` — ${who}` : ''}`;
}

async function save(id: string, patch: Partial<typeof ingestMessages.$inferInsert>): Promise<void> {
  await db
    .update(ingestMessages)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(ingestMessages.id, id));
}

export async function processMessage(
  messageId: string,
  opts: {
    force?: boolean;
    override?: Partial<Candidate>;
    dryRun?: boolean;
    /** Book this message by itself even if it is half of a pair (its partner never came). */
    noPair?: boolean;
  } = {},
): Promise<ProcessResult> {
  // Claim it. A message already being processed, or already settled, is left alone.
  const claimable: MessageStatus[] = opts.force
    ? ['received', 'failed', 'needs_input', 'skipped', 'duplicate', 'held']
    : ['received', 'failed'];
  const claimed = await db
    .update(ingestMessages)
    .set({ status: 'processing', updatedAt: new Date() })
    .where(and(eq(ingestMessages.id, messageId), inArray(ingestMessages.status, claimable)))
    .returning();
  const message = claimed[0];
  if (!message) {
    const [current] = await db
      .select()
      .from(ingestMessages)
      .where(eq(ingestMessages.id, messageId))
      .limit(1);
    return { status: (current?.status as MessageStatus) ?? 'failed', message: 'Already handled.' };
  }

  const finish = async (
    status: MessageStatus,
    patch: Partial<typeof ingestMessages.$inferInsert>,
    result: Omit<ProcessResult, 'status'>,
  ): Promise<ProcessResult> => {
    await save(messageId, { status, processedAt: new Date(), nextAttemptAt: null, ...patch });
    return { status, ...result };
  };

  const [source] = await db
    .select()
    .from(ingestSources)
    .where(eq(ingestSources.id, message.sourceId))
    .limit(1);
  if (!source)
    return finish(
      'failed',
      { error: 'The source no longer exists.' },
      { message: 'The source no longer exists.' },
    );

  if (source.status === 'paused') {
    await save(messageId, { status: 'received' });
    return { status: 'received', message: 'This source is paused; the message is stored.' };
  }

  const text = openText(message);
  if (!text) {
    return finish(
      'failed',
      { error: 'The raw text was purged.' },
      { message: 'The raw text was purged, so it cannot be re-read.' },
    );
  }

  try {
    const [owner] = await db
      .select({ timezone: users.timezone })
      .from(users)
      .where(eq(users.id, source.userId))
      .limit(1);
    const [connection] = await db
      .select({ primaryCurrency: fireflyConnections.primaryCurrency })
      .from(fireflyConnections)
      .where(eq(fireflyConnections.id, source.connectionId))
      .limit(1);

    const ledger = await Ledger.open(source.userId, source.connectionId);
    if (!ledger) {
      return finish(
        'failed',
        { error: 'The Firefly connection is gone.' },
        { message: 'The Firefly connection is gone.' },
      );
    }

    const [mappings, directory, ai] = await Promise.all([
      loadCompiledMappings(source.userId),
      ledger.directory(),
      resolveAi(source.userId),
    ]);
    const policy = policyOf(source.settings);
    const local = now(owner?.timezone ?? 'UTC');
    const today = { y: local.getFullYear(), m: local.getMonth() + 1, d: local.getDate() };

    let modelAllowed = !!ai;
    if (ai && (await modelCallsToday(source.userId)) >= ai.dailyLimit) modelAllowed = false;

    let usedModel = false;
    const packs = activePacks(packsOf(source.settings));
    const outcome: PipelineOutcome = await runPipeline(text, {
      mappings,
      packs,
      policy,
      directory,
      today,
      primaryCurrency: connection?.primaryCurrency ?? 'USD',
      extract:
        ai && modelAllowed
          ? async (sms) => {
              usedModel = true;
              return extractWithModel(ai.config, sms, hintsOf(source.settings));
            }
          : undefined,
    });
    let { trace } = outcome;
    // A card statement is not a transaction, but it can show what the bank added since.
    let statementKey: string | null = null;
    let interest: Candidate | null = null;
    if (outcome.kind === 'skip' && outcome.statement) {
      if (!directory) {
        return retryLater(messageId, message.attempts, 'Firefly could not be reached.', trace);
      }
      const arrived = new TZDate(message.receivedAt, owner?.timezone ?? 'UTC');
      const plan = await planCardInterest({
        userId: source.userId,
        statement: outcome.statement,
        text,
        date: toIso({
          y: arrived.getFullYear(),
          m: arrived.getMonth() + 1,
          d: arrived.getDate(),
        }),
        mappings,
        directory,
        policy,
        ledger,
      });
      trace = [...trace, ...plan.trace];
      if (plan.kind === 'nothing') {
        return finish(
          'skipped',
          { skipCode: outcome.code, reason: plan.reason, trace },
          { message: plan.reason, trace },
        );
      }
      if (plan.kind === 'ask') {
        return finish(
          'needs_input',
          { reason: plan.reason, candidate: plan.partial as Record<string, unknown>, trace },
          { message: plan.reason, trace },
        );
      }
      interest = plan.candidate;
      statementKey = plan.key;
    }
    const parser =
      outcome.kind === 'candidate' || outcome.kind === 'needs_input' ? outcome.parser : null;
    const parserPatch = { parser: usedModel ? 'model' : parser };

    if (ai && !modelAllowed && outcome.kind === 'needs_input' && !outcome.parser) {
      trace = [
        ...trace,
        {
          stage: 'model',
          outcome: 'info',
          label: 'Daily model limit reached',
          detail: `${ai.dailyLimit} messages per day`,
        },
      ];
    }

    // With interest to book, the statement's "skip" does not apply.
    if (!interest) {
      switch (outcome.kind) {
        case 'skip':
          return finish(
            'skipped',
            { skipCode: outcome.code, reason: outcome.reason, trace, ...parserPatch },
            { message: `Ignored: ${outcome.reason}`, trace },
          );

        case 'needs_input':
          return finish(
            'needs_input',
            {
              reason: outcome.reason,
              candidate: outcome.partial as Record<string, unknown>,
              trace,
              ...parserPatch,
            },
            { message: outcome.reason, trace },
          );

        case 'failed':
          return retryLater(messageId, message.attempts, outcome.reason, trace, parserPatch);

        case 'candidate':
          break;
      }
    }

    const read = interest ?? (outcome.kind === 'candidate' ? outcome.candidate : null);
    if (!read) throw new Error('Nothing to book.');
    const pair = outcome.kind === 'candidate' ? outcome.pair : undefined;
    const candidate: Candidate = { ...read, ...(opts.override ?? {}) };
    const withFingerprint = {
      ...candidate,
      fingerprint: fingerprint(candidate),
      ...(statementKey ? { statementKey } : {}),
    } as Record<string, unknown>;

    // ── duplicates: the provider's own id, an identical booking a moment ago, the same entry in the ledger
    const externalId =
      statementKey ??
      (candidate.externalRef ? `trx:${candidate.externalRef}` : `capture:${messageId}`);
    const duplicate = async (why: string): Promise<ProcessResult> =>
      finish(
        'duplicate',
        {
          reason: why,
          candidate: withFingerprint,
          trace: [...trace, { stage: 'dedupe', outcome: 'skip', label: why }],
          ...parserPatch,
        },
        { message: `Duplicate skipped: ${describeCandidate(candidate)}`, candidate },
      );

    if (!opts.force) {
      if (candidate.externalRef && (await ledger.hasExternalId(externalId))) {
        return duplicate(`Provider reference ${candidate.externalRef} is already in your ledger`);
      }
      const recent = await db
        .select({ id: ingestMessages.id })
        .from(ingestMessages)
        .where(
          and(
            eq(ingestMessages.userId, source.userId),
            eq(ingestMessages.status, 'booked'),
            sql`${ingestMessages.processedAt} > now() - interval '2 hours'`,
            sql`${ingestMessages.candidate}->>'fingerprint' = ${fingerprint(candidate)}`,
          ),
        )
        .limit(1);
      if (recent.length > 0)
        return duplicate('Same payment was booked from another message in the last two hours');
      if (
        GENERIC_LINES.has(candidate.description.trim().toLowerCase()) &&
        (await ledger.sameAmountBooked(candidate.amount, candidate.date))
      ) {
        return duplicate('A payee-less bank line whose amount is already booked');
      }
      if (await ledger.findDuplicate(candidate))
        return duplicate('The same entry is already in your ledger');
    }

    if (source.status === 'dry_run' || opts.dryRun) {
      return finish(
        'skipped',
        {
          skipCode: 'dry_run',
          reason: 'Dry run — nothing was booked.',
          candidate: withFingerprint,
          trace,
          ...parserPatch,
        },
        { message: `Dry run: would book ${describeCandidate(candidate)}`, candidate, trace },
      );
    }

    // ── half of a pair: wait for the other half, or book both together
    const half = pair ? findPair(packs, pair.id) : null;
    const captureNote = [
      `Captured by Firefly Studio (${source.kind})`,
      candidate.externalRef && `ref ${candidate.externalRef}`,
    ]
      .filter(Boolean)
      .join(' · ');
    if (pair && half && !opts.noPair) {
      const decision = await decidePair({
        messageId,
        userId: source.userId,
        sourceId: source.id,
        candidate,
        tag: pair,
        pair: half,
        ledger,
        policy,
        directory,
        note: captureNote,
      });
      switch (decision.kind) {
        case 'hold':
          return finish(
            'held',
            {
              reason: decision.message,
              candidate: { ...withFingerprint, pair },
              trace: [...trace, ...decision.trace],
              nextAttemptAt: decision.until,
              error: null,
              ...parserPatch,
            },
            { message: decision.message, candidate, trace: [...trace, ...decision.trace] },
          );
        case 'duplicate':
          return duplicate(decision.reason);
        case 'paired':
          return finish(
            'booked',
            {
              fireflyGroupId: decision.groupId,
              candidate: withFingerprint,
              trace: [...trace, ...decision.trace],
              reason: `Booked together with its other half — ${decision.message}`,
              error: null,
              ...parserPatch,
            },
            {
              message: `Booked together: ${decision.message}`,
              transactionId: decision.groupId,
              candidate,
              trace: [...trace, ...decision.trace],
            },
          );
        case 'solo':
          trace = [...trace, ...decision.trace];
      }
    } else if (pair && half) {
      trace = [
        ...trace,
        {
          stage: 'pair',
          outcome: 'info',
          label: 'Booked on its own',
          detail: `The other half of “${half.label}” did not arrive`,
        },
      ];
    }

    // ── book it
    const booked = await ledger.create(candidate, {
      externalId,
      applyRules: policy.applyRules,
      note: captureNote,
    });
    logger.info({ messageId, groupId: booked.groupId, parser }, 'Capture: transaction created');
    return finish(
      'booked',
      {
        fireflyGroupId: booked.groupId,
        candidate: withFingerprint,
        trace,
        error: null,
        reason: null,
        ...parserPatch,
      },
      {
        message: `Transaction created: ${describeCandidate(candidate)}`,
        transactionId: booked.groupId,
        candidate,
        trace,
      },
    );
  } catch (error) {
    return failure(messageId, message.attempts, error);
  }
}

async function retryLater(
  id: string,
  attempts: number,
  reason: string,
  trace: TraceStep[],
  extra: Partial<typeof ingestMessages.$inferInsert> = {},
): Promise<ProcessResult> {
  const next = attempts + 1;
  const wait = BACKOFF_MINUTES[attempts];
  if (wait === undefined) {
    await save(id, {
      status: 'needs_input',
      reason: `${reason} Gave up after ${next} attempts.`,
      trace,
      attempts: next,
      processedAt: new Date(),
      ...extra,
    });
    return { status: 'needs_input', message: reason, trace };
  }
  await save(id, {
    status: 'failed',
    reason,
    error: reason,
    trace,
    attempts: next,
    nextAttemptAt: new Date(Date.now() + wait * 60_000),
    processedAt: new Date(),
    ...extra,
  });
  return { status: 'failed', message: `${reason} Will try again in ${wait} min.`, trace };
}

async function failure(id: string, attempts: number, error: unknown): Promise<ProcessResult> {
  // Transient: the model or Firefly was down. Anything else is a decision a person has to make.
  const transient =
    (error instanceof ModelError && error.retryable) ||
    (error instanceof FireflyRequestError &&
      (error.code === 'unreachable' || error.code === 'timeout' || error.code === 'server_error'));
  const reason =
    error instanceof FireflyRequestError || error instanceof ModelError
      ? error.message
      : 'Something unexpected went wrong.';
  if (!(error instanceof FireflyRequestError || error instanceof ModelError)) {
    logger.error({ err: error, messageId: id }, 'Capture: unexpected processing error');
  }
  if (transient) return retryLater(id, attempts, reason, []);
  await save(id, {
    status: 'failed',
    reason,
    error: reason,
    attempts: attempts + 1,
    nextAttemptAt: null,
    processedAt: new Date(),
  });
  return { status: 'failed', message: reason };
}

// ---------------------------------------------------------------------------------------------
// The same machinery, without a stored message: the playground and manual booking.
// ---------------------------------------------------------------------------------------------

export interface PlaygroundResult {
  outcome: PipelineOutcome;
  usedModel: boolean;
  modelConfigured: boolean;
  /** What the pipeline would have sent to the model, redacted — shown so users can see exactly what leaves. */
  modelNote: string | null;
}

/** Run the pipeline on pasted text against a source's own mappings and accounts. Books nothing. */
export async function playground(
  userId: string,
  sourceId: string,
  text: string,
  opts: { useModel: boolean },
): Promise<PlaygroundResult | null> {
  // With a source, read the way that source would. Without one (a new account, the shared demo),
  // read with the defaults: every pack, the standard policy, the user's default Firefly.
  let settings: Record<string, unknown> = {};
  let connectionId: string | null = null;
  if (sourceId) {
    const [source] = await db
      .select()
      .from(ingestSources)
      .where(and(eq(ingestSources.id, sourceId), eq(ingestSources.userId, userId)))
      .limit(1);
    if (!source) return null;
    settings = source.settings;
    connectionId = source.connectionId;
  } else {
    connectionId = (await getDefaultConnection(userId))?.id ?? null;
  }
  const [owner] = await db
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const [connection] = connectionId
    ? await db
        .select({ primaryCurrency: fireflyConnections.primaryCurrency })
        .from(fireflyConnections)
        .where(eq(fireflyConnections.id, connectionId))
        .limit(1)
    : [];
  const ledger = connectionId ? await Ledger.open(userId, connectionId) : null;
  const [mappings, directory, ai] = await Promise.all([
    loadCompiledMappings(userId),
    ledger?.directory() ?? Promise.resolve(null),
    resolveAi(userId),
  ]);
  const local = now(owner?.timezone ?? 'UTC');
  let usedModel = false;
  const outcome = await runPipeline(text, {
    mappings,
    policy: policyOf(settings),
    packs: activePacks(packsOf(settings)),
    directory,
    today: { y: local.getFullYear(), m: local.getMonth() + 1, d: local.getDate() },
    primaryCurrency: connection?.primaryCurrency ?? 'USD',
    extract:
      ai && opts.useModel
        ? async (sms) => {
            usedModel = true;
            return extractWithModel(ai.config, sms, hintsOf(settings));
          }
        : undefined,
  });
  return {
    outcome,
    usedModel,
    modelConfigured: !!ai,
    modelNote: ai ? `${ai.config.provider} · ${ai.config.model}` : null,
  };
}

/** A person's own answer for a message the pipeline could not settle: book exactly this. */
export async function bookManual(
  userId: string,
  messageId: string,
  candidate: Candidate,
): Promise<ProcessResult> {
  const [row] = await db
    .select({ m: ingestMessages, source: ingestSources })
    .from(ingestMessages)
    .innerJoin(ingestSources, eq(ingestSources.id, ingestMessages.sourceId))
    .where(and(eq(ingestMessages.id, messageId), eq(ingestMessages.userId, userId)))
    .limit(1);
  if (!row) return { status: 'failed', message: 'That message no longer exists.' };
  if (row.m.status === 'booked') return { status: 'booked', message: 'Already booked.' };

  const ledger = await Ledger.open(userId, row.source.connectionId);
  if (!ledger) return { status: 'failed', message: 'The Firefly connection is gone.' };
  try {
    const booked = await ledger.create(candidate, {
      externalId: `capture:${messageId}`,
      applyRules: policyOf(row.source.settings).applyRules,
      note: `Captured by Firefly Studio (${row.source.kind}) · booked by hand`,
    });
    await save(messageId, {
      status: 'booked',
      fireflyGroupId: booked.groupId,
      candidate: { ...candidate, fingerprint: fingerprint(candidate) } as Record<string, unknown>,
      reason: 'Booked by hand',
      error: null,
      processedAt: new Date(),
      nextAttemptAt: null,
    });
    return {
      status: 'booked',
      message: `Transaction created: ${describeCandidate(candidate)}`,
      transactionId: booked.groupId,
      candidate,
    };
  } catch (error) {
    const reason =
      error instanceof FireflyRequestError ? error.message : 'Firefly refused that transaction.';
    return { status: 'failed', message: reason };
  }
}
