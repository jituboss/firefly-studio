import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/server/db';
import { connectionWatermarks, fireflyConnections, users } from '@/server/db/schema';
import { getConnectionToken } from '@/server/connections';
import { fireflyGet, resolvePrimaryCurrency, type ActiveConnection } from '@/server/firefly/api';
import { withConnection } from '@/server/firefly/connection-context';
import type {
  Account,
  Bill,
  Budget,
  BudgetLimit,
  ExchangeRate,
  Paged,
  PiggyBank,
  Recurrence,
  Transaction,
} from '@/server/firefly/types';
import { buildRateTable, convertSpent } from '@/lib/budget-currency';
import { add, toDecimal } from '@/lib/money';
import {
  billState,
  budgetAlert,
  nextMonthlyDate,
  piggyBand,
  piggyBehind,
  daysBetween,
  shiftDays,
  suspectedDuplicates,
  unusualSpend,
  type Movement,
} from '@/lib/notifications/rules';
import { localParts } from '@/lib/notifications/settings';
import { logger } from '@/lib/logger';
import { reconcileScheduled } from '@/server/recurring/reconcile';
import { notify, preferencesFor, resolveByKey, resolvePreference } from './service';
import type { Kind } from '@/lib/notifications/catalog';

/**
 * Look at one connection's ledger and report what changed.
 *
 * Reads go through the same functions the pages use, inside `withConnection`,
 * so a notification cannot disagree with the screen it opens. Each detector is
 * isolated: one failing endpoint must not silence the rest.
 */

/** A burst this size becomes one "n new transactions". */
export const BATCH_SIZE = 5;

export interface WatermarkState {
  /** `created_at` of the newest transaction already seen. */
  since?: string;
  /** Payments already seen, per subscription. */
  bills?: Record<string, string[]>;
  piggy?: Record<string, number>;
  version?: string;
  /** Groups written through Studio by the person themselves: not news to them. */
  own?: string[];
}

interface Sweep {
  userId: string;
  connectionId: string;
  today: string;
  currency: string;
  state: WatermarkState;
  emit(kind: Kind, key: string, payload: Record<string, unknown>): Promise<unknown>;
  params(kind: Kind): Record<string, unknown>;
}

const read = <T>(path: string) => fireflyGet<T>(path, { noCache: true });

export async function loadConnection(connectionId: string) {
  const [row] = await db
    .select({ connection: fireflyConnections, user: users })
    .from(fireflyConnections)
    .innerJoin(users, eq(fireflyConnections.userId, users.id))
    .where(and(eq(fireflyConnections.id, connectionId), eq(users.status, 'active')))
    .limit(1);
  if (!row || row.user.deletedAt) return null;
  const credentials = await getConnectionToken(row.user.id, connectionId);
  if (!credentials) return null;
  const active: ActiveConnection = {
    id: connectionId,
    baseUrl: credentials.baseUrl,
    token: credentials.token,
    label: row.connection.label,
    primaryCurrency: await resolvePrimaryCurrency(
      connectionId,
      credentials.baseUrl,
      credentials.token,
      row.connection.primaryCurrency,
    ),
    fireflyVersion: row.connection.fireflyVersion,
  };
  return { active, user: row.user };
}

export async function readState(connectionId: string): Promise<WatermarkState> {
  const [row] = await db
    .select({ state: connectionWatermarks.state })
    .from(connectionWatermarks)
    .where(eq(connectionWatermarks.connectionId, connectionId))
    .limit(1);
  return (row?.state ?? {}) as WatermarkState;
}

