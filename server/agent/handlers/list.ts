import 'server-only';
import { ok, refused } from '@/lib/agent/envelope';
import { withinWindow } from '@/lib/agent/scopes';
import type { ToolInput } from '@/lib/agent/tools';
import { searchTransactions } from '@/server/firefly/queries';
import type { TransactionSplit } from '@/server/firefly/types';
import { matchesSplit, totalsOf, type SplitRow } from '@/lib/agent/ledger-math';
import { resolveAgentRange } from '@/lib/agent/ranges';
import { addDaysYmd, fromIso, toIso } from '@/lib/ingest/dates';
import { Decimal } from '@/lib/money';
import { loadHistory } from '../history';
import { resolveNameFilters } from './filters';
import type { AgentContext } from '../context';
import { entriesByGroups, listEntries } from '../entries';
import { done, summaryFromSplit } from './shared';
import type { EntrySummary } from '@/lib/agent/envelope';

/** Summaries stored before amounts were tidied still carry Firefly's twelve places. */
const tidy = (s: EntrySummary): EntrySummary => ({
  ...s,
  amount: s.amount.replace(/(\.\d{2})0+$/, '$1'),
});

export async function list(ctx: AgentContext, input: ToolInput<'list'>) {
  if (input.scope === 'mine') {
    const rows = (await listEntries(ctx.sourceId, input.page * input.limit)).slice(
      (input.page - 1) * input.limit,
    );
    const items = rows.map((row) => ({
      id: row.id,
      firefly_id: row.groupId,
      state: row.state,
      recorded_at: row.createdAt.toISOString(),
      can_change: row.state === 'active' && withinWindow(row.createdAt, ctx.settings.windowDays),
      summary: tidy(row.summary as unknown as EntrySummary),
    }));
    return done(ok(`${items.length} entries recorded by this agent.`, { page: input.page, items }));
  }

  const range = resolveAgentRange(
    {
      range: input.range,
      // A lone `start` runs to today; a lone `end` starts at the beginning of its month.
      start: input.start ?? (input.end && !input.range ? `${input.end.slice(0, 7)}-01` : undefined),
      end: input.end ?? (input.start && !input.range ? toIso(ctx.today()) : undefined),
    },
    ctx.today(),
    ctx.timezone,
  );
  if (!range)
    return done(refused('invalid_input', `“${input.range}” is not a period this API knows.`));

  const currency = (await ctx.connection()).primaryCurrency;
  const resolved = await resolveNameFilters(
    ctx,
    { account: input.account, payee: input.payee, category: input.category, budget: input.budget },
    currency,
  );
  if ('refusal' in resolved) return done(resolved.refusal);

  // Everything in the period (up to the read limit), so the totals describe the whole matching set,
  // not the page; the page is cut from it afterwards.
  let truncated = false;
  let found: { groupId: string; split: SplitRow & TransactionSplit }[];
  if (input.query) {
    const pages = await ctx.run(async () => {
      const query = [
        input.query,
        input.type ? `type:${input.type}` : '',
        `date_after:${toIso(addDaysYmd(fromIso(range.start)!, -1))}`,
        `date_before:${toIso(addDaysYmd(fromIso(range.end)!, 1))}`,
      ]
        .filter(Boolean)
        .join(' ');
      const first = await searchTransactions(query, 1);
      const all = [...first.data];
      const total = Math.min(first.meta.pagination?.total_pages ?? 1, 40);
      for (let page = 2; page <= total; page += 1)
        all.push(...(await searchTransactions(query, page)).data);
      truncated = (first.meta.pagination?.total_pages ?? 1) > 40;
      return all;
    });
    found = pages.flatMap((group) =>
      group.attributes.transactions.map((split) => ({ groupId: group.id, split })),
    );
  } else {
    const history = await loadHistory(ctx, {
      start: range.start,
      end: range.end,
      type: input.type,
    });
    truncated = history.truncated;
    found = history.rows;
  }

  const filter = {
    ...resolved.filter,
    ...(input.type ? { type: input.type } : {}),
    ...(input.tag ? { tag: input.tag } : {}),
    ...(input.min_amount ? { minAmount: input.min_amount } : {}),
    ...(input.max_amount ? { maxAmount: input.max_amount } : {}),
    ...(input.description_contains ? { descriptionContains: input.description_contains } : {}),
  };
  const matched = found.filter(
    (row) =>
      row.split.date.slice(0, 10) >= range.start &&
      row.split.date.slice(0, 10) <= range.end &&
      matchesSplit(row.split, filter),
  );
  matched.sort((a, b) =>
    input.sort === 'amount_desc'
      ? new Decimal(b.split.amount).abs().cmp(new Decimal(a.split.amount).abs())
      : b.split.date.localeCompare(a.split.date) ||
        b.split.transaction_journal_id.localeCompare(a.split.transaction_journal_id),
  );
  const totals = totalsOf(matched.map((row) => row.split));
  const pageRows = matched.slice((input.page - 1) * input.limit, input.page * input.limit);
  const mine = await entriesByGroups(ctx.sourceId, [...new Set(pageRows.map((r) => r.groupId))]);
  const items = pageRows.map(({ groupId, split }) => ({
    firefly_id: groupId,
    ...(mine.get(groupId) ? { id: mine.get(groupId)!.id } : {}),
    ...summaryFromSplit(split),
    reconciled: split.reconciled,
  }));
  const sums = Object.entries(totals.by_type)
    .flatMap(([type, byCurrency]) =>
      Object.entries(byCurrency).map(([code, sum]) => `${type} ${sum} ${code}`),
    )
    .join(', ');
  return done(
    ok(
      `${totals.count} transaction${totals.count === 1 ? '' : 's'} from ${range.start} to ${range.end}${sums ? ` (${sums})` : ''}; showing ${items.length}.`,
      {
        period: range,
        page: input.page,
        total_pages: Math.max(1, Math.ceil(totals.count / input.limit)),
        totals,
        items,
        ...(truncated ? { truncated: true } : {}),
      },
    ),
  );
}
