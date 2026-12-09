import 'server-only';
import { ok, refused, type EnvelopeBody } from '@/lib/agent/envelope';
import type { ToolInput } from '@/lib/agent/tools';
import {
  filterSplits,
  round1,
  toInsightRows,
  totalsOf,
  money2,
  withoutCardPayments,
  type GroupBy,
  type SplitRow,
} from '@/lib/agent/ledger-math';
import { cardNames, classifyLiability } from '@/lib/agent/liabilities';
import {
  composeFlow,
  excludedNote,
  monthsOf,
  unconvertedOf,
  unusedBudgets,
  type ExcludedNote,
} from '@/lib/agent/report-math';
import { convert } from '@/lib/fx';
import { loadSpending } from '../spend';
import {
  lastDayOfMonth,
  monthStartBack,
  previousSpan,
  clipToSpan,
  resolveAgentRange,
} from '@/lib/agent/ranges';
import { summariseAccounts } from '@/lib/agent/accounts-report';
import { Decimal, toDecimal } from '@/lib/money';
import {
  getBillsInRange,
  getBudgetLimitsInRange,
  getBudgetOverviewChart,
  getExpenseByBill,
  getExpenseWithoutBudget,
  getIncomeBySource,
  getIncomeTotal,
} from '@/server/firefly/report-queries';
import {
  getAccountBalanceOn,
  getAccountsSafe,
  getAllBills,
  getBudgets,
  getExchangeRates,
  getNetWorthAccounts,
} from '@/server/firefly/queries';
import { resolveReportScope } from '@/lib/report-scope';
import { buildBillReport, buildBreakdown, buildBudgetReport, insightTotal } from '@/lib/reports';
import { buildRateTable } from '@/lib/budget-currency';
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
    const notes = (r: { convertedCurrencies?: string[]; unconvertible?: string[] }) => ({
      converted_from: r.convertedCurrencies ?? [],
      not_converted: [] as { currency: string; amount: string }[],
      ...(r.unconvertible?.length ? { unconvertible_currencies: r.unconvertible } : {}),
    });
    void notes;
    const include = input.include_card_payments;

    const filtered =
      (input.report === 'spending' || input.report === 'income' || input.report === 'top_payees') &&
      !!(input.category || input.payee || input.budget || input.account || input.group_by);
    if (filtered) {
      return filteredReport(ctx, input, { scope, currency, rates, money, meta, include });
    }

    switch (input.report) {
      case 'balances': {
        const accounts = (await getNetWorthAccounts()).filter(
          (a) =>
            (a.attributes.type === 'asset' || a.attributes.type === 'cash') &&
            a.attributes.active !== false &&
            a.attributes.account_role !== 'ccAsset',
        );
        let spendable = toDecimal(0);
        let savings = toDecimal(0);
        const from = new Set<string>();
        const skipped: { name: string; currency: string; balance: string }[] = [];
        const rows = accounts.map((a) => {
          const own = (a.attributes.currency_code ?? currency).toUpperCase();
          const balance = a.attributes.current_balance ?? '0';
          const isSavings = a.attributes.account_role === 'savingAsset';
          const inTarget = own === currency ? balance : convert(balance, own, currency, rates);
          if (inTarget === null)
            skipped.push({ name: a.attributes.name, currency: own, balance: money2(balance) });
          else {
            if (own !== currency) from.add(own);
            if (isSavings) savings = savings.plus(inTarget);
            else spendable = spendable.plus(inTarget);
          }
          return {
            name: a.attributes.name,
            group: isSavings ? ('savings' as const) : ('spendable' as const),
            type: a.attributes.type,
            role: a.attributes.account_role,
            balance: money2(balance),
            currency: own,
          };
        });
        return done(
          ok(
            `Spendable ${money(spendable.toString())}, savings ${money(savings.toString())} across ${rows.length} account${rows.length === 1 ? '' : 's'}.`,
            {
              currency,
              spendable_total: money2(spendable),
              savings_total: money2(savings),
              total: money2(spendable.plus(savings)),
              accounts: rows,
              note: 'Asset accounts only. Cards and loans are in `liabilities`; assets less what is owed is `networth`.',
              converted_from: [...from].sort(),
              not_converted: skipped,
            },
          ),
        );
      }
      case 'spending': {
        const set = await loadSpending(ctx, range, include);
        const rows = toInsightRows(set.kept, 'category');
        const spent = insightTotal(rows, currency, rates);
        const breakdown = buildBreakdown(rows, currency, { limit: input.limit }, rates);
        const note = excludedNote(set.excluded);
        return done(
          ok(`Spent ${money(spent)} (${scope.label}).${excludedSentence(note)}`, {
            ...meta,
            total: spent,
            by_category: breakdown.rows,
            ...exclusionData(note, include),
            converted_from: breakdown.convertedCurrencies,
            not_converted: unconvertedOf(rows, currency, rates),
            ...(set.truncated ? { truncated: true } : {}),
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
            converted_from: rows.convertedCurrencies,
            not_converted: unconvertedOf(
              total.map((t) => ({
                difference: t.difference,
                currency_code: t.currency_code ?? '',
              })),
              currency,
              rates,
            ),
          }),
        );
      }
      case 'top_payees': {
        const set = await loadSpending(ctx, range, include);
        const rows = buildBreakdown(
          toInsightRows(set.kept, 'payee'),
          currency,
          { limit: input.limit },
          rates,
        );
        const first = rows.rows[0];
        const note = excludedNote(set.excluded);
        return done(
          ok(
            (first
              ? `Top payee ${first.name} at ${money(first.amount)} (${scope.label}).`
              : `No spending in ${scope.label}.`) + excludedSentence(note),
            {
              ...meta,
              total: rows.total,
              payees: rows.rows,
              ...exclusionData(note, include),
              converted_from: rows.convertedCurrencies,
              not_converted: unconvertedOf(toInsightRows(set.kept, 'payee'), currency, rates),
            },
          ),
        );
      }
      case 'cashflow': {
        const flow = await flowSeries(ctx, range, { currency, rates }, include);
        return done(
          ok(
            `Income ${money(flow.income)}, spending ${money(flow.spending)}, net ${money(flow.net)} (${scope.label}).${excludedSentence(flow.excluded)}`,
            {
              ...meta,
              income: flow.income,
              spending: flow.spending,
              net: flow.net,
              savings_rate_percent: flow.savingsRate,
              months: flow.months,
              ...exclusionData(flow.excluded, include),
              converted_from: flow.convertedFrom,
              not_converted: flow.notConverted,
            },
          ),
        );
      }
      case 'budgets': {
        const [overview, unbudgeted, budgetList, limits] = await Promise.all([
          getBudgetOverviewChart(range),
          getExpenseWithoutBudget(range),
          getBudgets(range.start, range.end),
          getBudgetLimitsInRange(range),
        ]);
        const r = buildBudgetReport(overview, currency, rates);
        const auto = new Map(
          budgetList.data.map((b) => [b.attributes.name, b.attributes.auto_budget_type ?? 'none']),
        );
        const unbudgetedTotal = buildBreakdown(unbudgeted, currency, {}, rates).total;
        // Firefly's overview leaves out a budget nothing was spent against; one with a limit is
        // still a budget, and its limit still counts toward what is budgeted.
        const extra = unusedBudgets(
          r.rows.map((row) => row.name),
          budgetList.data.map((b) => ({ id: b.id, name: b.attributes.name })),
          limits.data.map((l) => ({
            budgetId: l.attributes.budget_id,
            amount: l.attributes.amount,
            currency: l.attributes.currency_code ?? currency,
          })),
          currency,
          rates,
        );
        const budgeted = toDecimal(r.totalBudgeted).plus(
          extra.reduce((t, row) => t.plus(row.budgeted), toDecimal(0)),
        );
        const allRows = [...r.rows.map((row) => ({ ...row, usage: round1(row.usage) })), ...extra];
        return done(
          ok(
            `Spent ${money(r.totalSpent)} of ${money(budgeted.toString())} budgeted (${scope.label}).`,
            {
              ...meta,
              budgeted: money2(budgeted),
              spent: r.totalSpent,
              overspent: r.totalOverspent,
              unbudgeted_spending: unbudgetedTotal,
              budgets: allRows.map((row) => ({
                ...row,
                budgeted: row.budgeted.toString(),
                limit: row.budgeted.toString(),
                auto_budget: auto.get(row.name) ?? 'none',
              })),
              converted_from: r.convertedCurrencies,
              not_converted: r.otherCurrencies.map((c) => ({ currency: c, amount: null })),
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
      case 'bills': {
        const [bills, actuals] = await Promise.all([
          getBillsInRange(range),
          getExpenseByBill(range),
        ]);
        const r = buildBillReport(bills.data, actuals, currency, rates);
        return done(
          ok(`${r.activeCount} active bills, about ${money(r.totalAnnualised)} a year.`, {
            ...meta,
            yearly_cost: r.totalAnnualised,
            paid_in_period: r.totalActual,
            bills: r.rows.map(({ repeatFreq, nextExpected, ...row }) => ({
              ...row,
              repeat_freq: repeatFreq,
              next_expected: nextExpected ? nextExpected.slice(0, 10) : null,
            })),
            converted_from: r.convertedCurrencies,
          }),
        );
      }
      case 'dues': {
        const from = toIso(ctx.today());
        const until = input.end ?? toIso(addDaysYmd(ctx.today(), 30));
        const sum = summariseAccounts(
          await getNetWorthAccounts(),
          currency,
          rates,
          ctx.settings.liabilities,
          ctx.today(),
          { allActive: true },
        );
        const cards = sum.lines
          .filter(
            (l) =>
              l.type === 'card' &&
              l.next_due &&
              l.next_due <= until &&
              toDecimal(l.owed ?? '0').gt(0),
          )
          .sort((a, b) => (a.next_due ?? '').localeCompare(b.next_due ?? ''))
          .map((l) => ({
            name: l.name,
            owed: l.owed,
            currency: l.currency,
            limit: l.limit,
            available: l.available,
            due_day: l.due_day,
            due: l.next_due,
          }));
        const [bills, actuals] = await Promise.all([
          getBillsInRange({ start: from, end: until }),
          getExpenseByBill({ start: from, end: until }),
        ]);
        const r = buildBillReport(bills.data, actuals, currency, rates);
        const billsDue = r.rows
          .filter(
            (row) =>
              row.active &&
              row.nextExpected &&
              row.nextExpected.slice(0, 10) >= from &&
              row.nextExpected.slice(0, 10) <= until,
          )
          .sort((a, b) => (a.nextExpected ?? '').localeCompare(b.nextExpected ?? ''))
          .map((row) => ({
            name: row.name,
            expected: row.expected,
            due: row.nextExpected!.slice(0, 10),
          }));
        const noDay = sum.lines.filter(
          (l) => l.type === 'card' && !l.due_day && toDecimal(l.owed ?? '0').gt(0),
        );
        return done(
          ok(
            cards.length
              ? `${cards.length} card payment${cards.length === 1 ? '' : 's'} due by ${until}; next is ${cards[0]!.name} on ${cards[0]!.due} (${money(cards[0]!.owed ?? '0')} owed).`
              : `No card payment is due by ${until}.`,
            {
              currency,
              from,
              to: until,
              dues: cards,
              bills_due: billsDue,
              cards_without_due_day: noDay.map((l) => l.name),
            },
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

const excludedSentence = (note: ExcludedNote): string =>
  note.count
    ? ` Left out ${note.count} card payment${note.count === 1 ? '' : 's'} (${Object.entries(
        note.by_currency,
      )
        .map(([code, v]) => formatMoney(v, { currency: code }))
        .join(
          ', ',
        )}): they pay off purchases already counted. Send include_card_payments to count them.`
    : '';

const exclusionData = (note: ExcludedNote, include: boolean) =>
  include
    ? { card_payments_included: true }
    : { excluded_card_payments: note, card_payments_included: false };

/**
 * Income, spending and net for a period, month by month. Income is the same Firefly insight the
 * `income` report totals, and spending the same rows the `spending` report totals, so the three
 * reports agree to the cent.
 */
async function flowSeries(
  ctx: AgentContext,
  range: { start: string; end: string },
  env: { currency: string; rates: Rates },
  include: boolean,
) {
  const months = monthsOf(range);
  const [incomeAll, spending, perMonth] = await Promise.all([
    getIncomeTotal(range),
    loadSpending(ctx, range, include),
    Promise.all(months.map((m) => getIncomeTotal({ start: m.start, end: m.end }))),
  ]);
  return {
    ...composeFlow({
      months,
      incomeAll,
      incomeByMonth: perMonth,
      spending: spending.kept,
      currency: env.currency,
      rates: env.rates,
    }),
    excluded: excludedNote(spending.excluded),
    truncated: spending.truncated,
  };
}

/** `spending`, `income` and `top_payees` with a filter or a grouping: summed from the transactions. */
async function filteredReport(
  ctx: AgentContext,
  input: ToolInput<'report'>,
  env: Scoped & { meta: Record<string, unknown>; include: boolean },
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
  // Payments to a card are not spending, unless the caller asked for that card by name.
  const split =
    income || env.include || input.payee
      ? { kept: picked, excluded: [] as SplitRow[] }
      : withoutCardPayments(
          picked,
          cardNames(
            (await ctx.run(() => getAccountsSafe({ type: 'liabilities', limit: 300 }))).data,
            ctx.settings.liabilities,
          ),
          new Set(ctx.settings.paymentCategories.map((c) => c.trim().toLowerCase())),
        );
  const note = excludedNote(split.excluded);
  const by: GroupBy = input.group_by ?? (input.report === 'spending' ? 'category' : 'payee');
  const rows = toInsightRows(split.kept, by);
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
      `${word} ${money(total)} (${scope.label}${applied ? `, ${applied}` : ''}) across ${split.kept.length} transaction${split.kept.length === 1 ? '' : 's'}.${excludedSentence(note)}`,
      {
        ...env.meta,
        total,
        count: split.kept.length,
        ...(income ? {} : exclusionData(note, env.include)),
        group_by: by,
        groups,
        filters: resolved.applied,
        by_currency: totalsOf(split.kept).by_type,
        converted_from: breakdown.convertedCurrencies,
        not_converted: unconvertedOf(rows, currency, rates),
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
    ctx.settings.liabilities,
    ctx.today(),
    { allActive: kind === 'liabilities' },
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
  const liabilities = sum.lines.filter((l) => l.side === 'liability');
  const cards = liabilities.filter((l) => l.type === 'card');
  const loans = liabilities.filter((l) => l.type !== 'card');
  const total = sum.owed;
  const limit = cards.reduce((t, l) => (l.limit ? t.plus(l.limit) : t), toDecimal(0));
  return done(
    ok(
      liabilities.length
        ? `You owe ${money(total.toString())}: ${money(sum.cardsOwed.toString())} on ${cards.length} card${cards.length === 1 ? '' : 's'} and ${money(sum.loansOwed.toString())} on ${loans.length} loan${loans.length === 1 ? '' : 's'}.`
        : 'You owe nothing on any card or loan.',
      {
        currency,
        total_owed: money2(total),
        cards_owed: money2(sum.cardsOwed),
        loans_owed: money2(sum.loansOwed),
        ...(limit.gt(0)
          ? {
              cards_limit: money2(limit),
              cards_available: money2(Decimal.max(0, limit.minus(sum.cardsOwed))),
            }
          : {}),
        cards,
        loans,
        note: 'Every active card, loan and mortgage is included. The owner says what each one is, and a card’s limit and due day, on the agent’s settings; otherwise Studio goes by Firefly’s type and the word “card” in the name.',
        converted_from: sum.convertedFrom,
        not_converted: sum.notConverted,
      },
    ),
  );
}

/** One period against another: totals, and what moved most. */
async function compareReport(ctx: AgentContext, input: ToolInput<'report'>, env: Scoped) {
  const { scope, currency, rates, money } = env;
  const wanted = input.against
    ? resolveAgentRange({ range: input.against }, ctx.today(), ctx.timezone)
    : previousSpan(scope);
  if (!wanted) {
    return done(refused('invalid_input', `“${input.against}” is not a period this API knows.`));
  }
  const against = input.same_span ? clipToSpan(wanted, scope) : wanted;
  const side = async (r: { start: string; end: string }) => {
    const [earned, spend] = await Promise.all([
      getIncomeTotal(r),
      loadSpending(ctx, r, input.include_card_payments),
    ]);
    const spending = toDecimal(
      insightTotal(toInsightRows(spend.kept, 'category'), currency, rates),
    );
    const income = toDecimal(insightTotal(earned, currency, rates));
    const rowsOf = (by: GroupBy) =>
      new Map(
        buildBreakdown(toInsightRows(spend.kept, by), currency, {}, rates).rows.map((row) => [
          row.name,
          toDecimal(row.amount),
        ]),
      );
    return {
      spending,
      income,
      categories: rowsOf('category'),
      payees: rowsOf('payee'),
      excluded: excludedNote(spend.excluded),
    };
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
      }.${excludedSentence(a.excluded)}`,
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
        ...(input.include_card_payments
          ? { card_payments_included: true }
          : {
              card_payments_included: false,
              excluded_card_payments: { current: a.excluded, previous: b.excluded },
            }),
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
      (a) =>
        a.attributes.active !== false &&
        (a.attributes.type === 'liabilities' || a.attributes.account_role === 'ccAsset') &&
        classifyLiability(a, ctx.settings.liabilities).kind === 'card',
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

  const flow = await flowSeries(ctx, range, { currency, rates }, input.include_card_payments);
  const n = Math.max(1, flow.months.length);
  const avgSpent = toDecimal(flow.spending).div(n);
  const avgEarned = toDecimal(flow.income).div(n);
  return done(
    ok(
      `Last ${input.months} months: income ${money(flow.income)}, spending ${money(flow.spending)}, net ${money(flow.net)}; about ${money(avgSpent.toString())} spent a month.${excludedSentence(flow.excluded)}`,
      {
        currency,
        period: { start: range.start, end: range.end },
        what: 'cashflow',
        income: flow.income,
        spending: flow.spending,
        net: flow.net,
        average_income: money2(avgEarned),
        average_spending: money2(avgSpent),
        months: flow.months,
        ...exclusionData(flow.excluded, input.include_card_payments),
        converted_from: flow.convertedFrom,
        not_converted: flow.notConverted,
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