export async function writeState(connectionId: string, state: WatermarkState): Promise<void> {
  // `own` belongs to the write hook, which may have added to it during the sweep.
  const { own: _own, ...seen } = state;
  const value = JSON.stringify(seen);
  await db
    .insert(connectionWatermarks)
    .values({ connectionId, state: seen as Record<string, unknown> })
    .onConflictDoUpdate({
      target: connectionWatermarks.connectionId,
      set: {
        state: sql`${value}::jsonb || jsonb_build_object('own', (
          select coalesce(jsonb_agg(entry order by position), '[]'::jsonb)
          from jsonb_array_elements(coalesce(${connectionWatermarks.state}->'own', '[]'::jsonb))
            with ordinality as list(entry, position)
          where position > jsonb_array_length(coalesce(${connectionWatermarks.state}->'own', '[]'::jsonb)) - 200
        ))`,
        updatedAt: new Date(),
      },
    });
}

// --- budgets ----------------------------------------------------------------

/** Firefly refuses a range whose start and end are the same day. */
async function limitsCovering(day: string): Promise<BudgetLimit[]> {
  const page = await read<Paged<BudgetLimit>>(
    `/v1/budget-limits?start=${shiftDays(day, -1)}&end=${shiftDays(day, 1)}`,
  );
  return page.data.filter(
    ({ attributes }) => attributes.start.slice(0, 10) <= day && attributes.end.slice(0, 10) >= day,
  );
}

async function budgets(sweep: Sweep): Promise<void> {
  const { today, currency } = sweep;
  const limits = await limitsCovering(today);
  const rates = await read<Paged<ExchangeRate>>('/v1/exchange-rates?limit=200')
    .then((page) => buildRateTable(page.data))
    .catch(() => null);

  const spentByPeriod = new Map<string, Budget[]>();
  const budgetsFor = async (start: string, end: string) => {
    const key = `${start}|${end}`;
    let list = spentByPeriod.get(key);
    if (!list) {
      list = (await read<Paged<Budget>>(`/v1/budgets?start=${start}&end=${end}&limit=100`)).data;
      spentByPeriod.set(key, list);
    }
    return list;
  };

  const missing = new Set<string>();
  const limited = new Set<string>();
  const thresholdPct =
    Number.parseInt(String(sweep.params('budget.threshold').thresholdPct), 10) || 80;

  for (const limit of limits) {
    const budgetId = String(limit.attributes.budget_id);
    limited.add(budgetId);
    const start = limit.attributes.start.slice(0, 10);
    const end = limit.attributes.end.slice(0, 10);
    const budget = (await budgetsFor(start, end)).find((entry) => entry.id === budgetId);
    if (!budget?.attributes.active) continue;
    const limitCurrency = limit.attributes.currency_code ?? currency;
    const converted = convertSpent(budget.attributes.spent, limitCurrency, rates);
    converted.unconvertible.forEach((code) => missing.add(code));
    const alert = budgetAlert({
      spent: converted.amount,
      limit: limit.attributes.amount,
      start,
      end,
      today,
      thresholdPct,
    });
    if (!alert) continue;
    await sweep.emit(alert.kind, `${budgetId}:${limit.id}`, {
      budgetId,
      name: budget.attributes.name,
      start,
      end,
      percent: alert.percent,
      elapsed: alert.elapsed,
      spent: toDecimal(converted.amount).abs().toFixed(2),
      limit: toDecimal(limit.attributes.amount).toFixed(2),
      currency: limitCurrency,
    });
  }

  if (missing.size > 0) {
    const codes = [...missing].sort().join(', ');
    await sweep.emit('fx.rate_missing', `${codes}:${today.slice(0, 7)}`, { codes });
  }

  // A new month has started and an active budget has nothing to measure against.
  const month = `${today.slice(0, 7)}-01`;
  const active = (await read<Paged<Budget>>('/v1/budgets?limit=100')).data;
  for (const budget of active) {
    const { attributes } = budget;
    if (!attributes.active || limited.has(budget.id)) continue;
    if (attributes.auto_budget_type && attributes.auto_budget_type !== 'none') continue;
    await sweep.emit('budget.no_limit', `${budget.id}:${month}`, {
      budgetId: budget.id,
      name: attributes.name,
    });
  }

  await periodSummary(sweep, rates);
}

