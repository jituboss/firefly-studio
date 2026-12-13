/**
 * Capture — the shared vocabulary of the ingest pipeline (docs/CAPTURE.md).
 *
 * Everything under `lib/ingest/` is pure: no database, no network, no clock it did not
 * receive. The server layer (`server/ingest/`) feeds it a message and a snapshot of the
 * user's configuration, and acts on what comes back. That is what makes the pipeline
 * testable against real SMS, and what lets the playground run it without booking anything.
 */

import type { Statement } from './statement';
export type TxType = 'withdrawal' | 'deposit' | 'transfer';

/** One transaction the pipeline wants to book. Money is a string, as everywhere else. */
export interface Candidate {
  type: TxType;
  /** Plain decimal string with two places: "1234.50". */
  amount: string;
  currency: string;
  /** YYYY-MM-DD, in the user's calendar. */
  date: string;
  description: string;
  source: string | null;
  destination: string | null;
  category: string | null;
  budget: string | null;
  tags: string[];
  /** Card / account reference exactly as the message wrote it ("423800**1167"). */
  accountRef: string | null;
  balanceAfter: string | null;
  /** Provider's own transaction id when the message carries one (a wallet's TrxID). */
  externalRef: string | null;
  /** What the other side of a cross-currency payment received, when it is known. */
  foreignAmount?: string | null;
  foreignCurrency?: string | null;
}

/** What a template or the model pulled out of the text, before any policy is applied. */
export type ExtractKind =
  /** A purchase on a card or wallet: money leaves the account for a merchant. */
  | 'purchase'
  /** A payment INTO a credit card: money leaves the user's bank for the card. */
  | 'card_payment'
  /** A debit on a bank account whose message names a reason ("as RTGS OUTWARD"). */
  | 'bank_debit'
  /** A credit on a bank account. */
  | 'bank_credit'
  /** A wallet payment, transfer or cash-in. */
  | 'wallet'
  /** A merchant refunding a card. */
  | 'refund';

export interface Extracted {
  kind?: ExtractKind | null;
  type?: TxType | null;
  amount?: string | null;
  currency?: string | null;
  date?: string | null;
  description?: string | null;
  /** The account the money left from / arrived in, as the message names it. */
  accountHint?: string | null;
  /** The other party: the merchant, the sender, the recipient. */
  counterparty?: string | null;
  category?: string | null;
  accountRef?: string | null;
  balanceAfter?: string | null;
  externalRef?: string | null;
  tags?: string[];
}

export type MappingKind =
  | 'account_ref'
  | 'rule'
  | 'payee_alias'
  | 'ignore'
  | 'category_budget'
  | 'category'
  | 'keyword'
  | 'travel';

/**
 * One row of the user's capture configuration (table `ingest_mappings`).
 *
 * `pattern` is what to look for; `value` is what to do. The shape of `value` depends on `kind`
 * and is validated by `lib/ingest/mappings.ts`, never trusted from the database as-is.
 */
export interface Mapping {
  id: string;
  kind: MappingKind;
  pattern: string;
  value: Record<string, unknown>;
  enabled: boolean;
}

export interface Policy {
  /** `review`: an unknown payee goes to the fallback account and is flagged. `create`: Firefly makes it. */
  unknownPayee: 'review' | 'create';
  fallbackPayee: string;
  unknownRevenue: string;
  /** Asset account used when a message does not say which of the user's accounts it concerns. */
  defaultAccount: string | null;
  needsReviewTag: string;
  /** Tag put on every transaction this source books (the old webhook used "AI"). */
  sourceTag: string | null;
  /** Let Firefly's own rules run on the created transaction. */
  applyRules: boolean;
  /**
   * An asset account money passes through when a payment changes currency (one kept for
   * exchanged money). Empty: a cross-currency payment is booked as one transfer with a foreign amount.
   */
  bridgeAccount: string | null;
  /** Book what a card statement says is due beyond what Firefly has, as interest. */
  cardInterest: boolean;
  cardInterestPayee: string;
  cardInterestCategory: string | null;
  cardInterestBudget: string | null;
}

export const DEFAULT_POLICY: Policy = {
  unknownPayee: 'review',
  fallbackPayee: 'Fallback',
  unknownRevenue: 'Black Hole',
  defaultAccount: null,
  needsReviewTag: 'needs-review',
  sourceTag: 'sms',
  applyRules: true,
  bridgeAccount: null,
  cardInterest: false,
  cardInterestPayee: 'Card Interests',
  cardInterestCategory: 'Fees',
  cardInterestBudget: null,
};

/** Names of what already exists in the user's Firefly, so nothing is invented from message text. */
export interface Directory {
  asset: ReadonlySet<string>;
  expense: ReadonlySet<string>;
  revenue: ReadonlySet<string>;
  liability: ReadonlySet<string>;
  budget: ReadonlySet<string>;
  /** Categories that already exist, so a concept can be matched to one without inventing it. */
  category: ReadonlySet<string>;
  /** Asset accounts Firefly itself marks as credit cards. */
  card: ReadonlySet<string>;
}

export interface TraceStep {
  /** Stable id of the stage: filter, template, model, rule, accounts, payee, category, budget, policy. */
  stage: string;
  outcome: 'pass' | 'skip' | 'change' | 'info' | 'fail';
  label: string;
  detail?: string;
}

/**
 * A message that is one half of something a pack knows arrives as two (`PackPair`): which pair,
 * which half, and what ties the halves together.
 */
export interface PairTag {
  id: string;
  role: string;
  /** Both halves must agree on this (the account they concern, the currency being bought). */
  key: string;
}

export type PipelineOutcome =
  /** Not a transaction; `skipReason` says why. */
  | {
      kind: 'skip';
      reason: string;
      code: string;
      trace: TraceStep[];
      /** A card statement, when the source books interest from them. */
      statement?: Statement;
    }
  /** Ready to book (after duplicate checks, which need Firefly). */
  | {
      kind: 'candidate';
      candidate: Candidate;
      parser: string;
      trace: TraceStep[];
      pair?: PairTag;
    }
  /** A person has to decide something before this can be booked. */
  | {
      kind: 'needs_input';
      reason: string;
      partial: Partial<Candidate>;
      parser: string | null;
      trace: TraceStep[];
    }
  | { kind: 'failed'; reason: string; trace: TraceStep[] };

/** Status of a stored message (column `ingest_messages.status`). */
export const MESSAGE_STATUSES = [
  'received',
  'processing',
  'booked',
  'skipped',
  'duplicate',
  'needs_input',
  'failed',
  /** Read, and waiting for the other half of a pair before anything is booked. */
  'held',
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
