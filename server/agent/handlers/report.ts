import 'server-only';
import { ok, refused, type EnvelopeBody } from '@/lib/agent/envelope';
import type { ToolInput } from '@/lib/agent/tools';
import {
  filterSplits,
  toInsightRows,
  totalsOf,
  money2,
  type GroupBy,
} from '@/lib/agent/ledger-math';
import {
  lastDayOfMonth,
  monthStartBack,
  previousSpan,
  resolveAgentRange,
} from '@/lib/agent/ranges';
import { summariseAccounts } from '@/lib/agent/accounts-report';
import { moneyKind } from '@/lib/account-summary';
import { Decimal, toDecimal } from '@/lib/money';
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
import {
  getAccountBalanceOn,
  getAllBills,
  getBudgets,
  getExchangeRates,
  getNetWorthAccounts,
} from '@/server/firefly/queries';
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
import { loadHistory } from '../history';
import { loadDetected } from '../detected';
import { resolveNameFilters } from './filters';
import { done } from './shared';

/**
 * Reports are not recomputed here. Each one calls the report pages' own query and builder
 * functions (through `ctx.run`, which points them at this agent's Firefly), so an agent and the
 * page it is quoting cannot disagree.
 */
export async function report(ctx: AgentContext, input: ToolInput<'report'>) {
  return ctx.run(async () => {
    const connection = await ctx.connection();
    const resolved = resolveAgentRange(
      { range: input.range, start: input.start, end: input.end },
      ctx.today(),
      ctx.timezone,
    );
    if (!resolved) {
      return done(refused('invalid_input', `“${input.range}” is not a period this API knows.`));
    }
    const scope = {
      ...resolveReportScope(
        { start: resolved.start, end: resolved.end, currency: input.currency },
        connection.primaryCurrency,
        ctx.timezone,
      ),
      label: resolved.label,
    };
    const range = { start: scope.start, end: scope.end };
    const currency = scope.currency;
    const money = (amount: string) => formatMoney(amount, { currency });
    const rates = buildRateTable((await getExchangeRates()).data);
    const meta = { period: { start: scope.start, end: scope.end, label: scope.label }, currency };
    const notes = (r: { convertedCurrencies?: string[]; otherCurrencies?: unknown[] }) => ({
      converted_from: r.convertedCurrencies ?? [],
      not_converted: r.otherCurrencies ?? [],
    });

    const filtered =
      (input.report === 'spending' || input.report === 'income' || input.report === 'top_payees') &&
      !!(input.category || input.payee || input.budget || input.account || input.group_by);
    if (filtered) {
      return filteredReport(ctx, input, { scope, currency, rates, money, meta });
    }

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
        const auto = new Map(
          (await getBudgets(range.start, range.end)).data.map((b) => [
            b.attributes.name,
            b.attributes.auto_budget_type ?? 'none',
          ]),
        );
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
              budgets: r.rows.map((row) => ({
                ...row,
                limit: row.budgeted,
                auto_budget: auto.get(row.name) ?? 'none',
              })),
              ...notes(r),
            },
          ),
        );
      }
      case 'liabilities':
      case 'networth':
        return accountsReport(ctx, input.report, { currency, rates, money });
      case 'compare':
        return compareReport(ctx, input, { scope, currency, rates, money });
      case 'monthly':
        return monthlyReport(ctx, input, { currency, rates, money });
      case 'annual':
      case 'inactive':
        return billsReport(ctx, input, { currency, rates, money });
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

// ── helpers for the report kinds that are not a single insight call ─────────────────────────────

type Rates = ReturnType<typeof buildRateTable>;
interface Env {
  currency: string;
  rates: Rates;
  money: (amount: string) => string;
}
interface Scoped extends Env {
  scope: { start: string; end: string; label: string };
}

const percentChange = (now: Decimal, before: Decimal): number | null =>
  before.isZero()
    ? null
    : Math.round(now.minus(before).div(before.abs()).times(1000).toNumber()) / 10;