/** Yesterday closed a budget period: how did it go? */
async function periodSummary(
  sweep: Sweep,
  rates: ReturnType<typeof buildRateTable> | null,
): Promise<void> {
  const yesterday = shiftDays(sweep.today, -1);
  const closed = (await limitsCovering(yesterday)).filter(
    (limit) => limit.attributes.end.slice(0, 10) === yesterday,
  );
  if (closed.length === 0) return;

  const start = closed.map((limit) => limit.attributes.start.slice(0, 10)).sort()[0]!;
  const list = (await read<Paged<Budget>>(`/v1/budgets?start=${start}&end=${yesterday}&limit=100`))
    .data;
  let spent = toDecimal(0);
  let planned = toDecimal(0);
  let over = 0;
  for (const limit of closed) {
    const budget = list.find((entry) => entry.id === String(limit.attributes.budget_id));
    if (!budget) continue;
    const amount = convertSpent(budget.attributes.spent, sweep.currency, rates).amount;
    spent = add(spent, amount);
    planned = add(planned, limit.attributes.amount);
    if (toDecimal(amount).greaterThan(limit.attributes.amount)) over += 1;
  }
  await sweep.emit('budget.period_summary', `${start}:${yesterday}`, {
    start,
    end: yesterday,
    over,
    spent: spent.toFixed(2),
    limit: planned.toFixed(2),
    currency: sweep.currency,
  });
}

// --- subscriptions ----------------------------------------------------------

type PaidDate = { date: string; transaction_group_id?: string; transaction_journal_id?: string };

async function bills(sweep: Sweep): Promise<void> {
  const { today } = sweep;
  const page = await read<Paged<Bill>>(
    `/v1/bills?start=${shiftDays(today, -45)}&end=${shiftDays(today, 45)}&limit=200`,
  );
  const seen = sweep.state.bills;
  const next: Record<string, string[]> = {};
  const daysBefore = Number.parseInt(String(sweep.params('bill.upcoming').daysBefore), 10) || 3;

  for (const bill of page.data) {
    const b = bill.attributes;
    const paid = (b.paid_dates ?? []) as PaidDate[];
    const keys = paid.map((entry) => entry.transaction_journal_id ?? entry.date);
    next[bill.id] = keys;
    if (!b.active) continue;
    const base = { billId: bill.id, name: b.name };

    // Payments not seen last time. The first ever sweep only records them.
    const before = seen?.[bill.id];
    for (const [index, entry] of paid.entries()) {
      if (!seen || before?.includes(keys[index]!)) continue;
      const groupId = entry.transaction_group_id;
      await resolveByKey(sweep.userId, `bill.overdue:${sweep.connectionId}:${bill.id}:`);
      await sweep.emit('bill.paid', `${bill.id}:${keys[index]}`, { ...base, groupId });
      if (!groupId) continue;
      const group = await read<{ data: Transaction }>(`/v1/transactions/${groupId}`).catch(
        () => null,
      );
      const split = group?.data.attributes.transactions.find((row) => row.bill_id === bill.id);
      if (!split) continue;
      const amount = toDecimal(split.amount).abs();
      if (amount.lessThan(b.amount_min) || amount.greaterThan(b.amount_max)) {
        await sweep.emit('bill.amount_changed', `${bill.id}:${keys[index]}`, {
          ...base,
          groupId,
          amount: amount.toFixed(2),
          min: toDecimal(b.amount_min).toFixed(2),
          max: toDecimal(b.amount_max).toFixed(2),
          currency: split.currency_code,
        });
      }
    }

    const state = billState({
      nextExpected: b.next_expected_match,
      paidDates: paid.map((entry) => entry.date),
      today,
      daysBefore,
    });
    if (state) {
      await sweep.emit(state.kind, `${bill.id}:${state.expected}`, { ...base, days: state.days });
    }

    for (const date of [b.end_date, b.extension_date]) {
      if (!date) continue;
      const day = date.slice(0, 10);
      const left = daysBetween(today, day);
      if (left >= 0 && left <= 14) {
        await sweep.emit('bill.ending', `${bill.id}:${day}`, { ...base, date: day });
      }
    }
  }
  sweep.state.bills = next;
}

