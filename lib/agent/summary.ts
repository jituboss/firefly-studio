import type { Candidate } from '@/lib/ingest/types';
import type { EntrySummary } from './envelope';

/** A candidate as an agent sees a booked entry. */
export function summaryOf(c: Candidate): EntrySummary {
  return {
    type: c.type,
    amount: c.amount,
    currency: c.currency,
    date: c.date,
    description: c.description,
    source: c.source,
    destination: c.destination,
    category: c.category,
    budget: c.budget,
    tags: c.tags,
    ...(c.foreignAmount
      ? { foreign_amount: c.foreignAmount, foreign_currency: c.foreignCurrency ?? null }
      : {}),
  };
}

/** One line a person can read: "Withdrawal 500.00 BDT to Kimbap on 2026-12-09". */
export function describe(
  c: Pick<Candidate, 'type' | 'amount' | 'currency' | 'date' | 'source' | 'destination'>,
): string {
  const word = c.type === 'deposit' ? 'Deposit' : c.type === 'transfer' ? 'Transfer' : 'Withdrawal';
  const other = c.type === 'deposit' ? c.source : c.destination;
  const preposition = c.type === 'deposit' ? 'from' : 'to';
  return `${word} ${c.amount} ${c.currency}${other ? ` ${preposition} ${other}` : ''} on ${c.date}`;
}