/** `spending`, `income` and `top_payees` with a filter or a grouping: summed from the transactions. */
async function filteredReport(
  ctx: AgentContext,
  input: ToolInput<'report'>,
  env: Scoped & { meta: Record<string, unknown> },
) {
  const { scope, currency, rates, money } = env;
  const resolved = await resolveNameFilters(
    ctx,
    { account: input.account, payee: input.payee, category: input.category, budget: input.budget },
    currency,
  );
  if ('refusal' in resolved) return done(resolved.refusal);
  const income = input.report === 'income';
  const history = await loadHistory(ctx, {
    start: scope.start,
    end: scope.end,
    type: income ? 'deposit' : 'withdrawal',
  });
  const picked = filterSplits(
    history.rows.map((r) => r.split),
    { ...resolved.filter, type: income ? 'deposit' : 'withdrawal' },
  );
  const by: GroupBy = input.group_by ?? (input.report === 'spending' ? 'category' : 'payee');
  const rows = toInsightRows(picked, by);
  const total = insightTotal(rows, currency, rates);
  const breakdown = buildBreakdown(
    rows,
    currency,
    by === 'month' ? {} : { limit: input.limit },
    rates,
  );
  const groups =
    by === 'month'
      ? [...breakdown.rows].sort((a, b) => a.name.localeCompare(b.name))
      : breakdown.rows;
  const word = income ? 'Earned' : 'Spent';
  const applied = Object.entries(resolved.applied)
    .map(([k, v]) => `${k} “${v}”`)
    .join(', ');
  return done(
    ok(
      `${word} ${money(total)} (${scope.label}${applied ? `, ${applied}` : ''}) across ${picked.length} transaction${picked.length === 1 ? '' : 's'}.`,
      {
        ...env.meta,
        total,
        count: picked.length,
        group_by: by,
        groups,
        filters: resolved.applied,
        by_currency: totalsOf(picked).by_type,
        converted_from: breakdown.convertedCurrencies,
        not_converted: breakdown.unconvertible,
        ...(history.truncated ? { truncated: true } : {}),
      },
    ),
  );
}

/** `liabilities` (what is owed, cards vs loans) and `networth` (assets minus what is owed). */
async function accountsReport(
  ctx: AgentContext,
  kind: 'liabilities' | 'networth',
  env: Env,
): Promise<{ body: EnvelopeBody }> {
  const { currency, rates, money } = env;
  const sum = summariseAccounts(
    await getNetWorthAccounts(),
    currency,
    rates,
    ctx.settings.cardDueDays,
    ctx.today(),
  );
  if (kind === 'networth') {
    return done(
      ok(
        `Net worth is ${money(sum.net.toString())}: ${money(sum.assets.toString())} in assets less ${money(sum.owed.toString())} owed.`,
        {
          currency,
          net_worth: money2(sum.net),
          assets: money2(sum.assets),
          liabilities: money2(sum.owed),
          accounts: sum.lines,
          includes:
            'Every active asset and liability account that Firefly counts toward net worth, in your currency at the latest stored rate; what is owed on cards and loans is subtracted.',
          excluded_accounts: sum.excluded,
          converted_from: sum.convertedFrom,
          not_converted: sum.notConverted,
        },
      ),
    );
  }
  const cards = sum.lines.filter((l) => l.kind === 'credit');
  const loans = sum.lines.filter((l) => l.kind === 'loan');
  const total = sum.cardsOwed.plus(sum.loansOwed);
  return done(
    ok(
      cards.length + loans.length
        ? `You owe ${money(total.toString())}: ${money(sum.cardsOwed.toString())} on ${cards.length} card${cards.length === 1 ? '' : 's'} and ${money(sum.loansOwed.toString())} on ${loans.length} loan${loans.length === 1 ? '' : 's'}.`
        : 'You owe nothing on any card or loan.',
      {
        currency,
        total_owed: money2(total),
        cards_owed: money2(sum.cardsOwed),
        loans_owed: money2(sum.loansOwed),
        cards,
        loans,
        converted_from: sum.convertedFrom,
        not_converted: sum.notConverted,
      },
    ),
  );
}

