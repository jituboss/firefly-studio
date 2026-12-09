import 'server-only';
import { ok } from '@/lib/agent/envelope';
import type { ToolInput } from '@/lib/agent/tools';
import {
  getBillsInRange,
  getBudgetOverviewChart,
  getCashFlowChart,
  getExpenseByBill,
  getExpenseByCategoryScoped,
  getExpenseByDestination,
  getExpenseTotal,
  getExpenseWithoutBudget,
  getIncomeBySource,
  getIncomeTotal,
} from '@/server/firefly/report-queries';
import { getExchangeRates, getNetWorthAccounts } from '@/server/firefly/queries';
import { resolveReportScope } from '@/lib/report-scope';
import {
  buildBillReport,
  buildBreakdown,
  buildBudgetReport,
  buildCashFlow,
  insightTotal,
} from '@/lib/reports';
import { buildRateTable } from '@/lib/budget-currency';
import { accountBucket, summariseNetWorth } from '@/lib/account-summary';
import { addDaysYmd, toIso } from '@/lib/ingest/dates';
import { formatMoney } from '@/lib/money';
import type { AgentContext } from '../context';
import { done } from './shared';

/**
 * Reports are not recomputed here. Each one calls the report pages' own query and builder
 * functions (through `ctx.run`, which points them at this agent's Firefly), so an agent and the
 * page it is quoting cannot disagree.
 */
export async function report(ctx: AgentContext, input: ToolInput<'report'>) {
  return ctx.run(async () => {
    const connection = await ctx.connection();
    const scope = resolveReportScope(
      { range: input.range, start: input.start, end: input.end, currency: input.currency },
      connection.primaryCurrency,
      ctx.timezone,
    );
    const range = { start: scope.start, end: scope.end };
    const currency = scope.currency;
    const money = (amount: string) => formatMoney(amount, { currency });
    const rates = buildRateTable((await getExchangeRates()).data);
    const meta = { period: { start: scope.start, end: scope.end, label: scope.label }, currency };
    const notes = (r: { convertedCurrencies?: string[]; otherCurrencies?: unknown[] }) => ({
      converted_from: r.convertedCurrencies ?? [],
      not_converted: r.otherCurrencies ?? [],
    });

    switch (input.report) {
      case 'balances': {
        const accounts = await getNetWorthAccounts();
        const summary = summariseNetWorth(accounts, currency, rates);
        const rows = accounts
          .filter(
            (a) => accountBucket(a.attributes.type) === 'money' && a.attributes.active !== false,
          )
          .map((a) => ({
            name: a.attributes.name,
            type: a.attributes.type,
            balance: a.attributes.current_balance ?? '0',
            currency: a.attributes.currency_code ?? currency,
          }));
        return done(
          ok(
            `Net worth is ${money(summary.netWorth)} across ${summary.countedAccounts} accounts.`,
            {
              currency,
              net_worth: summary.netWorth,
              assets: summary.assets,
              liabilities: summary.liabilities,
              accounts: rows,
              converted_from: summary.convertedCurrencies,
              not_converted: summary.otherCurrencies,
              rate_as_of: summary.rateAsOf,
            },
          ),
        );
      }
      case 'spending': {
        const [total, byCategory] = await Promise.all([
          getExpenseTotal(range),
          getExpenseByCategoryScoped(range),
        ]);
        const spent = insightTotal(total, currency, rates);
        const rows = buildBreakdown(byCategory, currency, { limit: input.limit }, rates);
        return done(
          ok(`Spent ${money(spent)} (${scope.label}).`, {
            ...meta,
            total: spent,
            by_category: rows.rows,
            ...notes(rows),
          }),
        );
      }
      case 'income': {
        const [total, bySource] = await Promise.all([
          getIncomeTotal(range),
          getIncomeBySource(range),
        ]);
        const earned = insightTotal(total, currency, rates);
        const rows = buildBreakdown(bySource, currency, { limit: input.limit }, rates);
        return done(
          ok(`Earned ${money(earned)} (${scope.label}).`, {
            ...meta,
            total: earned,
            by_source: rows.rows,
            ...notes(rows),
          }),
        );
      }
      case 'top_payees': {
        const rows = buildBreakdown(
          await getExpenseByDestination(range),
          currency,
          { limit: input.limit },
          rates,
        );
        const first = rows.rows[0];
        return done(
          ok(
            first
              ? `Top payee ${first.name} at ${money(first.amount)} (${scope.label}).`
              : `No spending in ${scope.label}.`,
            { ...meta, total: rows.total, payees: rows.rows, ...notes(rows) },
          ),
        );
      }
      case 'cashflow': {
        const flow = buildCashFlow(await getCashFlowChart(range), currency, rates);
        return done(
          ok(
            `Income ${money(flow.totalEarned)}, spending ${money(flow.totalSpent)}, net ${money(flow.net)} (${scope.label}).`,
            {
              ...meta,
              income: flow.totalEarned,
              spending: flow.totalSpent,
              net: flow.net,
              savings_rate_percent: flow.savingsRate,
              months: flow.points.map((p) => ({
                month: p.date,
                income: p.earned,
                spending: p.spent,
                net: p.net,
              })),
              ...notes(flow),
            },
          ),
        );
      }
      case 'budgets': {
        const [overview, unbudgeted] = await Promise.all([
          getBudgetOverviewChart(range),
          getExpenseWithoutBudget(range),
        ]);
        const r = buildBudgetReport(overview, currency, rates);
        const unbudgetedTotal = buildBreakdown(unbudgeted, currency, {}, rates).total;
        return done(
          ok(
            `Spent ${money(r.totalSpent)} of ${money(r.totalBudgeted)} budgeted (${scope.label}).`,
            {
              ...meta,
              budgeted: r.totalBudgeted,
              spent: r.totalSpent,
              overspent: r.totalOverspent,
              unbudgeted_spending: unbudgetedTotal,
              budgets: r.rows,
              ...notes(r),
            },
          ),
        );
      }
      case 'bills':
      case 'dues': {
        const dueWindow = {
          start: toIso(ctx.today()),
          end: input.end ?? toIso(addDaysYmd(ctx.today(), 30)),
        };
        const window = input.report === 'dues' ? dueWindow : range;
        const [bills, actuals] = await Promise.all([
          getBillsInRange(window),
          getExpenseByBill(window),
        ]);
        const r = buildBillReport(bills.data, actuals, currency, rates);
        if (input.report === 'bills') {
          return done(
            ok(`${r.activeCount} active bills, about ${money(r.totalAnnualised)} a year.`, {
              ...meta,
              yearly_cost: r.totalAnnualised,
              paid_in_period: r.totalActual,
              bills: r.rows,
              ...notes(r),
            }),
          );
        }
        const today = dueWindow.start;
        const until = dueWindow.end;
        const due = r.rows
          .filter(
            (row) =>
              row.active &&
              row.nextExpected &&
              row.nextExpected.slice(0, 10) >= today &&
              row.nextExpected.slice(0, 10) <= until,
          )
          .sort((a, b) => (a.nextExpected ?? '').localeCompare(b.nextExpected ?? ''))
          .map((row) => ({
            name: row.name,
            expected: row.expected,
            due: row.nextExpected!.slice(0, 10),
          }));
        return done(
          ok(
            due.length
              ? `${due.length} bill${due.length === 1 ? '' : 's'} due by ${until}; next is ${due[0]!.name} on ${due[0]!.due}.`
              : `Nothing is due by ${until}.`,
            { currency, from: today, to: until, dues: due },
          ),
        );
      }
    }
  });
}