// --- piggy banks, accounts, recurrences ---------------------------------------

async function piggyBanks(sweep: Sweep): Promise<void> {
  const page = await read<Paged<PiggyBank>>('/v1/piggy-banks?limit=200');
  const seen = sweep.state.piggy;
  const next: Record<string, number> = {};

  for (const piggy of page.data) {
    const p = piggy.attributes;
    const band = piggyBand(p.current_amount, p.target_amount);
    next[piggy.id] = band;
    const base = { piggyId: piggy.id, name: p.name };
    const before = seen?.[piggy.id];
    if (before !== undefined && band > before) {
      if (band === 100) await sweep.emit('piggy.reached', `${piggy.id}:100`, base);
      else await sweep.emit('piggy.milestone', `${piggy.id}:${band}`, { ...base, percent: band });
    }
    if (
      piggyBehind({
        current: p.current_amount,
        target: p.target_amount,
        start: p.start_date,
        targetDate: p.target_date,
        today: sweep.today,
      })
    ) {
      const date = p.target_date!.slice(0, 10);
      await sweep.emit('piggy.behind', `${piggy.id}:${date}`, { ...base, date });
    }
  }
  sweep.state.piggy = next;
}

async function accounts(sweep: Sweep): Promise<void> {
  const page = await read<Paged<Account>>('/v1/accounts?type=asset&limit=200');
  const floors = (sweep.params('account.low_balance').floors ?? {}) as Record<string, string>;

  for (const account of page.data) {
    const a = account.attributes as Account['attributes'] & {
      monthly_payment_date?: string | null;
    };
    if (!a.active) continue;
    const base = { accountId: account.id, name: a.name };
    const floor = floors[account.id];
    if (floor !== undefined && a.current_balance !== null) {
      const prefix = `account.low_balance:${sweep.connectionId}:${account.id}:`;
      if (toDecimal(a.current_balance).lessThan(floor)) {
        // Once per dip: a new key only after the balance has recovered and fallen again.
        const open = `${account.id}:${toDecimal(floor).toString()}:${sweep.today.slice(0, 7)}`;
        await sweep.emit('account.low_balance', open, {
          ...base,
          balance: toDecimal(a.current_balance).toFixed(2),
          floor: toDecimal(floor).toFixed(2),
          currency: a.currency_code,
        });
      } else {
        await resolveByKey(sweep.userId, prefix);
      }
    }
    if (a.account_role === 'ccAsset' && a.monthly_payment_date) {
      const due = nextMonthlyDate(a.monthly_payment_date.slice(0, 10), sweep.today);
      if (daysBetween(sweep.today, due) <= 3) {
        await sweep.emit('account.cc_payment_due', `${account.id}:${due}`, { ...base, date: due });
      }
    }
  }

  // Only accounts that have ever been reconciled are nagged about it.
  const found = await read<Paged<Transaction>>(
    `/v1/search/transactions?query=${encodeURIComponent('reconciled:true')}&limit=200`,
  );
  const latest = new Map<string, string>();
  for (const group of found.data) {
    for (const split of group.attributes.transactions) {
      for (const id of [split.source_id, split.destination_id]) {
        if (!id) continue;
        const date = split.date.slice(0, 10);
        if (date > (latest.get(id) ?? '')) latest.set(id, date);
      }
    }
  }
  for (const account of page.data) {
    const last = latest.get(account.id);
    if (account.attributes.active && last && daysBetween(last, sweep.today) > 35) {
      await sweep.emit('account.reconcile_due', `${account.id}:${sweep.today.slice(0, 7)}`, {
        accountId: account.id,
        name: account.attributes.name,
      });
    }
  }
}