/** One period against another: totals, and what moved most. */
async function compareReport(ctx: AgentContext, input: ToolInput<'report'>, env: Scoped) {
  const { scope, currency, rates, money } = env;
  const against = input.against
    ? resolveAgentRange({ range: input.against }, ctx.today(), ctx.timezone)
    : previousSpan(scope);
  if (!against) {
    return done(refused('invalid_input', `“${input.against}” is not a period this API knows.`));
  }
  const side = async (r: { start: string; end: string }) => {
    const [spent, earned, categories, payees] = await Promise.all([
      getExpenseTotal(r),
      getIncomeTotal(r),
      getExpenseByCategoryScoped(r),
      getExpenseByDestination(r),
    ]);
    const spending = toDecimal(insightTotal(spent, currency, rates));
    const income = toDecimal(insightTotal(earned, currency, rates));
    const rowsOf = (entries: Parameters<typeof buildBreakdown>[0]) =>
      new Map(
        buildBreakdown(entries, currency, {}, rates).rows.map((row) => [
          row.name,
          toDecimal(row.amount),
        ]),
      );
    return { spending, income, categories: rowsOf(categories), payees: rowsOf(payees) };
  };
  const [a, b] = await Promise.all([side(scope), side(against)]);
  const movers = (now: Map<string, Decimal>, before: Map<string, Decimal>) =>
    [...new Set([...now.keys(), ...before.keys()])]
      .map((name) => {
        const x = now.get(name) ?? toDecimal(0);
        const y = before.get(name) ?? toDecimal(0);
        return {
          name,
          current: money2(x),
          previous: money2(y),
          change: money2(x.minus(y)),
          percent: percentChange(x, y),
          by: x.minus(y),
        };
      })
      .sort((p, q) => q.by.abs().cmp(p.by.abs()))
      .slice(0, input.limit)
      .map(({ by: _by, ...row }) => {
        void _by;
        return row;
      });
  const change = (x: Decimal, y: Decimal) => ({
    amount: money2(x.minus(y)),
    percent: percentChange(x, y),
  });
  const netA = a.income.minus(a.spending);
  const netB = b.income.minus(b.spending);
  const categoryMovers = movers(a.categories, b.categories);
  const diff = a.spending.minus(b.spending);
  const top = categoryMovers[0];
  return done(
    ok(
      `Spending in ${scope.label} was ${money(a.spending.toString())}, ${diff.isZero() ? 'the same as' : `${money(diff.abs().toString())} ${diff.gt(0) ? 'more' : 'less'} than`} ${against.label} (${money(b.spending.toString())})${
        top && !toDecimal(top.change).isZero()
          ? `. Biggest move: ${top.name} ${toDecimal(top.change).gt(0) ? 'up' : 'down'} ${money(toDecimal(top.change).abs().toString())}`
          : ''
      }.`,
      {
        currency,
        current: {
          start: scope.start,
          end: scope.end,
          label: scope.label,
          spending: money2(a.spending),
          income: money2(a.income),
          net: money2(netA),
        },
        previous: {
          start: against.start,
          end: against.end,
          label: against.label,
          spending: money2(b.spending),
          income: money2(b.income),
          net: money2(netB),
        },
        change: {
          spending: change(a.spending, b.spending),
          income: change(a.income, b.income),
          net: change(netA, netB),
        },
        category_movers: categoryMovers,
        payee_movers: movers(a.payees, b.payees),
      },
    ),
  );
}

/** `monthly`: a month-by-month series, or each card's balance owed at the end of each month. */
async function monthlyReport(ctx: AgentContext, input: ToolInput<'report'>, env: Env) {
  const { currency, rates, money } = env;
  const today = ctx.today();
  const first = monthStartBack(today, input.months - 1);
  const range = {
    start: `${first.y}-${String(first.m).padStart(2, '0')}-01`,
    end: `${today.y}-${String(today.m).padStart(2, '0')}-${lastDayOfMonth(today.y, today.m)}`,
  };

  if (input.what === 'card_dues') {
    const cards = (await getNetWorthAccounts()).filter(
      (a) => a.attributes.active !== false && moneyKind(a) === 'credit',
    );
    const months = Array.from({ length: input.months }, (_, i) => {
      const at = monthStartBack(today, input.months - 1 - i);
      const last = lastDayOfMonth(at.y, at.m);
      const pad = (n: number) => String(n).padStart(2, '0');
      const monthEnd = `${at.y}-${pad(at.m)}-${pad(last)}`;
      const todayIso = `${today.y}-${pad(today.m)}-${pad(today.d)}`;
      return { month: `${at.y}-${pad(at.m)}`, on: monthEnd > todayIso ? todayIso : monthEnd };
    });
    const series = await Promise.all(
      cards.slice(0, 10).map(async (card) => {
        const points = [];
        for (let i = 0; i < months.length; i += 6) {
          points.push(
            ...(await Promise.all(
              months.slice(i, i + 6).map(async (m) => {
                const at = await getAccountBalanceOn(card.id, m.on);
                const balance = toDecimal(at.data.attributes.current_balance ?? '0');
                return {
                  month: m.month,
                  as_of: m.on,
                  owed: money2(Decimal.max(0, balance.negated())),
                };
              }),
            )),
          );
        }
        return {
          name: card.attributes.name,
          currency: (card.attributes.currency_code ?? currency).toUpperCase(),
          months: points,
        };
      }),
    );
    return done(
      ok(
        series.length
          ? `Balance owed at each month end for ${series.length} card${series.length === 1 ? '' : 's'}, last ${input.months} months.`
          : 'There are no credit cards.',
        {
          currency,
          what: 'card_dues',
          note: 'Owed is the card’s balance at the end of each month (the current month: today), the figure a statement would carry.',
          cards: series,
        },
      ),
    );
  }

  const flow = buildCashFlow(await getCashFlowChart(range), currency, rates);
  const n = Math.max(1, flow.points.length);
  const avgSpent = toDecimal(flow.totalSpent).div(n);
  const avgEarned = toDecimal(flow.totalEarned).div(n);
  return done(
    ok(
      `Last ${input.months} months: income ${money(flow.totalEarned)}, spending ${money(flow.totalSpent)}, net ${money(flow.net)}; about ${money(avgSpent.toString())} spent a month.`,
      {
        currency,
        period: { start: range.start, end: range.end },
        what: 'cashflow',
        income: flow.totalEarned,
        spending: flow.totalSpent,
        net: flow.net,
        average_income: money2(avgEarned),
        average_spending: money2(avgSpent),
        months: flow.points.map((p) => ({
          month: p.date,
          income: p.earned,
          spending: p.spent,
          net: p.net,
        })),
        converted_from: flow.convertedCurrencies,
        not_converted: flow.otherCurrencies,
      },
    ),
  );
}

