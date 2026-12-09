import 'server-only';
import { getTransactions } from '@/server/firefly/queries';
import type { Transaction, TransactionSplit } from '@/server/firefly/types';
import type { AgentContext } from './context';

/** One split with the Firefly group it belongs to. */
export interface HistoryRow {
  groupId: string;
  split: TransactionSplit;
}

export interface History {
  rows: HistoryRow[];
  /** More pages exist than were read; the oldest ones are missing. */
  truncated: boolean;
}

/** Firefly pages at 50; this caps one read at 6000 splits. */
export const MAX_HISTORY_PAGES = 120;
const BATCH = 6;

const rowsOf = (data: Transaction[]): HistoryRow[] =>
  data.flatMap((group) =>
    group.attributes.transactions.map((split) => ({ groupId: group.id, split })),
  );

/**
 * Every transaction between two days, newest first, read through Studio's own query layer (so it
 * is the same ledger the report pages see). The caller filters and totals; nothing is cached here.
 */
export async function loadHistory(
  ctx: AgentContext,
  range: { start: string; end: string; type?: 'withdrawal' | 'deposit' | 'transfer' },
  maxPages = MAX_HISTORY_PAGES,
): Promise<History> {
  return ctx.run(async () => {
    const query = (page: number) =>
      getTransactions({ start: range.start, end: range.end, type: range.type, page, limit: 50 });
    const first = await query(1);
    const rows = rowsOf(first.data);
    const total = Math.min(first.meta.pagination?.total_pages ?? 1, maxPages);
    for (let from = 2; from <= total; from += BATCH) {
      const pages = Array.from({ length: Math.min(BATCH, total - from + 1) }, (_, i) => from + i);
      for (const page of await Promise.all(pages.map(query))) rows.push(...rowsOf(page.data));
    }
    return { rows, truncated: (first.meta.pagination?.total_pages ?? 1) > maxPages };
  });
}