async function recurrences(sweep: Sweep): Promise<void> {
  const page = await read<Paged<Recurrence>>('/v1/recurrences?limit=200');
  for (const recurrence of page.data) {
    const r = recurrence.attributes;
    if (!r.active || !r.repeat_until) continue;
    const date = r.repeat_until.slice(0, 10);
    const left = daysBetween(sweep.today, date);
    if (left >= 0 && left <= 7) {
      await sweep.emit('recurrence.ending', `${recurrence.id}:${date}`, {
        recurrenceId: recurrence.id,
        name: r.title,
        date,
      });
    }
  }
}

// --- transactions -----------------------------------------------------------

const movements = (groups: Transaction[]): Movement[] =>
  groups.flatMap((group) =>
    group.attributes.transactions.map((split) => ({
      groupId: group.id,
      journalId: split.transaction_journal_id,
      type: split.type,
      date: split.date.slice(0, 10),
      amount: split.amount,
      currency: split.currency_code,
      description: split.description,
      source: split.source_name,
      destination: split.destination_name,
    })),
  );

const amountOf = (value: string) => toDecimal(value).abs().toFixed(2);

async function createdSince(since: string): Promise<Transaction[]> {
  const found: Transaction[] = [];
  const day = shiftDays(since.slice(0, 10), -1);
  for (let page = 1; page <= 10; page += 1) {
    const result = await read<Paged<Transaction>>(
      `/v1/search/transactions?query=${encodeURIComponent(`created_at_after:${day}`)}&page=${page}&limit=100`,
    );
    found.push(...result.data);
    if (result.data.length < 100) break;
  }
  const after = Date.parse(since);
  return found.filter((group) => Date.parse(group.attributes.created_at) > after);
}

/** First, so that nothing below reports the copy that is about to be folded away. */
async function scheduledPayments(sweep: Sweep): Promise<void> {
  const { merged, doubtful } = await reconcileScheduled(sweep.userId, sweep.today);
  for (const entry of merged) {
    await sweep.emit('transaction.matched', entry.groupId, {
      ...entry,
      amount: amountOf(entry.amount),
    });
  }
  for (const { scheduled, actual } of doubtful) {
    await sweep.emit(
      'transaction.duplicate_suspected',
      `${scheduled.journalId}:${actual.journalId}`,
      {
        groupId: actual.groupId,
        description: actual.description,
        amount: amountOf(actual.amount),
        currency: actual.currency,
        scheduled: true,
      },
    );
  }
}

