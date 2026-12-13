/**
 * The one response shape every tool returns, over REST and over MCP.
 *
 * The server never asks a follow-up question. It says what happened and how sure it is, in a
 * sentence an agent can relay as it is (`message`), and the agent decides what to ask its user.
 */

export const STATUSES = [
  /** Written to Firefly. */
  'booked',
  /** Needs a person: booked but flagged (`entry` present), or not booked because it could not be settled (`reasons` say why). */
  'needs_review',
  /** Already recorded; nothing was added. */
  'duplicate',
  /** Accepted; still being worked on, or waiting for the other half of a two-message event. */
  'queued',
  /** Not done, and `error.code` says why. */
  'refused',
  /** A read or a dry run that worked. */
  'ok',
] as const;
export type EnvelopeStatus = (typeof STATUSES)[number];

export const ERROR_CODES = {
  unauthorized: 401,
  forbidden_scope: 403,
  source_paused: 403,
  demo_account: 403,
  not_found: 404,
  unknown_tool: 404,
  method_not_allowed: 405,
  window_expired: 409,
  already_undone: 409,
  reconciled: 409,
  idempotency_conflict: 409,
  in_progress: 409,
  draft_stale: 409,
  invalid_input: 422,
  unknown_account: 422,
  unknown_category: 422,
  unknown_budget: 422,
  unknown_payee: 422,
  not_a_transaction: 422,
  not_allowed: 422,
  multi_split: 422,
  confirm_token_invalid: 422,
  no_reconciliation_account: 422,
  payload_too_large: 413,
  rate_limited: 429,
  firefly_unreachable: 502,
  confirm_expired: 410,
  internal: 500,
} as const;
export type ErrorCode = keyof typeof ERROR_CODES;

/** A booked entry as an agent sees it. `id` is what `revise` and `undo` take. */
export interface EntrySummary {
  /** Stored only: the payee name as heard when it was booked to the fallback account. */
  heard?: string;
  type: string;
  amount: string;
  currency: string;
  date: string;
  description: string;
  source: string | null;
  destination: string | null;
  category: string | null;
  budget: string | null;
  tags: string[];
  foreign_amount?: string | null;
  foreign_currency?: string | null;
}

export interface EntryRef {
  id: string;
  /** Firefly's own id for the transaction. */
  firefly_id: string;
  summary: EntrySummary;
}

export interface Envelope {
  status: EnvelopeStatus;
  /** A human sentence that can be relayed verbatim. Stable in meaning within v1. */
  message: string;
  entry?: EntryRef;
  /** Why it was flagged, held or refused, one short line each. */
  reasons?: string[];
  /** This call's id. The owner finds it on the Agents page, with how Studio read it. */
  trace_id: string;
  requires_confirmation?: { what: string; why: string; confirm_token: string };
  error?: { code: ErrorCode };
  /** The result of a read, or what a dry run would have done. */
  data?: unknown;
  /** True when this is a stored answer to a repeated `Idempotency-Key`. */
  replayed?: boolean;
}

export type EnvelopeBody = Omit<Envelope, 'trace_id'> & { trace_id?: string };

export function refused(code: ErrorCode, message: string, reasons?: string[]): EnvelopeBody {
  return { status: 'refused', message, error: { code }, ...(reasons?.length ? { reasons } : {}) };
}

export const ok = (
  message: string,
  data?: unknown,
  extra: Partial<EnvelopeBody> = {},
): EnvelopeBody => ({
  status: 'ok',
  message,
  ...(data === undefined ? {} : { data }),
  ...extra,
});

/** HTTP status for an envelope: the error's own, 202 for queued, otherwise 200. */
export function httpStatusFor(envelope: Pick<Envelope, 'status' | 'error'>): number {
  if (envelope.error) return ERROR_CODES[envelope.error.code] ?? 400;
  return envelope.status === 'queued' ? 202 : 200;
}

/** Errors that say nothing about the request itself, so a retry with the same key should run again. */
export const TRANSIENT: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'rate_limited',
  'firefly_unreachable',
  'internal',
  'in_progress',
]);
