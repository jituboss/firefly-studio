import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { ingestMessages } from '@/server/db/schema';
import { resolveAccount } from '@/lib/ingest/pipeline';
import { interestOf, type Statement } from '@/lib/ingest/statement';
import type { CompiledMappings } from '@/lib/ingest/mappings';
import type { Candidate, Directory, Policy, TraceStep } from '@/lib/ingest/types';
import type { Ledger } from './firefly';

/** What a card statement comes to: something to book, nothing to add, or a question. */
export type StatementOutcome =
  | { kind: 'book'; candidate: Candidate; key: string; trace: TraceStep[] }
  | { kind: 'nothing'; reason: string; trace: TraceStep[] }
  | { kind: 'ask'; reason: string; partial: Partial<Candidate>; trace: TraceStep[] };

export async function planCardInterest(input: {
  userId: string;
  statement: Statement;
  text: string;
  /** The day the message arrived, in the owner's calendar. */
  date: string;
  mappings: CompiledMappings;
  directory: Directory;
  policy: Policy;
  ledger: Ledger;
}): Promise<StatementOutcome> {
  const { statement, policy, directory, date } = input;
  const trace: TraceStep[] = [];
  const note = (outcome: TraceStep['outcome'], label: string, detail?: string) =>
    trace.push({ stage: 'statement', outcome, label, ...(detail ? { detail } : {}) });
  const due = `${statement.currency} ${statement.total}`;
  note('pass', `Card statement: ${due} due`, statement.month ?? undefined);

  const ask = (reason: string): StatementOutcome => {
    note('fail', reason);
    return {
      kind: 'ask',
      reason,
      partial: { accountRef: statement.ref, currency: statement.currency },
      trace,
    };
  };

  // Without a card number, only a nickname written in the message can say which card it is.
  const find = (accounts: Directory) => {
    const hit = resolveAccount(
      statement.ref,
      statement.ref ? null : input.text,
      statement.currency,
      input.mappings,
      accounts,
    );
    return hit && (accounts.liability.has(hit.name) || accounts.card.has(hit.name)) ? hit : null;
  };
  // The account list is cached for a while, and the card may just have been added.
  const own = find(directory) ?? find((await input.ledger.directory(true)) ?? directory);
  if (!own) {
    return ask(
      `Which card is this statement for? Add ${statement.ref ?? 'a nickname for it'} under Capture → Rules.`,
    );
  }
  note('pass', `Card: ${own.name}`, `matched through ${own.via}`);

  const card = await input.ledger.accountOn(own.name, date);
  if (!card) return ask(`Could not read the balance of ${own.name}.`);
  if (card.owedToUs) {
    return ask(
      `${own.name} is set up in Firefly as money owed to you, not a debt of yours, so the gap cannot be worked out. Change the account’s direction first.`,
    );
  }
  if (card.currency && card.currency !== statement.currency) {
    return ask(
      `The statement is in ${statement.currency} but ${own.name} is kept in ${card.currency}.`,
    );
  }

  const amount = interestOf(statement.total, card.balance);
  if (!amount) {
    const reason = `${own.name}: ${due} due is not more than Firefly has on the card. Nothing to add.`;
    note('skip', reason);
    return { kind: 'nothing', reason, trace };
  }

  // Once per card per statement, however many times the message arrives.
  const key = `statement:${own.name}:${(statement.month ?? date.slice(0, 7)).toLowerCase()}`;
  const [already] = await db
    .select({ id: ingestMessages.id })
    .from(ingestMessages)
    .where(
      and(
        eq(ingestMessages.userId, input.userId),
        eq(ingestMessages.status, 'booked'),
        sql`${ingestMessages.candidate}->>'statementKey' = ${key}`,
      ),
    )
    .limit(1);
  if (already) {
    const reason = `Interest for this statement of ${own.name} is already booked.`;
    note('skip', reason);
    return { kind: 'nothing', reason, trace };
  }

  note('change', `Interest and charges: ${statement.currency} ${amount}`, 'flagged for review');
  return {
    kind: 'book',
    key,
    trace,
    candidate: {
      type: 'withdrawal',
      amount,
      currency: statement.currency,
      date,
      description: `${own.name} interest${statement.month ? ` for ${statement.month}` : ''}`,
      source: own.name,
      destination: policy.cardInterestPayee,
      category: policy.cardInterestCategory,
      budget: policy.cardInterestBudget,
      tags: [
        ...new Set(
          [policy.sourceTag, 'card-interest', policy.needsReviewTag].filter(
            (t): t is string => !!t,
          ),
        ),
      ],
      accountRef: statement.ref,
      balanceAfter: null,
      externalRef: null,
    },
  };
}