async function transactions(sweep: Sweep): Promise<void> {
  // The first sweep starts watching; history is not news.
  if (!sweep.state.since) {
    sweep.state.since = new Date().toISOString();
    return;
  }
  const fresh = await createdSince(sweep.state.since);
  if (fresh.length === 0) return;

  const newest = fresh.reduce(
    (max, group) => Math.max(max, Date.parse(group.attributes.created_at)),
    Date.parse(sweep.state.since),
  );
  const own = new Set(sweep.state.own ?? []);
  const others = fresh.filter((group) => !own.has(group.id));
  const rows = movements(others).filter(
    (row) => row.type === 'withdrawal' || row.type === 'deposit' || row.type === 'transfer',
  );

  if (others.length >= BATCH_SIZE) {
    const dates = rows.map((row) => row.date).sort();
    await sweep.emit('transaction.batch', new Date(newest + 0).toISOString(), {
      count: others.length,
      start: dates[0],
      end: dates.at(-1),
    });
  }

  const large = sweep.params('transaction.large').minAmount;
  const income = sweep.params('transaction.income').minAmount;
  for (const row of rows) {
    const payload = {
      groupId: row.groupId,
      description: row.description,
      amount: amountOf(row.amount),
      currency: row.currency,
      account: row.type === 'deposit' ? row.destination : row.source,
    };
    const size = toDecimal(row.amount).abs();
    if (others.length < BATCH_SIZE) {
      await sweep.emit('transaction.created', row.groupId, payload);
    }
    if (row.type === 'withdrawal' && large && size.greaterThanOrEqualTo(String(large))) {
      await sweep.emit('transaction.large', row.groupId, payload);
    }
    if (row.type === 'deposit' && (!income || size.greaterThanOrEqualTo(String(income)))) {
      await sweep.emit('transaction.income', row.groupId, payload);
    }
  }

  // Judge what arrived against the last six months, including the person's own entries.
  const history = movements(
    (
      await read<Paged<Transaction>>(
        `/v1/transactions?start=${shiftDays(sweep.today, -180)}&end=${sweep.today}&type=withdrawal&limit=500`,
      )
    ).data,
  );
  const freshJournals = new Set(movements(fresh).map((row) => row.journalId));
  for (const [first, second] of suspectedDuplicates(history)) {
    if (!freshJournals.has(second.journalId) && !freshJournals.has(first.journalId)) continue;
    await sweep.emit('transaction.duplicate_suspected', `${first.journalId}:${second.journalId}`, {
      groupId: second.groupId,
      description: second.description,
      amount: amountOf(second.amount),
      currency: second.currency,
    });
  }
  for (const row of rows) {
    const usual = unusualSpend(row, history);
    if (usual === null) continue;
    await sweep.emit('transaction.unusual', row.journalId, {
      groupId: row.groupId,
      payee: row.destination,
      amount: amountOf(row.amount),
      usual: usual.toFixed(2),
      currency: row.currency,
    });
  }

  sweep.state.since = new Date(newest + 0).toISOString();
}

async function uncategorised(sweep: Sweep): Promise<void> {
  const query = `has_no_category:true type:withdrawal date_after:${shiftDays(sweep.today, -30)}`;
  const page = await read<Paged<Transaction>>(
    `/v1/search/transactions?query=${encodeURIComponent(query)}&limit=1`,
  );
  const total = page.meta?.pagination?.total ?? 0;
  if (total < 10) return;
  // One per week: the key is the Monday.
  const day = new Date(Date.parse(`${sweep.today}T00:00:00Z`) + 0).getUTCDay();
  const monday = shiftDays(sweep.today, -((day + 6) % 7));
  await sweep.emit('transaction.uncategorised', monday, { count: total });
}

async function version(sweep: Sweep): Promise<void> {
  const about = await read<{ data: { version: string } }>('/v1/about');
  const current = about.data.version;
  if (sweep.state.version && sweep.state.version !== current) {
    await sweep.emit('connection.version_changed', current, {
      from: sweep.state.version,
      to: current,
    });
  }
  sweep.state.version = current;
}

const DETECTORS = [
  version,
  scheduledPayments,
  transactions,
  budgets,
  bills,
  piggyBanks,
  accounts,
  recurrences,
  uncategorised,
];

export async function sweepConnection(connectionId: string): Promise<{ failed: number }> {
  const loaded = await loadConnection(connectionId);
  if (!loaded) return { failed: 0 };
  const { active, user } = loaded;
  const preferences = await preferencesFor(user.id);
  const state = await readState(connectionId);
  const timezone = user.timezone ?? 'UTC';
  const sweep: Sweep = {
    userId: user.id,
    connectionId,
    today: localParts(new Date(), timezone).date,
    currency: active.primaryCurrency,
    state,
    emit: (kind, key, payload) =>
      notify({
        userId: user.id,
        connectionId,
        kind,
        payload,
        dedupeKey: `${kind}:${connectionId}:${key}`,
      }),
    params: (kind) => resolvePreference(kind, preferences).params,
  };

  let failed = 0;
  await withConnection(active, async () => {
    for (const detector of DETECTORS) {
      try {
        await detector(sweep);
      } catch (error) {
        failed += 1;
        logger.warn({ err: error, connectionId, detector: detector.name }, 'Detector failed');
      }
    }
  });
  await writeState(connectionId, state);
  return { failed };
}
