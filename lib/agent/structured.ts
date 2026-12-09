import { z } from 'zod';
import type { Extracted, TxType } from '@/lib/ingest/types';

/**
 * A structured entry: what an agent sends when it already knows the amount and the payee.
 *
 * It skips parsing, not policy. The entry becomes an `Extracted` and goes through the same
 * account resolution, the user's rules, payee and category lookup, budget and gate as any bank
 * message, so an agent can never book something the Capture gate would have turned away.
 */

const money = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,12}(\.\d{1,4})?$/.test(v) && Number(v) > 0, {
    message: 'amount must be a positive number like 500 or 12.50',
  });

export const entrySchema = z.object({
  type: z.enum(['withdrawal', 'deposit', 'transfer']).optional(),
  amount: money,
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'currency must be a 3-letter code')
    .optional(),
  /** YYYY-MM-DD. Default: today. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')
    .optional(),
  description: z.string().trim().max(200).optional(),
  /**
   * The other side: the shop for a withdrawal, the payer for a deposit, the receiving account for a
   * transfer (one of the owner's accounts or nicknames, resolved like `account`).
   */
  payee: z.string().trim().max(120).optional(),
  /** One of the user's own accounts or its nickname. Default: the source's main account. */
  account: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  budget: z.string().trim().max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  note: z.string().trim().max(500).optional(),
  /**
   * The id the entry already has where it came from (a wallet's transaction id). Stored on the
   * Firefly transaction as its external id, and checked before any fuzzy duplicate matching.
   */
  external_id: z.string().trim().min(1).max(200).optional(),
});
export type StructuredEntry = z.infer<typeof entrySchema>;

/** What the pipeline reads: an `Extracted` and the text the user's rules are matched against. */
export function toRead(entry: StructuredEntry): {
  read: Extracted;
  body: string;
  budget: string | null;
} {
  const type: TxType = entry.type ?? 'withdrawal';
  const description =
    entry.description ?? entry.payee ?? (type === 'deposit' ? 'Deposit' : 'Payment');
  const read: Extracted = {
    // `wallet` keeps the account/other-side split the entry already made (own account, then payee).
    kind: type === 'withdrawal' ? 'bank_debit' : type === 'deposit' ? 'bank_credit' : 'wallet',
    type,
    amount: entry.amount,
    currency: entry.currency?.toUpperCase() ?? null,
    date: entry.date ?? null,
    description,
    accountHint: entry.account ?? null,
    counterparty: entry.payee ?? null,
    category: entry.category ?? null,
    tags: entry.tags ?? [],
  };
  const body = [description, entry.payee, entry.note].filter(Boolean).join(' · ');
  return { read, body, budget: entry.budget ?? null };
}
