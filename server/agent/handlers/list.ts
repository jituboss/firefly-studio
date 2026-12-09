import 'server-only';
import { ok } from '@/lib/agent/envelope';
import { withinWindow } from '@/lib/agent/scopes';
import type { ToolInput } from '@/lib/agent/tools';
import { getTransactions, searchTransactions } from '@/server/firefly/queries';
import { resolveRangeFromParams } from '@/lib/date-range';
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

  return ctx.run(async () => {
    const range = resolveRangeFromParams(
      { start: input.start, end: input.end, range: input.start ? undefined : 'this-month' },
      ctx.timezone,
    );
    const page = input.query
      ? await searchTransactions(
          [
            input.query,
            input.type ? `type:${input.type}` : '',
            input.start ? `date_after:${input.start}` : '',
            input.end ? `date_before:${input.end}` : '',
          ]
            .filter(Boolean)
            .join(' '),
          input.page,
        )
      : await getTransactions({
          start: range.start,
          end: range.end,
          type: input.type,
          page: input.page,
          limit: input.limit,
        });
    const groups = page.data.slice(0, input.limit);
    const mine = await entriesByGroups(
      ctx.sourceId,
      groups.map((g) => g.id),
    );
    const items = groups.flatMap((group) =>
      group.attributes.transactions.map((split) => ({
        firefly_id: group.id,
        ...(mine.get(group.id) ? { id: mine.get(group.id)!.id } : {}),
        ...summaryFromSplit(split),
      })),
    );
    return done(
      ok(
        `${items.length} transactions${input.query ? ' matching your search' : ` from ${range.start} to ${range.end}`}.`,
        {
          page: input.page,
          total_pages: page.meta.pagination?.total_pages ?? 1,
          items,
        },
      ),
    );
  });
}
