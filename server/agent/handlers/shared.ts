import type { EntrySummary, EntryRef, EnvelopeBody } from '@/lib/agent/envelope';
import type { SplitLike } from '@/lib/agent/patch-plan';
import type { TraceStep } from '@/lib/ingest/types';
import type { HandlerOut } from '../dispatch';
import type { AgentEntryRow } from '../entries';

export const done = (body: EnvelopeBody, trace?: TraceStep[]): HandlerOut => ({ body, trace });

/** A Firefly split as an agent sees an entry. */
export function summaryFromSplit(split: SplitLike & { budget_name?: string | null }): EntrySummary {
  return {
    type: split.type,
    // Firefly pads amounts to twelve places; an agent should see 450.00, not 450.000000000000.
    amount: split.amount.replace(/(\.\d{2})0+$/, '$1'),
    currency: split.currency_code,
    date: split.date.slice(0, 10),
    description: split.description,
    source: split.source_name,
    destination: split.destination_name,
    category: split.category_name,
    budget: split.budget_name ?? null,
    tags: split.tags ?? [],
    ...(split.foreign_amount
      ? { foreign_amount: split.foreign_amount.replace(/(\.\d{2})0+$/, '$1') }
      : {}),
  };
}

export const entryRef = (row: AgentEntryRow, summary?: EntrySummary): EntryRef => ({
  id: row.id,
  firefly_id: row.groupId,
  summary: summary ?? (row.summary as unknown as EntrySummary),
});

/** Case-insensitive lookup of a name in a set, answering the name as Firefly spells it. */
export function canonical(names: ReadonlySet<string> | undefined, wanted: string): string | null {
  if (!names) return wanted;
  const lower = wanted.trim().toLowerCase();
  for (const name of names) if (name.toLowerCase() === lower) return name;
  return null;
}
