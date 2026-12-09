import 'server-only';
import { ok } from '@/lib/agent/envelope';
import { buildAlerts, type AlertCard, type AlertThresholds } from '@/lib/agent/alerts';
import { monthStartBack, lastDayOfMonth } from '@/lib/agent/ranges';
import type { ToolInput } from '@/lib/agent/tools';
import { addDaysYmd, fromIso, toIso } from '@/lib/ingest/dates';
import { accountBucket } from '@/lib/account-summary';
import { classifyLiability } from '@/lib/agent/liabilities';
import { buildRateTable } from '@/lib/budget-currency';
import { convert } from '@/lib/fx';
import { buildBudgetReport } from '@/lib/reports';
import { toDecimal } from '@/lib/money';
import { getExchangeRates, getNetWorthAccounts } from '@/server/firefly/queries';
import { getBillsInRange, getBudgetOverviewChart } from '@/server/firefly/report-queries';
import type { AgentContext } from '../context';
import { loadHistory } from '../history';
import { done } from './shared';

/** Which findings need attention on a day. The thresholds are the owner's settings; a call may override them. */
export async function alerts(ctx: AgentContext, input: ToolInput<'alerts'>) {
  const date = input.date ? fromIso(input.date) : ctx.today();
  if (!date)
    return done({
      status: 'refused',
      message: 'That date is not usable.',
      error: { code: 'invalid_input' },
    });
  const s = ctx.settings;
  const thresholds: AlertThresholds = {
    billsDays: input.bills_days ?? s.billsDays,
    cardDays: input.card_days ?? s.cardDays,
    budgetSpentPercent: input.budget_spent_percent ?? s.budgetSpentPercent,
    budgetAheadPoints: input.budget_ahead_points ?? s.budgetAheadPoints,
    unusualMultiple: input.unusual_multiple ?? s.unusualMultiple,
    unusualFloor: input.unusual_floor ?? s.unusualFloor,
    bigAmount: input.big_amount ?? s.bigAmount,
  };
  const connection = await ctx.connection();
  const currency = connection.primaryCurrency;
  const iso = toIso(date);

  const monthStart = toIso(monthStartBack(date, 0));
  const monthEnd = toIso({ ...date, d: lastDayOfMonth(date.y, date.m) });

  const [bills, accounts, rateRows, budgetChart, spendToday, recentWithdrawals, recentTransfers] =
    await Promise.all([
      // Firefly answers "next expected" relative to the start of the range, so ask from two weeks
      // back: a bill that was due and not paid shows its past date instead of the next one.
      ctx.run(() =>
        getBillsInRange({
          start: toIso(addDaysYmd(date, -14)),
          end: toIso(addDaysYmd(date, thresholds.billsDays)),
        }),
      ),
      ctx.run(() => getNetWorthAccounts()),
      ctx.run(() => getExchangeRates()),
      ctx.run(() => getBudgetOverviewChart({ start: monthStart, end: monthEnd })),
      loadHistory(ctx, { start: iso, end: iso, type: 'withdrawal' }),
      // Payments since just before the oldest due date a bill can be reported on.
      loadHistory(ctx, { start: toIso(addDaysYmd(date, -24)), end: iso, type: 'withdrawal' }, 10),
      loadHistory(ctx, { start: toIso(addDaysYmd(date, -24)), end: iso, type: 'transfer' }, 10),
    ]);
  const rates = buildRateTable(rateRows.data);
  const history = spendToday.rows.length
    ? await loadHistory(
        ctx,
        {
          start: toIso(addDaysYmd(date, -365)),
          end: toIso(addDaysYmd(date, -1)),
          type: 'withdrawal',
        },
        40,
      )
    : { rows: [], truncated: false };

  const cards: AlertCard[] = accounts
    .filter(
      (a) =>
        accountBucket(a.attributes.type) === 'money' &&
        a.attributes.active !== false &&
        classifyLiability(a, s.liabilities).kind === 'card' &&
        (a.attributes.type === 'liabilities' || a.attributes.account_role === 'ccAsset'),
    )
    .map((a) => ({
      name: a.attributes.name,
      owed: toDecimal(a.attributes.current_balance ?? '0')
        .negated()
        .toString(),
      currency: (a.attributes.currency_code ?? currency).toUpperCase(),
      dueDay: classifyLiability(a, s.liabilities).dueDay,
    }));

  const budgets = buildBudgetReport(budgetChart, currency, rates).rows.map((row) => ({
    name: row.name,
    limit: row.budgeted,
    spent: row.spent,
    currency,
  }));

  const findings = buildAlerts({
    today: date,
    thresholds,
    primaryCurrency: currency,
    bills: bills.data
      .filter((b) => b.attributes.active && b.attributes.next_expected_match)
      .map((b) => ({
        id: b.id,
        name: b.attributes.name,
        min: b.attributes.amount_min,
        max: b.attributes.amount_max,
        nextExpected: b.attributes.next_expected_match!.slice(0, 10),
        amount: toDecimal(b.attributes.amount_min).plus(b.attributes.amount_max).div(2).toString(),
        currency: (b.attributes.currency_code ?? currency).toUpperCase(),
      })),
    cards,
    budgets,
    spendToday: spendToday.rows.map((r) => r.split),
    history: history.rows.map((r) => r.split),
    payments: [...recentWithdrawals.rows, ...recentTransfers.rows].map((r) => r.split),
    excludePayees: s.unusualExcludePayees,
    toPrimary: (amount, from) => {
      if (from.toUpperCase() === currency.toUpperCase()) return toDecimal(amount);
      const converted = convert(toDecimal(amount).abs().toString(), from, currency, rates);
      return converted === null ? null : toDecimal(converted);
    },
  });

  const origin = ctx.origin;
  const withLinks = findings.map((f) => ({
    ...f,
    links: f.links?.map((l) => ({ label: l.label, url: `${origin}${l.path}` })),
  }));
  return done(
    ok(
      findings.length
        ? `${findings.length} thing${findings.length === 1 ? ' needs' : 's need'} attention: ${findings
            .slice(0, 4)
            .map((f) => f.title)
            .join('; ')}.`
        : 'Nothing needs attention.',
      { date: iso, findings: withLinks, thresholds },
    ),
  );
}
