/**
 * The Capture pipeline: one message in, one decision out.
 *
 *   filters → template (or model) → accounts → user rules → payee → category → budget → policy
 *
 * Pure apart from the optional `extract` callback (the model). The order is a convention learned
 * the expensive way: the PAYEE decides the category and the CATEGORY decides the budget —
 * never the model's own idea of either. And nothing the message says becomes a new account:
 * an unknown payee goes to the fallback account and is flagged `needs-review`.
 */

import { readStatement } from './statement';
import { classifyPair, findPair, readWithTemplates } from './packs';
import type { Pack } from './packs/types';
import { resolveCategory } from './categories';
import { normaliseAmount } from './amount';
import { fromIso, settleDate, toIso, type Ymd } from './dates';
import { classify, safeRegex } from './filters';
import { budgetFor, matchKnown, normName } from './canon';
import type { CompiledMappings } from './mappings';
import {
  DEFAULT_POLICY,
  type Candidate,
  type Directory,
  type Extracted,
  type PipelineOutcome,
  type Policy,
  type TraceStep,
  type TxType,
} from './types';

export interface PipelineContext {
  mappings: CompiledMappings;
  /** The packs this source has switched on (`activePacks`). Empty = no templates, no brand hints. */
  packs: readonly Pack[];
  policy: Policy;
  /** The user's Firefly accounts. null = unknown (Firefly unreachable): the gates stay out of the way. */
  directory: Directory | null;
  today: Ymd;
  primaryCurrency: string;
  /** The language model, or undefined when none is configured. Returns what it read, or null. */
  extract?: (text: string) => Promise<Extracted | null>;
  /**
   * Something that already knows what the transaction is (an agent's structured entry, a plain
   * note a deterministic reader understood). It replaces the "is it a transaction" filter and the
   * reading step — and nothing after them: accounts, the user's rules, payee, category, budget
   * and every gate still apply.
   */
  preRead?: {
    read: Extracted;
    /** What the user's rules are matched against, instead of the stored text. */
    body: string;
    /** A budget the sender named. Used only if it exists; otherwise the category's budget stands. */
    budget?: string | null;
    /** Label for the trace and the message's `parser`, e.g. `agent`. */
    parser: string;
  };
}

/** Card networks are global; bank-specific card words come from the pack. */
const CARD_WORDS = ['visa', 'mastercard', 'amex', 'american express', 'credit card'];

function isCardAccount(
  name: string | null,
  directory: Directory | null,
  packs: readonly Pack[],
): boolean {
  if (!name) return false;
  if (directory?.liability.has(name) || directory?.card.has(name)) return true;
  const lower = name.toLowerCase();
  return (
    CARD_WORDS.some((w) => lower.includes(w)) ||
    packs.some((p) => p.cardWords?.some((w) => lower.includes(w)))
  );
}

const EMPTY = new Set(['', 'unknown', 'none', 'null', 'n/a', 'na', '-']);
const isEmpty = (value: string | null | undefined): boolean =>
  EMPTY.has((value ?? '').trim().toLowerCase());

interface CompiledPayees {
  exact: Map<string, string>;
  patterns: { rx: RegExp | null; name: string }[];
}

const payeeCache = new WeakMap<Pack, CompiledPayees>();

function payeesOf(pack: Pack): CompiledPayees | null {
  if (!pack.payees) return null;
  let hit = payeeCache.get(pack);
  if (!hit) {
    hit = {
      exact: new Map(Object.entries(pack.payees.exact).map(([k, v]) => [k.toLowerCase(), v])),
      patterns: pack.payees.patterns.map(([pattern, flags, name]) => ({
        rx: safeRegex(pattern, flags),
        name,
      })),
    };
    payeeCache.set(pack, hit);
  }
  return hit;
}

/** The concept a pack attaches to a canonical payee name, if any. */
function packConcept(name: string, packs: readonly Pack[]): string | null {
  const key = name.toLowerCase();
  for (const pack of packs) {
    const concept = pack.payees?.concept[key];
    if (concept) return concept;
  }
  return null;
}

function step(
  trace: TraceStep[],
  stage: string,
  outcome: TraceStep['outcome'],
  label: string,
  detail?: string,
): void {
  trace.push({ stage, outcome, label, ...(detail ? { detail } : {}) });
}

