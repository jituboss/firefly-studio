import { ALERT_DEFAULTS, type AlertThresholds } from './alerts';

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

export interface AgentSettings extends AlertThresholds {
  scopes: Scope[];
  /** How `adjust` books a balance correction: Firefly's reconciliation account, or two fixed "plug" accounts. */
  adjustMode: 'reconcile' | 'plug';
  /** `plug` mode, balance should go up: a deposit from this revenue account. */
  adjustUpSource: string | null;
  /** `plug` mode, balance should go down: a withdrawal to this expense account. */
  adjustDownDestination: string | null;
  /** Category on a correction (never a budget). */
  adjustCategory: string;
  /** What each liability is (card, loan, …), with its credit limit and payment due day. By account name. */
  liabilities: Record<string, LiabilityProfile>;
  /** Categories that are not spending (for example the category a card payment is filed under). */
  paymentCategories: string[];
  /** Payees `subscriptions` should never report. */
  ignoredPayees: string[];
  /** Payees `alerts` should not report as unusual spending (catch-all accounts). */
  unusualExcludePayees: string[];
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
  ...ALERT_DEFAULTS,
  liabilities: {},
  paymentCategories: [],
  ignoredPayees: [],
  unusualExcludePayees: ['Fallback'],
  adjustMode: 'reconcile',
  adjustUpSource: null,
  adjustDownDestination: null,
  adjustCategory: 'Reconciliation',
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

const whole = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;

const amountOr = (value: unknown, fallback: string): string =>
  typeof value === 'string' && MONEY.test(value.trim()) ? value.trim() : fallback;

/** The alert thresholds, each clamped to something sensible; missing ones take the defaults. */
export function alertSettingsOf(s: Record<string, unknown>): AlertThresholds {
  return {
    billsDays: whole(s.billsDays, ALERT_DEFAULTS.billsDays, 0, 60),
    cardDays: whole(s.cardDays, ALERT_DEFAULTS.cardDays, 0, 60),
    budgetSpentPercent: whole(s.budgetSpentPercent, ALERT_DEFAULTS.budgetSpentPercent, 1, 100),
    budgetAheadPoints: whole(s.budgetAheadPoints, ALERT_DEFAULTS.budgetAheadPoints, 0, 100),
    unusualMultiple: whole(s.unusualMultiple, ALERT_DEFAULTS.unusualMultiple, 1, 100),
    unusualFloor: amountOr(s.unusualFloor, ALERT_DEFAULTS.unusualFloor),
    bigAmount: amountOr(s.bigAmount, ALERT_DEFAULTS.bigAmount),
  };
}

const AGENT_DEFAULTS_CATEGORY = 'Reconciliation';

const nameOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null;

export const LIABILITY_KINDS = ['card', 'loan', 'mortgage', 'other'] as const;
export type LiabilityKind = (typeof LIABILITY_KINDS)[number];

export interface LiabilityProfile {
  kind?: LiabilityKind;
  /** Credit limit, for a card. */
  limit?: string;
  /** Day of the month a payment is due. */
  dueDay?: number;
}

const isKind = (value: unknown): value is LiabilityKind =>
  typeof value === 'string' && (LIABILITY_KINDS as readonly string[]).includes(value);

function liabilitiesOf(raw: unknown, legacyDueDays: unknown): Record<string, LiabilityProfile> {
  const out: Record<string, LiabilityProfile> = {};
  if (raw && typeof raw === 'object') {
    for (const [name, value] of Object.entries(raw as Record<string, unknown>).slice(0, 60)) {
      const key = name.trim().slice(0, 120);
      if (!key || !value || typeof value !== 'object') continue;
      const v = value as Record<string, unknown>;
      const profile: LiabilityProfile = {};
      if (isKind(v.kind)) profile.kind = v.kind;
      if (typeof v.limit === 'string' && MONEY.test(v.limit.trim())) profile.limit = v.limit.trim();
      if (
        typeof v.dueDay === 'number' &&
        Number.isInteger(v.dueDay) &&
        v.dueDay >= 1 &&
        v.dueDay <= 31
      ) {
        profile.dueDay = v.dueDay;
      }
      out[key] = profile;
    }
  }
  // Settings saved before profiles existed: "Gold Card: 15" meant a card with a due day.
  if (legacyDueDays && typeof legacyDueDays === 'object') {
    for (const [name, day] of Object.entries(legacyDueDays as Record<string, unknown>).slice(
      0,
      50,
    )) {
      const key = name.trim().slice(0, 120);
      if (
        key &&
        !out[key] &&
        typeof day === 'number' &&
        Number.isInteger(day) &&
        day >= 1 &&
        day <= 31
      ) {
        out[key] = { kind: 'card', dueDay: day };
      }
    }
  }
  return out;
}

/**
 * One liability per line: `Gold Card: card, limit 500000, due 15`, `Home: mortgage`, or the older
 * `Gold Card: 15` (a card due on the 15th). Returns the line it could not read, if any.
 */
export function parseLiabilities(
  text: string,
): { ok: true; profiles: Record<string, LiabilityProfile> } | { ok: false; line: string } {
  const profiles: Record<string, LiabilityProfile> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const legacy = /^(.+?)\s*[:=\s]\s*(\d{1,2})$/.exec(line);
    if (
      legacy &&
      Number(legacy[2]) >= 1 &&
      Number(legacy[2]) <= 31 &&
      !/[:=]\s*[a-z]/i.test(line)
    ) {
      profiles[legacy[1]!.trim()] = { kind: 'card', dueDay: Number(legacy[2]) };
      continue;
    }
    const at = line.indexOf(':');
    if (at < 1) return { ok: false, line };
    const name = line.slice(0, at).trim();
    const profile: LiabilityProfile = {};
    for (const part of line
      .slice(at + 1)
      .replace(/(\d),(?=\d{3}\b)/g, '$1')
      .split(',')) {
      const word = part.trim().toLowerCase();
      if (!word) continue;
      const limit = /^limit\s+([\d.]+)$/.exec(word.replace(/,/g, ''));
      const due = /^due\s+(\d{1,2})$/.exec(word);
      if (isKind(word)) profile.kind = word;
      else if (limit && MONEY.test(limit[1]!)) profile.limit = limit[1]!;
      else if (due && Number(due[1]) >= 1 && Number(due[1]) <= 31) profile.dueDay = Number(due[1]);
      else return { ok: false, line };
    }
    if (!name) return { ok: false, line };
    profiles[name] = profile;
  }
  return { ok: true, profiles };
}

