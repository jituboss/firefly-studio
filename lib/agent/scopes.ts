/**
 * What an agent token may do. A token carries a subset of these; every tool names the one it
 * needs (or none, for `me`). Pure: the Agents page, the dispatcher and the docs share one list.
 */

export const SCOPES = ['capture', 'entries', 'read', 'adjust'] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_INFO: Record<Scope, { label: string; description: string }> = {
  capture: {
    label: 'Record',
    description:
      'Add transactions: from text (bank messages, plain notes) or as structured entries.',
  },
  entries: {
    label: 'Correct its own entries',
    description:
      'Change or undo entries this agent created, for a limited time. Never anything it did not create.',
  },
  read: {
    label: 'Read',
    description:
      'List transactions, run reports, and read your account, category and budget names.',
  },
  adjust: {
    label: 'Balance corrections',
    description:
      'Propose and, after a second confirming call, book a correction to an account balance.',
  },
};

export interface AgentSettings {
  scopes: Scope[];
  /** Days after recording during which an entry can still be revised or undone. */
  windowDays: number;
  /** Entries above this amount need a confirming second call. null: no ceiling. */
  amountCeiling: string | null;
  /** Let `record` take casual text ("lunch 500 at Kimbap"). Off: bank-message text only. */
  plainNotes: boolean;
  /** Requests per minute for this token. */
  perMinute: number;
  /** The asset account an entry goes to when it does not name one. */
  defaultAccount: string | null;
  /** Tag put on everything this agent books. */
  sourceTag: string;
}

export const AGENT_DEFAULTS: AgentSettings = {
  scopes: ['capture'],
  windowDays: 7,
  amountCeiling: null,
  plainNotes: false,
  perMinute: 60,
  defaultAccount: null,
  sourceTag: 'agent',
};

export const MAX_WINDOW_DAYS = 90;
export const MAX_PER_MINUTE = 600;

export const isScope = (value: unknown): value is Scope =>
  typeof value === 'string' && (SCOPES as readonly string[]).includes(value);

const MONEY = /^\d{1,12}(\.\d{1,4})?$/;

/** Settings as stored (untrusted JSON) → settings with every field valid. */
export function agentSettingsOf(raw: Record<string, unknown> | null | undefined): AgentSettings {
  const s = raw ?? {};
  const scopes = Array.isArray(s.scopes)
    ? SCOPES.filter((scope) => (s.scopes as unknown[]).includes(scope))
    : AGENT_DEFAULTS.scopes;
  const windowDays =
    typeof s.windowDays === 'number' && Number.isFinite(s.windowDays)
      ? Math.min(MAX_WINDOW_DAYS, Math.max(0, Math.floor(s.windowDays)))
      : AGENT_DEFAULTS.windowDays;
  const perMinute =
    typeof s.perMinute === 'number' && Number.isFinite(s.perMinute)
      ? Math.min(MAX_PER_MINUTE, Math.max(1, Math.floor(s.perMinute)))
      : AGENT_DEFAULTS.perMinute;
  return {
    scopes: [...scopes],
    windowDays,
    amountCeiling:
      typeof s.amountCeiling === 'string' && MONEY.test(s.amountCeiling.trim())
        ? s.amountCeiling.trim()
        : null,
    plainNotes: s.plainNotes === true,
    perMinute,
    defaultAccount:
      typeof s.defaultAccount === 'string' && s.defaultAccount.trim()
        ? s.defaultAccount.trim().slice(0, 120)
        : null,
    sourceTag:
      typeof s.sourceTag === 'string' && s.sourceTag.trim()
        ? s.sourceTag.trim().slice(0, 40)
        : AGENT_DEFAULTS.sourceTag,
  };
}

export const hasScope = (settings: Pick<AgentSettings, 'scopes'>, scope: Scope | null): boolean =>
  scope === null || settings.scopes.includes(scope);

/** Is `at` still inside the window that started at `since`? Whole days, measured in elapsed time. */
export function withinWindow(since: Date, windowDays: number, at: Date = new Date()): boolean {
  return at.getTime() - since.getTime() <= windowDays * 86_400_000;
}