function addTag(tags: string[], tag: string | null | undefined): void {
  if (tag && !tags.some((t) => t.toLowerCase() === tag.toLowerCase())) tags.push(tag);
}

function inferType(text: string): TxType {
  return /\b(credited|received|deposited|refunded|refund)\b/i.test(text) ? 'deposit' : 'withdrawal';
}

/** The trailing run of digits in a masked reference: "423800**1167" → "1167", "5305xxx203" → "203". */
export function refTail(ref: string | null | undefined): string {
  const runs = (ref ?? '').match(/\d+/g);
  return runs ? runs[runs.length - 1]! : '';
}

interface ResolvedAccount {
  name: string;
  via: string;
}

/** The user's own accounts, keyed by lower-case name, so a result can carry the directory's own spelling. */
function ownAccounts(directory: Directory | null): Map<string, string> {
  const owned = new Map<string, string>();
  if (directory)
    for (const n of [...directory.asset, ...directory.liability]) owned.set(n.toLowerCase(), n);
  return owned;
}

/**
 * Which of the user's accounts does this reference / hint / merchant word point to?
 *
 * Nicknames (`account_ref` rows) are tried longest first, so "the most specific nickname wins"
 * whatever order they were added in (the compiler sorts them). A hint that is exactly the name of
 * one of the user's accounts beats a shorter nickname that merely appears inside it. Whatever is
 * found comes back in the directory's own spelling.
 */
export function resolveAccount(
  ref: string | null,
  hint: string | null,
  currency: string,
  mappings: CompiledMappings,
  directory: Directory | null,
): ResolvedAccount | null {
  const tail = refTail(ref);
  const needle = (hint ?? '').trim().toLowerCase();
  const owned = ownAccounts(directory);
  const exact = needle ? owned.get(needle) : undefined;

  for (const row of mappings.accountRefs) {
    const key = row.pattern.trim().toLowerCase();
    const digits = /^\d+$/.test(key);
    const hit = digits
      ? tail.length >= 3 && (tail.endsWith(key) || key.endsWith(tail))
      : needle !== '' && (needle === key || needle.includes(key));
    if (hit) {
      if (exact && key !== needle) return { name: exact, via: 'an account with that name' };
      const name = row.value.currencyAccounts?.[currency.toUpperCase()] ?? row.value.account;
      return { name: owned.get(name.toLowerCase()) ?? name, via: `mapping “${row.pattern}”` };
    }
  }

  // No mapping: a hint that names an account the user already has ("wallet" → Wallet).
  if (directory && needle) {
    if (exact) return { name: exact, via: 'an account with that name' };
    const loose = new Map<string, string>();
    for (const n of [...directory.asset, ...directory.liability]) loose.set(normName(n), n);
    const hit = loose.get(normName(needle));
    if (hit) return { name: hit, via: 'an account with that name' };
  }
  return null;
}

/**
 * A transfer that leaves a credit card for an asset (a wallet, a bank account) is a cash advance
 * or top-up: Firefly books it as a deposit into the asset, with the card as the source. The
 * other way round (asset → card) stays a transfer, which is how a card payment is recorded.
 * One function for every path that can produce a transfer (a message, an agent's entry).
 * Returns true when it changed the type.
 */
export function settleTransfer(
  c: Candidate,
  directory: Directory | null,
  trace: TraceStep[],
): boolean {
  if (c.type !== 'transfer' || !directory || !c.source || !c.destination) return false;
  const fromCard = directory.liability.has(c.source) || directory.card.has(c.source);
  const toAsset =
    directory.asset.has(c.destination) &&
    !directory.card.has(c.destination) &&
    !directory.liability.has(c.destination);
  if (!fromCard || !toAsset) return false;
  c.type = 'deposit';
  step(
    trace,
    'accounts',
    'change',
    `Card → ${c.destination}: booked as a deposit`,
    `money moved from the card ${c.source} into ${c.destination} is a card cash advance / top-up, a deposit into ${c.destination} rather than a transfer`,
  );
  return true;
}

interface AliasHit {
  name: string;
  /** A user's category (trusted) or a pack's concept (not). */
  category: string | null;
  trusted: boolean;
  via: string;
}

