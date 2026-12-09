/**
 * Putting the two halves of a pair together (see `PackPair`).
 *
 * Pure, like the rest of `lib/ingest/`: it is handed two already-resolved candidates — each one
 * went through the whole pipeline on its own, so accounts, payees, categories and budgets are
 * already the user's — and says what to book. The server decides when to call it and does the
 * booking.
 */

import type { PackPair } from './packs/types';
import type { Candidate, Directory, Policy, TraceStep } from './types';

export interface Leg {
  messageId: string;
  role: string;
  candidate: Candidate;
}

/** One Firefly transaction (a group of one or more splits) and the messages it answers for. */
export interface Booking {
  /** Messages that link to this transaction in the inbox. */
  owners: string[];
  title?: string;
  /** Each split carries the id of the message it came from, which makes a retry safe. */
  splits: { candidate: Candidate; externalId: string }[];
}

export type Combined =
  | { ok: true; bookings: Booking[]; summary: string; trace: TraceStep[] }
  | { ok: false; reason: string };

const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

const later = (a: string, b: string): string => (a >= b ? a : b);

/** A tag list with duplicates and (optionally) one tag removed, order kept. */
function tagsOf(lists: string[][], without?: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of lists.flat()) {
    if (without && same(tag, without)) continue;
    if (seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
  }
  return out;
}

const inDirectory = (name: string | null, directory: Directory | null, ...kinds: string[]) => {
  if (!name || !directory) return false;
  const lists = {
    asset: directory.asset,
    liability: directory.liability,
  } as const;
  return kinds.some((kind) => [...lists[kind as keyof typeof lists]].some((n) => same(n, name)));
};

/** How long a half waits for its partner. */
export const holdMs = (pair: PackPair): number => pair.windowSeconds * 1000;

/** The role that is not `role`. */
export const otherRole = (pair: PackPair, role: string): string =>
  pair.roles[0] === role ? pair.roles[1] : pair.roles[0];

/**
 * Combine two legs, given in the order of `pair.roles`. `ok: false` means "these two do not belong
 * together after all" — the caller books each on its own.
 */
export function combineLegs(
  pair: PackPair,
  first: Leg,
  second: Leg,
  ctx: { policy: Policy; directory: Directory | null },
): Combined {
  if (first.role !== pair.roles[0] || second.role !== pair.roles[1]) {
    return { ok: false, reason: 'The two messages are not the two halves of this pair.' };
  }
  return pair.mode === 'split'
    ? splitInstallment(pair, first, second)
    : bridgePayment(first, second, ctx);
}

function splitInstallment(pair: PackPair, first: Leg, second: Leg): Combined {
  const a = first.candidate;
  const b = second.candidate;
  if (a.type !== 'withdrawal' || b.type !== 'withdrawal')
    return { ok: false, reason: 'Both halves have to be withdrawals to be one transaction.' };
  if (!a.source || !same(a.source, b.source))
    return { ok: false, reason: 'The two halves were paid from different accounts.' };
  if (a.currency !== b.currency)
    return { ok: false, reason: 'The two halves are in different currencies.' };

  const date = later(a.date, b.date);
  const title = (pair.title ?? pair.label).replace('{date}', date);
  const total = (Number(a.amount) + Number(b.amount)).toFixed(2);
  return {
    ok: true,
    summary: `${pair.label}: ${a.amount} + ${b.amount} = ${total} ${a.currency}`,
    trace: [
      {
        stage: 'pair',
        outcome: 'change',
        label: `Booked together as “${title}”`,
        detail: `${first.role} ${a.amount} + ${second.role} ${b.amount} from ${a.source}`,
      },
    ],
    bookings: [
      {
        owners: [first.messageId, second.messageId],
        title,
        splits: [
          { candidate: { ...a, date }, externalId: `capture:${first.messageId}` },
          { candidate: { ...b, date }, externalId: `capture:${second.messageId}` },
        ],
      },
    ],
  };
}

function bridgePayment(
  debit: Leg,
  credit: Leg,
  ctx: { policy: Policy; directory: Directory | null },
): Combined {
  const d = debit.candidate;
  const c = credit.candidate;
  const { policy, directory } = ctx;
  if (d.currency === c.currency)
    return { ok: false, reason: 'Both halves are in the same currency, so nothing was exchanged.' };
  const bank = d.source;
  const card = c.destination;
  if (!bank || !card)
    return { ok: false, reason: 'Could not tell which account paid, or which card was paid.' };

  const date = later(d.date, c.date);
  const known =
    inDirectory(bank, directory, 'asset', 'liability') &&
    inDirectory(card, directory, 'asset', 'liability');
  // The payee-less debit line is flagged for review on its own; once both ends are real accounts
  // that flag has nothing left to say.
  const tags = tagsOf([d.tags, c.tags], known ? policy.needsReviewTag : undefined);
  const cardIsLiability = inDirectory(card, directory, 'liability');

  const bridge =
    policy.bridgeAccount && inDirectory(policy.bridgeAccount, directory, 'asset')
      ? policy.bridgeAccount
      : null;
  const trace: TraceStep[] = [];
  if (policy.bridgeAccount && !bridge && directory) {
    trace.push({
      stage: 'pair',
      outcome: 'info',
      label: `${policy.bridgeAccount} is not one of your accounts`,
      detail: 'booked as one payment instead of through an exchange account',
    });
  }

  const foreign = { foreignAmount: c.amount, foreignCurrency: c.currency };
  if (bridge) {
    const converted: Candidate = {
      ...d,
      type: 'transfer',
      date,
      destination: bridge,
      description: `${d.description} (${d.currency} → ${c.currency})`,
      category: null,
      budget: null,
      tags,
      ...foreign,
    };
    const paid: Candidate = {
      ...c,
      type: cardIsLiability ? 'withdrawal' : 'transfer',
      date,
      source: bridge,
      destination: card,
      tags,
    };
    trace.push({
      stage: 'pair',
      outcome: 'change',
      label: `Booked as two steps through ${bridge}`,
      detail: `${bank} → ${bridge}: ${d.amount} ${d.currency} for ${c.amount} ${c.currency}; then ${bridge} → ${card}`,
    });
    return {
      ok: true,
      summary: `${d.amount} ${d.currency} became ${c.amount} ${c.currency} and paid ${card}`,
      trace,
      bookings: [
        {
          owners: [debit.messageId],
          splits: [{ candidate: converted, externalId: `capture:${debit.messageId}` }],
        },
        {
          owners: [credit.messageId],
          splits: [{ candidate: paid, externalId: `capture:${credit.messageId}` }],
        },
      ],
    };
  }

  const payment: Candidate = {
    ...c,
    type: cardIsLiability ? 'withdrawal' : 'transfer',
    date,
    source: bank,
    destination: card,
    amount: d.amount,
    currency: d.currency,
    balanceAfter: d.balanceAfter,
    tags,
    ...foreign,
  };
  trace.push({
    stage: 'pair',
    outcome: 'change',
    label: `Booked as one payment: ${bank} → ${card}`,
    detail: `${d.amount} ${d.currency}, received as ${c.amount} ${c.currency}`,
  });
  return {
    ok: true,
    summary: `${d.amount} ${d.currency} paid ${card} (${c.amount} ${c.currency})`,
    trace,
    bookings: [
      {
        owners: [debit.messageId, credit.messageId],
        splits: [{ candidate: payment, externalId: `capture:${debit.messageId}` }],
      },
    ],
  };
}