export const formatLiabilities = (profiles: Record<string, LiabilityProfile>): string =>
  Object.entries(profiles)
    .map(([name, p]) => {
      const bits = [
        p.kind,
        p.limit ? `limit ${p.limit}` : null,
        p.dueDay ? `due ${p.dueDay}` : null,
      ];
      return `${name}: ${bits.filter(Boolean).join(', ')}`;
    })
    .join('\n');

/** A list typed as one name per line. A comma is part of a name (“Acme, Inc.”). */
export function namesOf(raw: unknown): string[] {
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/\r?\n/) : [];
  return [
    ...new Set(
      parts
        .filter((p): p is string => typeof p === 'string')
        .map((p) => p.trim().slice(0, 120))
        .filter(Boolean),
    ),
  ].slice(0, 100);
}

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
    ...alertSettingsOf(s),
    liabilities: liabilitiesOf(s.liabilities, s.cardDueDays),
    paymentCategories: namesOf(s.paymentCategories),
    ignoredPayees: namesOf(s.ignoredPayees),
    unusualExcludePayees:
      s.unusualExcludePayees === undefined
        ? AGENT_DEFAULTS.unusualExcludePayees
        : namesOf(s.unusualExcludePayees),
    adjustMode: s.adjustMode === 'plug' ? 'plug' : 'reconcile',
    adjustUpSource: nameOrNull(s.adjustUpSource),
    adjustDownDestination: nameOrNull(s.adjustDownDestination),
    adjustCategory: nameOrNull(s.adjustCategory) ?? AGENT_DEFAULTS_CATEGORY,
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
