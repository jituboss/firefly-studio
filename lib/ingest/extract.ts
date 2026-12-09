/**
 * What the language model is asked, and how its answer is checked.
 *
 * The model has one narrow job: READ the message. It never chooses a category, a budget or one of
 * the user's accounts — those are decided by the user's own mappings and the policy, after it. A
 * smaller job means a smaller prompt, a cheaper model, and an answer that can be validated.
 */

import { z } from 'zod';
import { normaliseAmount } from './amount';
import type { Extracted } from './types';

const BASE_PROMPT = `You read one bank, card or wallet notification (usually an SMS) and extract the transaction it reports. You never invent anything that is not in the text.

Return ONLY a JSON object with these keys (use null when the text does not say):
- "type": "withdrawal" (money left the account: purchase, debit, payment, transfer out), "deposit" (money arrived: credit, salary, refund, cash in) or "transfer" (between two of the user's own accounts).
- "amount": the amount as digits with an optional decimal point, e.g. "1234.50". No currency symbol, no thousands separators.
- "currency": ISO 4217 code, e.g. "USD", "EUR". Convert a symbol or local word to its code.
- "date": the transaction date as YYYY-MM-DD if the text states one. null if it states none. Never guess; if the day and month order is unclear, null.
- "description": a short plain description, e.g. "Purchase at Corner Cafe" or "Salary credited".
- "counterparty": the merchant, sender or recipient exactly as the text names it. null if none.
- "account_hint": the bank, card or wallet the message is about, as the text names it.
- "account_ref": the masked card or account number as written, e.g. "4238**1167".
- "balance_after": the balance after the transaction, if stated.
- "reference": a provider transaction id, if stated.

Rules:
- If the message is not a completed transaction (an OTP, a promotion, a bill notice, a declined attempt), return {"amount": null}.
- Do not add commentary. JSON only.`;

/** The instructions, plus whatever the user's active packs know about their region's formats. */
export function systemPrompt(hints: readonly string[] = []): string {
  return hints.length
    ? `${BASE_PROMPT}\n\nAbout these messages:\n${hints.map((h) => `- ${h}`).join('\n')}`
    : BASE_PROMPT;
}

export function userPrompt(sms: string): string {
  return `Message:\n"""\n${sms}\n"""`;
}

const field = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v === null || v === undefined || v === '' ? null : String(v)));

const ModelAnswer = z.object({
  type: field,
  amount: field,
  currency: field,
  date: field,
  description: field,
  counterparty: field,
  account_hint: field,
  account_ref: field,
  balance_after: field,
  reference: field,
});

/** Pull the JSON object out of a model reply that may be wrapped in prose or code fences. */
export function extractJson(reply: string): unknown {
  const trimmed = reply.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    /* fall through to scanning */
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}

/** A model answer → the pipeline's `Extracted`, or null when it found no usable amount. */
export function readModelAnswer(raw: unknown): Extracted | null {
  const parsed = ModelAnswer.safeParse(raw);
  if (!parsed.success) return null;
  const a = parsed.data;
  const amount = normaliseAmount(a.amount);
  if (!amount) return null;
  const type = (a.type ?? '').toLowerCase();
  return {
    kind: null,
    type: type === 'withdrawal' || type === 'deposit' || type === 'transfer' ? type : null,
    amount,
    currency: a.currency && /^[A-Za-z]{3}$/.test(a.currency) ? a.currency.toUpperCase() : null,
    date: a.date,
    description: a.description,
    counterparty: a.counterparty,
    accountHint: a.account_hint,
    accountRef: a.account_ref,
    balanceAfter: normaliseAmount(a.balance_after),
    externalRef: a.reference,
  };
}

/**
 * What leaves the server. Long digit runs (card and account numbers) keep only their last four
 * digits, so a provider never sees a full number — templates and mappings work from the tail anyway.
 * The balance is optionally blanked: the model does not need it to read the transaction.
 */
export function redactForModel(text: string, opts: { keepBalance: boolean }): string {
  let out = text.replace(
    /\b(\d{5,})\b/g,
    (digits) => `${'•'.repeat(digits.length - 4)}${digits.slice(-4)}`,
  );
  if (!opts.keepBalance) {
    out = out.replace(
      /((?:Avail(?:able)?\.?\s*Bal(?:ance)?|Current\s+[Bb]alance|Balance(?:\s+is)?|Bal)[:\s]*(?:Tk\.?|BDT)?\s*)[\d][\d,]*(?:\.\d+)?/gi,
      '$1[hidden]',
    );
  }
  return out;
}