function aliasFor(
  name: string,
  description: string,
  mappings: CompiledMappings,
  packs: readonly Pack[],
): AliasHit | null {
  const lower = name.trim().toLowerCase();
  for (const alias of mappings.aliases) {
    if (alias.exact !== null ? alias.exact === lower : alias.rx?.test(name)) {
      return {
        name: alias.name,
        category: alias.category,
        trusted: true,
        via: `your alias “${alias.pattern}”`,
      };
    }
  }
  for (const alias of mappings.aliases) {
    if (alias.exact === null && description && alias.rx?.test(description)) {
      return {
        name: alias.name,
        category: alias.category,
        trusted: true,
        via: `your alias “${alias.pattern}” (description)`,
      };
    }
  }
  for (const pack of packs) {
    const payees = payeesOf(pack);
    if (!payees) continue;
    const via = `the ${pack.label} pack`;
    const exact = payees.exact.get(lower);
    if (exact) return { name: exact, category: null, trusted: false, via };
    for (const p of payees.patterns) {
      if (p.rx?.test(name)) return { name: p.name, category: null, trusted: false, via };
    }
    for (const p of payees.patterns) {
      if (description && p.rx?.test(description)) {
        return { name: p.name, category: null, trusted: false, via: `${via} (description)` };
      }
    }
  }
  return null;
}

/** A payee as the owner's aliases (and the packs) spell it: the name given and the one it means. */
export function payeeNames(
  name: string,
  mappings: CompiledMappings,
  packs: readonly Pack[],
): string[] {
  const hit = aliasFor(name, '', mappings, packs);
  return hit && hit.name.toLowerCase() !== name.trim().toLowerCase()
    ? [name.trim(), hit.name]
    : [name.trim()];
}

/** Words in a description that settle a category when nothing about the payee does. */
function categoryByDescription(
  description: string,
  mappings: CompiledMappings,
  packs: readonly Pack[],
): { raw: string; trusted: boolean; via: string } | null {
  for (const k of mappings.keywords) {
    if (k.rx.test(description))
      return { raw: k.category, trusted: true, via: `your keyword rule “${k.pattern}”` };
  }
  const d = description.toLowerCase();
  for (const pack of packs) {
    for (const k of pack.keywords ?? []) {
      if (k.pattern?.test(description) || k.words?.some((w) => d.includes(w))) {
        return { raw: k.concept, trusted: false, via: `the ${pack.label} pack` };
      }
    }
  }
  return null;
}