/** `annual` (what the recurring charges cost over a year) and `inactive` (what stopped, and what that saves). */
async function billsReport(ctx: AgentContext, input: ToolInput<'report'>, env: Env) {
  const { currency, rates, money } = env;
  const bills = await getAllBills();
  const r = buildBillReport(bills.data, [], currency, rates);
  const per = (annualised: string) => ({
    monthly_cost: money2(toDecimal(annualised).div(12)),
    yearly_cost: money2(annualised),
  });
  if (input.report === 'annual') {
    const items = r.rows
      .filter((row) => row.active)
      .map((row) => ({
        name: row.name,
        repeats: row.repeatFreq,
        per_charge: money2(row.expected),
        ...per(row.annualised),
      }))
      .sort((a, b) => toDecimal(b.yearly_cost).cmp(toDecimal(a.yearly_cost)));
    return done(
      ok(
        items.length
          ? `${items.length} recurring charge${items.length === 1 ? '' : 's'} cost${items.length === 1 ? 's' : ''} about ${money(r.totalAnnualised)} a year (${money(toDecimal(r.totalAnnualised).div(12).toString())} a month).`
          : 'There are no active bills.',
        {
          currency,
          monthly_total: money2(toDecimal(r.totalAnnualised).div(12)),
          yearly_total: money2(r.totalAnnualised),
          charges: items,
          converted_from: r.convertedCurrencies,
        },
      ),
    );
  }

  const deactivated = r.rows
    .filter((row) => !row.active)
    .map((row) => ({
      name: row.name,
      repeats: row.repeatFreq,
      per_charge: money2(row.expected),
      ...per(row.annualised),
    }));
  const found = await loadDetected(ctx, { months: 24, minOccurrences: 3, tolerancePercent: 15 });
  const stopped = found.detected.series
    .filter((s) => s.status === 'stopped')
    .map((s) => ({
      name: s.payee,
      repeats: s.cadence,
      per_charge: s.typical_amount,
      last_charged: s.last_charged,
      currency: s.currency,
      monthly_cost: s.monthly_cost,
      yearly_cost: s.yearly_cost,
    }));
  const savedMonthly = deactivated
    .reduce((t, row) => t.plus(row.monthly_cost), toDecimal(0))
    .plus(
      stopped
        .filter((s) => s.currency === currency.toUpperCase())
        .reduce((t, row) => t.plus(row.monthly_cost), toDecimal(0)),
    );
  return done(
    ok(
      deactivated.length + stopped.length
        ? `${deactivated.length} deactivated bill${deactivated.length === 1 ? '' : 's'} and ${stopped.length} charge${stopped.length === 1 ? '' : 's'} that stopped, saving about ${money(savedMonthly.toString())} a month.`
        : 'Nothing has been deactivated or stopped charging.',
      {
        currency,
        monthly_saved: money2(savedMonthly),
        yearly_saved: money2(savedMonthly.times(12)),
        deactivated,
        stopped_charging: stopped,
      },
    ),
  );
}
