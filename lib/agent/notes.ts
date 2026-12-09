import { addDaysYmd, toIso, type Ymd } from '@/lib/ingest/dates';
import type { Extracted } from '@/lib/ingest/types';

/**
 * "Plain notes": the casual text an agent might forward from a chat — "lunch 500 at Kimbap",
 * "salary 5000 USD from Acme yesterday". Read by plain rules, no model, so it costs nothing and
 * is predictable. It is only used for sources that switched it on: bank-message parsing is
 * stricter on purpose and a note reader must not loosen it.
 *
 * Returns null when there is no amount to find — the caller then falls back to the ordinary
 * pipeline, which will say it cannot read the message.
 */

const SYMBOLS: Record<string, string> = {
  $: 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '৳': 'BDT',
  '₹': 'INR',
};

const AMOUNT =
  /(?:(?<sym>[$€£৳₹])\s*)?(?<num>\d{1,3}(?:,\d{3})+(?:\.\d{1,4})?|\d+(?:\.\d{1,4})?)(?:\s*(?<code>[A-Za-z]{3})\b|\s*(?<tk>tk|taka)\b)?/i;

const DEPOSIT_CUES =
  /\b(received|salary|earned|income|refund(?:ed)?|reimburse(?:d|ment)?|deposit(?:ed)?|got paid|paid me|cashback)\b/i;

const CODES = new Set([
  'USD',
  'EUR',
  'GBP',
  'BDT',
  'INR',
  'JPY',
  'CAD',
  'AUD',
  'CHF',
  'CNY',
  'SGD',
  'AED',
]);

/** A word group in a note that may name one of the owner's own accounts ("with amex", "using visa"). */
export interface AccountPhrase {
  text: string;
  /** True when it reads as an account whatever it is called ("using X", "via X", or a card/bank word). */
  likely: boolean;
}

const PHRASE_END = String.raw`(?=\s+(?:on|for|at|from|to|into|with|using|via|through|yesterday|today)\b|\s+\d|[,.;]|$)`;
const PHRASE_STRONG = new RegExp(
  String.raw`\b(using|via|through)\s+(?:my\s+|the\s+)?(.+?)${PHRASE_END}`,
  'gi',
);
const PHRASE_WITH = new RegExp(String.raw`\b(with|by)\s+(?:my\s+|the\s+)?(.+?)${PHRASE_END}`, 'gi');
const PHRASE_INTO = new RegExp(String.raw`\b(into)\s+(?:my\s+|the\s+)?(.+?)${PHRASE_END}`, 'gi');
const PHRASE_FROM = new RegExp(String.raw`\b(from)\s+(?:my\s+|the\s+)?(.+?)${PHRASE_END}`, 'gi');
const ACCOUNT_WORDS = /card|visa|amex|bank|account|wallet|debit|credit|cash/i;

/**
 * Words in the note that might name an account, most explicit first. The caller decides which one
 * is real: it alone knows the owner's accounts and nicknames. "from X" is only a candidate for
 * a withdrawal (for a deposit it is the payer).
 */
export function accountPhrases(raw: string, type: 'withdrawal' | 'deposit'): AccountPhrase[] {
  const out: AccountPhrase[] = [];
  const take = (rx: RegExp, strong: boolean) => {
    for (const m of raw.matchAll(rx)) {
      const text = m[2]?.trim().replace(/[.!?]+$/, '');
      if (text && text.length <= 60) out.push({ text, likely: strong || ACCOUNT_WORDS.test(text) });
    }
  };
  take(PHRASE_STRONG, true);
  take(type === 'deposit' ? PHRASE_INTO : PHRASE_WITH, type === 'deposit');
  if (type === 'deposit') take(PHRASE_WITH, false);
  if (type === 'withdrawal') take(PHRASE_FROM, false);
  return out;
}

export function parseNote(
  text: string,
  today: Ymd,
): { read: Extracted; body: string; accounts: AccountPhrase[] } | null {
  const raw = text.replace(/\s+/g, ' ').trim();
  if (!raw || raw.length > 300) return null;

  // An ISO date is not an amount.
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(raw)?.[1] ?? null;
  const scan = iso ? raw.replace(iso, ' '.repeat(iso.length)) : raw;

  const hit = AMOUNT.exec(scan);
  const num = hit?.groups?.num;
  if (!hit || !num) return null;
  const amount = num.replace(/,/g, '');
  if (!(Number(amount) > 0)) return null;

  const code = hit.groups?.code?.toUpperCase();
  const currency = hit.groups?.sym
    ? SYMBOLS[hit.groups.sym]!
    : hit.groups?.tk
      ? 'BDT'
      : code && CODES.has(code)
        ? code
        : null;
  // "500 at Kimbap": a 3-letter word right after the number is not a currency unless it is one.
  const after =
    hit.groups?.code && !currency
      ? scan.slice(hit.index + num.length)
      : scan.slice(hit.index + hit[0].length);

  let date: string | null = iso;
  if (!date) {
    if (/\byesterday\b/i.test(raw)) date = toIso(addDaysYmd(today, -1));
    else if (/\btoday\b/i.test(raw)) date = toIso(today);
    else {
      const ago = /\b(\d{1,3})\s+days?\s+ago\b/i.exec(raw);
      if (ago) date = toIso(addDaysYmd(today, -Number(ago[1])));
    }
  }

  const payee =
    /\b(?:at|from|to)\s+(.+?)(?=\s+(?:on|for|via|using|with|yesterday|today|\d)|[,.;]|$)/i
      .exec(after || scan)?.[1]
      ?.trim()
      .replace(/^the\s+/i, '') ?? null;

  const lead = scan
    .slice(0, hit.index)
    .trim()
    .replace(/[:\-–]+$/, '')
    .trim();
  const type = DEPOSIT_CUES.test(raw) ? 'deposit' : 'withdrawal';
  const description = (lead || payee || raw).slice(0, 120);

  return {
    read: {
      kind: type === 'deposit' ? 'bank_credit' : 'bank_debit',
      type,
      amount,
      currency,
      date,
      description,
      counterparty: payee,
      tags: [],
    },
    body: raw,
    accounts: accountPhrases(scan, type),
  };
}

/**
 * Decide which words of a note name the account. The first that `isOwn` accepts is used (and is
 * no longer the payee). If none is accepted but one looks like an account, it comes back as
 * `unresolved`: the caller must not book such a note to a default account.
 */
export function bindNoteAccount(
  note: { read: Extracted; accounts: readonly AccountPhrase[] },
  isOwn: (name: string) => boolean,
): { read: Extracted; unresolved: string | null } {
  let unresolved: string | null = null;
  for (const phrase of note.accounts) {
    if (isOwn(phrase.text)) {
      const sameAsPayee = note.read.counterparty?.toLowerCase() === phrase.text.toLowerCase();
      return {
        read: {
          ...note.read,
          accountHint: phrase.text,
          counterparty: sameAsPayee ? null : note.read.counterparty,
        },
        unresolved: null,
      };
    }
    if (phrase.likely) unresolved ??= phrase.text;
  }
  return { read: note.read, unresolved };
}