export async function runPipeline(text: string, ctx: PipelineContext): Promise<PipelineOutcome> {
  const trace: TraceStep[] = [];
  const { policy, mappings, directory } = ctx;
  const body = (ctx.preRead?.body ?? text).replace(/ /g, ' ').trim();

  // 1 ── is it a transaction at all? (Not asked of a sender that has already said what it is.)
  const skip = ctx.preRead ? null : classify(body, mappings.ignore, ctx.packs);
  if (skip) {
    step(trace, 'filter', 'skip', skip.reason);
    const statement =
      skip.code === 'bill_notice' && policy.cardInterest ? readStatement(body) : null;
    return {
      kind: 'skip',
      reason: skip.reason,
      code: skip.code,
      trace,
      ...(statement ? { statement } : {}),
    };
  }
  step(
    trace,
    'filter',
    'pass',
    ctx.preRead ? 'Sent as a structured entry' : 'Looks like a transaction',
  );

  // 2 ── read it: what the sender said, else a template if one fits, else the model
  let read: Extracted | null = null;
  let parser: string | null = null;
  const templated = ctx.preRead ? null : readWithTemplates(body, ctx.packs);
  if (ctx.preRead) {
    read = ctx.preRead.read;
    parser = ctx.preRead.parser;
    step(trace, 'template', 'pass', 'Read as given', summarise(read));
  } else if (templated) {
    read = templated.data;
    parser = `template:${templated.id}`;
    step(
      trace,
      'template',
      'pass',
      `Read by the “${templated.label}” template`,
      [templated.pack, summarise(read)].filter(Boolean).join(' · '),
    );
  } else if (ctx.extract) {
    step(trace, 'template', 'info', 'No template recognised this message');
    try {
      read = await ctx.extract(body);
    } catch (error) {
      step(
        trace,
        'model',
        'fail',
        'The language model call failed',
        error instanceof Error ? error.message : String(error),
      );
      return { kind: 'failed', reason: 'The language model could not be reached.', trace };
    }
    if (!read?.amount) {
      step(trace, 'model', 'fail', 'The model found no amount');
      return {
        kind: 'needs_input',
        reason: 'Could not read this message.',
        partial: {},
        parser: 'model',
        trace,
      };
    }
    parser = 'model';
    step(trace, 'model', 'pass', 'Read by the language model', summarise(read));
  } else {
    step(trace, 'template', 'info', 'No template recognised this message');
    step(trace, 'model', 'info', 'No language model is configured');
    return {
      kind: 'needs_input',
      reason:
        'No template reads this message and no language model is set up. Book it by hand, or add a model.',
      partial: {},
      parser: null,
      trace,
    };
  }

  // 3 ── the bones of a candidate
  const amount = normaliseAmount(read.amount);
  if (!amount) {
    step(trace, 'template', 'fail', 'The amount could not be read');
    return { kind: 'failed', reason: 'The amount could not be read.', trace };
  }
  const type: TxType = read.type ?? inferType(body);
  const currency = (read.currency ?? ctx.primaryCurrency).toUpperCase();
  // A date the sender states is taken as it is (back-dating a note is the point); a date the
  // reader guessed from a message is only trusted when it is close to today.
  const stated = ctx.preRead ? fromIso(read.date) : null;
  const settled: ReturnType<typeof settleDate> = stated
    ? { date: toIso(stated), why: 'extracted' }
    : settleDate(body, read.date, ctx.today);
  step(
    trace,
    'date',
    'info',
    `Dated ${settled.date}`,
    settled.why === 'sms'
      ? 'taken from the message'
      : settled.why === 'extracted'
        ? 'the reader’s date, close to today'
        : 'the message has no date, so today',
  );

  const tags: string[] = [];
  addTag(tags, policy.sourceTag);
  for (const t of read.tags ?? []) addTag(tags, t);

  const c: Candidate = {
    type,
    amount,
    currency,
    date: settled.date,
    description: (read.description ?? '').trim() || (type === 'deposit' ? 'Deposit' : 'Payment'),
    source: null,
    destination: null,
    category: read.category ?? null,
    budget: null,
    tags,
    accountRef: read.accountRef ?? null,
    balanceAfter: read.balanceAfter ?? null,
    externalRef: read.externalRef ?? null,
  };

  // 4 ── which of the user's accounts?
  const own = resolveAccount(
    read.accountRef ?? null,
    read.accountHint ?? null,
    currency,
    mappings,
    directory,
  );
  const other = (read.counterparty ?? '').trim() || null;
  const kind = read.kind ?? null;
  const unmapped: string[] = [];

  const ownOrDefault = (): string | null => {
    if (own) {
      step(trace, 'accounts', 'pass', `Your account: ${own.name}`, `matched through ${own.via}`);
      return own.name;
    }
    const label = read!.accountRef ?? read!.accountHint ?? 'the account in this message';
    // A sender that named no account at all means "the usual one": that is a choice, not a guess.
    if (ctx.preRead && !read!.accountRef && !read!.accountHint && policy.defaultAccount) {
      step(
        trace,
        'accounts',
        'pass',
        `Your main account: ${policy.defaultAccount}`,
        'none was named',
      );
      return policy.defaultAccount;
    }
    if (policy.defaultAccount) {
      step(
        trace,
        'accounts',
        'change',
        `No mapping for ${label}`,
        `booked to ${policy.defaultAccount} and flagged for review`,
      );
      unmapped.push(label);
      addTag(c.tags, policy.needsReviewTag);
      return policy.defaultAccount;
    }
    unmapped.push(label);
    step(
      trace,
      'accounts',
      'fail',
      `No mapping for ${label}`,
      'add an account mapping, or set a default account',
    );
    return null;
  };

  switch (kind) {
    case 'card_payment': {
      c.type = 'withdrawal';
      c.destination = ownOrDefault();
      c.source = policy.defaultAccount;
      c.category = 'card_payment';
      if (!c.source) step(trace, 'accounts', 'info', 'No default account to pay from');
      break;
    }
    case 'bank_debit':
    case 'purchase':
      c.source = ownOrDefault();
      c.destination = other;
      break;
    case 'bank_credit':
    case 'refund':
    case 'wallet':
    default:
      if (c.type === 'deposit') {
        c.destination = ownOrDefault();
        c.source = other;
      } else {
        c.source = ownOrDefault();
        c.destination = other;
      }
  }

  // A transfer has two own accounts: the other end goes through the same lookup as the first,
  // and is never replaced by the source or a default.
  if (c.type === 'transfer') {
    const target = other ? resolveAccount(null, other, currency, mappings, directory) : null;
    const owned = ownAccounts(directory);
    if (target && (!directory || owned.has(target.name.toLowerCase()))) {
      step(
        trace,
        'accounts',
        'pass',
        `Receiving account: ${target.name}`,
        `matched through ${target.via}`,
      );
      c.destination = target.name;
    } else if (!directory && other) {
      step(
        trace,
        'accounts',
        'info',
        `Receiving account: ${other}`,
        'Firefly accounts unavailable',
      );
    } else {
      step(
        trace,
        'accounts',
        'fail',
        other ? `${other} is not one of your accounts` : 'No receiving account named',
      );
      return {
        kind: 'needs_input',
        reason: other
          ? `“${other}” is not one of your accounts, so there is nowhere to transfer to.`
          : 'A transfer needs a receiving account.',
        partial: c,
        parser,
        trace,
      };
    }
    if (c.source && c.destination?.toLowerCase() === c.source.toLowerCase()) {
      step(trace, 'accounts', 'fail', `${c.source} cannot transfer to itself`);
      return {
        kind: 'needs_input',
        reason: `The transfer would move money from ${c.source} to ${c.source}. Name two different accounts.`,
        partial: c,
        parser,
        trace,
      };
    }
  }

  // 5 ── the user's own rules, in the order they were written
  let ruleSetCategory = false;
  for (const rule of mappings.rules) {
    if (!rule.rx.test(body)) continue;
    if (rule.when.type && rule.when.type !== c.type) continue;
    if (rule.when.kind && rule.when.kind !== kind) continue;
    if (rule.when.amount && normaliseAmount(rule.when.amount) !== c.amount) continue;
    const s = rule.set;
    if (s.type) c.type = s.type;
    if (s.source) c.source = s.source;
    if (s.destination) c.destination = s.destination;
    if (s.category) {
      c.category = s.category;
      ruleSetCategory = true;
    }
    if (s.description) c.description = s.description;
    for (const t of s.tags ?? []) addTag(c.tags, t);
    step(trace, 'rule', 'change', `Your rule “${rule.pattern}” applied`, Object.keys(s).join(', '));
  }

  // 6 ── a pack may know that a card charge is really money moved into a wallet
  for (const pack of ctx.packs) {
    const top = pack.walletTopup;
    if (!top || c.type !== 'withdrawal') continue;
    if (!isCardAccount(c.source, directory, ctx.packs)) continue;
    if (!top.pattern.test([body, c.description, c.destination ?? ''].join(' '))) continue;
    const wallet = resolveAccount(null, top.walletHint, currency, mappings, directory);
    if (!wallet) continue;
    c.type = 'deposit';
    c.destination = wallet.name;
    c.category = top.concept;
    c.description = top.description;
    addTag(c.tags, top.tag);
    step(
      trace,
      'rule',
      'change',
      'Card → wallet top-up',
      `a deposit from the card into ${wallet.name}, not a purchase (${pack.label})`,
    );
    break;
  }

  // 7 ── payee: spelling → the one name Firefly should have
  let aliasCategory: string | null = null;
  let aliasTrusted = false;
  const payeeSide = c.type === 'deposit' ? 'source' : 'destination';
  const rawPayee = c.type === 'transfer' ? null : c[payeeSide];
  if (rawPayee && !isEmpty(rawPayee)) {
    const hit = aliasFor(rawPayee, c.description, mappings, ctx.packs);
    if (hit && hit.name !== rawPayee) {
      c[payeeSide] = hit.name;
      step(trace, 'payee', 'change', `${rawPayee} → ${hit.name}`, `through ${hit.via}`);
    }
    aliasCategory = hit?.category ?? null;
    aliasTrusted = hit?.trusted ?? false;
    if (hit && !aliasCategory) aliasCategory = packConcept(hit.name, ctx.packs);
  }

  settleTransfer(c, directory, trace);

  // 8 ── category (the payee decides) then budget (the category decides)
  const before = c.category;
  const fromPayee =
    aliasCategory ?? (c.destination ? packConcept(c.destination, ctx.packs) : null) ?? null;
  const isTravel = [...mappings.travel].some(
    (name) => name.toLowerCase() === (c.destination ?? '').toLowerCase(),
  );
  // Suggestions in order of authority; the first one that turns into one of the user's own
  // categories wins. A suggestion that does not resolve falls through instead of blocking.
  const suggestions: { raw: string; trusted: boolean; by: string }[] = [];
  if (isTravel) suggestions.push({ raw: 'travel', trusted: false, by: 'a travel payee' });
  else if (fromPayee)
    suggestions.push({
      raw: fromPayee,
      trusted: aliasCategory ? aliasTrusted : false,
      by: 'the payee',
    });
  if (c.category)
    suggestions.push({
      raw: c.category,
      trusted: ruleSetCategory,
      by: ruleSetCategory ? 'your rule' : 'the message',
    });
  const byWords = categoryByDescription(c.description, mappings, ctx.packs);
  if (byWords) suggestions.push({ raw: byWords.raw, trusted: byWords.trusted, by: byWords.via });
  if (c.type === 'deposit') suggestions.push({ raw: 'transfer', trusted: false, by: 'a deposit' });

  let choice: { name: string | null; why: string } = {
    name: null,
    why: 'nothing suggested a category',
  };
  let decidedBy = '';
  let firstMiss: string | null = null;
  for (const suggestion of suggestions) {
    const result = resolveCategory(suggestion.raw, suggestion.trusted, mappings, directory);
    if (result.name) {
      choice = result;
      decidedBy = suggestion.by;
      break;
    }
    firstMiss ??= result.why;
  }
  if (!choice.name && firstMiss) choice = { name: null, why: firstMiss };
  c.category = choice.name;
  if (c.category)
    step(
      trace,
      'category',
      c.category === before ? 'info' : 'change',
      `Category: ${c.category}`,
      `from ${decidedBy}; ${choice.why}`,
    );
  else step(trace, 'category', 'info', 'Category: none', choice.why);
  if (isTravel && c.destination) addTag(c.tags, c.destination);

  const namedBudget = ctx.preRead?.budget
    ? ([...(directory?.budget ?? [])].find(
        (name) => name.toLowerCase() === ctx.preRead!.budget!.toLowerCase(),
      ) ?? null)
    : null;
  const wantedBudget = namedBudget ?? budgetFor(c.category, c.type, mappings.categoryBudget);
  if (wantedBudget && directory && !directory.budget.has(wantedBudget)) {
    step(
      trace,
      'budget',
      'info',
      `Budget “${wantedBudget}” does not exist in Firefly`,
      'left out — Firefly would drop it silently',
    );
  } else {
    c.budget = wantedBudget;
    step(trace, 'budget', wantedBudget ? 'change' : 'info', `Budget: ${c.budget ?? 'none'}`);
  }

  // 9 ── the gates: nothing the message says becomes a new account
  applyPolicy(c, ctx, trace);

  if (!c.source && !c.destination) {
    return {
      kind: 'needs_input',
      reason: 'Could not tell which accounts this concerns.',
      partial: c,
      parser,
      trace,
    };
  }
  if (unmapped.length > 0 && !policy.defaultAccount) {
    return {
      kind: 'needs_input',
      reason: `Which of your accounts is ${unmapped[0]}?`,
      partial: c,
      parser,
      trace,
    };
  }
  const pair = classifyPair(body, read, ctx.packs) ?? undefined;
  const half = pair ? findPair(ctx.packs, pair.id) : null;
  if (pair && half) {
    step(
      trace,
      'pair',
      'info',
      `One half of “${half.label}” (${pair.role})`,
      `A source holds it up to ${Math.round(half.windowSeconds / 60)} min for the other message, then books what it has`,
    );
  }
  return { kind: 'candidate', candidate: c, parser: parser ?? 'unknown', trace, pair };
}

/** Unknown payee → fallback account; unknown sender → revenue placeholder; unknown account → default. */
function applyPolicy(c: Candidate, ctx: PipelineContext, trace: TraceStep[]): void {
  const { policy, directory } = ctx;

  if (c.type === 'withdrawal') {
    const raw = (c.destination ?? '').trim();
    if (isEmpty(raw)) {
      c.destination = policy.fallbackPayee;
      addTag(c.tags, policy.needsReviewTag);
      step(trace, 'policy', 'change', `No payee → ${policy.fallbackPayee}`, 'flagged for review');
    } else if (directory && policy.unknownPayee === 'review') {
      const known = new Map<string, string>();
      for (const n of [...directory.expense, ...directory.liability, ...directory.asset])
        known.set(normName(n), n);
      for (const n of [policy.fallbackPayee, 'Cash account']) known.set(normName(n), n);
      for (const pack of ctx.packs)
        for (const name of new Set(Object.values(pack.payees?.exact ?? {})))
          known.set(normName(name), name);
      for (const alias of ctx.mappings.aliases) known.set(normName(alias.name), alias.name);
      const exists = [...known.values()].includes(raw);
      const similar = exists ? null : matchKnown(raw, known);
      if (similar) {
        c.destination = similar;
        step(trace, 'policy', 'change', `${raw} → ${similar}`, 'same payee, spelled differently');
      } else if (!exists) {
        c.destination = policy.fallbackPayee;
        if (!c.description.toLowerCase().includes(raw.toLowerCase()))
          c.description = `${c.description} [merchant: ${raw}]`.trim();
        addTag(c.tags, policy.needsReviewTag);
        step(
          trace,
          'policy',
          'change',
          `Unknown payee “${raw}” → ${policy.fallbackPayee}`,
          'no account is created from message text; flagged for review',
        );
      } else {
        step(trace, 'policy', 'pass', `Payee “${raw}” already exists`);
      }
    } else {
      step(
        trace,
        'policy',
        'info',
        directory
          ? 'New payees are created as written'
          : 'Firefly accounts unavailable, payee left as written',
      );
    }
  }

  if (c.type === 'deposit') {
    if (isEmpty(c.source)) {
      c.source = policy.unknownRevenue;
      step(trace, 'policy', 'change', `Unknown sender → ${policy.unknownRevenue}`);
    }
    if (isEmpty(c.destination)) {
      c.destination = policy.defaultAccount;
      if (c.destination) {
        addTag(c.tags, policy.needsReviewTag);
        step(
          trace,
          'policy',
          'change',
          `No account named → ${c.destination}`,
          'flagged for review',
        );
      }
    }
  }

  if (c.type === 'withdrawal' && isEmpty(c.source) && policy.defaultAccount) {
    c.source = policy.defaultAccount;
    addTag(c.tags, policy.needsReviewTag);
    step(trace, 'policy', 'change', `No account named → ${c.source}`, 'flagged for review');
  }

  // the closed list: an account the user does not have is not invented
  if (directory) {
    const mine = new Set([...directory.asset, ...directory.liability].map((n) => n.toLowerCase()));
    const own = (n: string | null) => !n || mine.has(n.toLowerCase());
    const fix = (side: 'source' | 'destination') => {
      const name = c[side];
      if (own(name) || !policy.defaultAccount) return;
      step(
        trace,
        'policy',
        'change',
        `${name} is not one of your accounts → ${policy.defaultAccount}`,
        'flagged for review',
      );
      c[side] = policy.defaultAccount;
      addTag(c.tags, policy.needsReviewTag);
    };
    if (c.type === 'withdrawal') fix('source');
    else if (c.type === 'deposit') fix('destination');
    else {
      fix('source');
      fix('destination');
    }
  }
}

function summarise(e: Extracted): string {
  return [
    e.type,
    e.amount && `${e.currency ?? ''} ${e.amount}`.trim(),
    e.counterparty && `“${e.counterparty}”`,
    e.accountRef && `ref ${e.accountRef}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export { DEFAULT_POLICY, toIso };
