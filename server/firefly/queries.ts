import 'server-only';
import { addDaysYmd, fromIso, toIso } from '@/lib/ingest/dates';
import { fireflyGet, fireflyGetSafe } from './api';
import type {
  Resource,
  Account,
  BasicSummary,
  Bill,
  Budget,
  BudgetLimit,
  Category,
  ChartEntry,
  InsightEntry,
  Paged,
  PiggyBank,
  Transaction,
  Tag,
  Rule,
  RuleGroup,
  Recurrence,
  Currency,
  ExchangeRate,
  LinkType,
  TransactionLink,
  Preference,
  ConfigurationEntry,
  FireflyUser,
  UserGroup,
} from './types';

/** Read helpers used by the M2 server components. */

const qs = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
};

// --- dashboard --------------------------------------------------------------

export const getBasicSummary = (start: string, end: string) =>
  fireflyGetSafe<BasicSummary>(`/v1/summary/basic${qs({ start, end })}`, {});

/** Choose daily buckets for month-or-shorter ranges so the line has points to
 * draw; use monthly buckets for longer ranges to keep the chart readable.
 */
function chartPeriod(start: string, end: string): '1D' | '1M' {
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1;
  return days <= 31 ? '1D' : '1M';
}

export const getBalanceChart = (start: string, end: string) =>
  fireflyGetSafe<ChartEntry[]>(
    `/v1/chart/balance/balance${qs({ start, end, period: chartPeriod(start, end), preselected: 'all' })}`,
    [],
  );

export const getAccountOverviewChart = (start: string, end: string) =>
  fireflyGetSafe<ChartEntry[]>(
    `/v1/chart/account/overview${qs({ start, end, period: chartPeriod(start, end), preselected: 'all' })}`,
    [],
  );

export const getExpenseByCategory = (start: string, end: string) =>
  fireflyGetSafe<InsightEntry[]>(`/v1/insight/expense/category${qs({ start, end })}`, []);

// --- accounts ---------------------------------------------------------------

export const getAccounts = (
  params: { type?: string; page?: number; limit?: number; date?: string } = {},
) => fireflyGet<Paged<Account>>(`/v1/accounts${qs({ ...params, limit: params.limit ?? 100 })}`);

export const getAccountsSafe = (params: { type?: string; limit?: number } = {}) =>
  fireflyGetSafe<Paged<Account>>(`/v1/accounts${qs({ ...params, limit: params.limit ?? 100 })}`, {
    data: [],
    meta: {},
  });

export const getAccount = (id: string) => fireflyGet<{ data: Account }>(`/v1/accounts/${id}`);

/**
 * One account's running balance across the range.
 *
 * `period` is not optional in practice: without it Firefly buckets the range
 * monthly, so "This month" came back as a single point on the 1st and the
 * chart drew nothing. Verified against a live instance — 1 entry without it,
 * 30 with `period=1D`.
 */
export const getAccountBalanceChart = (id: string, start: string, end: string) =>
  fireflyGetSafe<ChartEntry[]>(
    `/v1/chart/account/overview${qs({
      start,
      end,
      period: chartPeriod(start, end),
      'accounts[]': id,
    })}`,
    [],
  );

/** Money that left this account in the range. Empty for non-asset accounts. */
export const getAccountExpenseInsight = (id: string, start: string, end: string) =>
  fireflyGetSafe<InsightEntry[]>(
    `/v1/insight/expense/asset${qs({ start, end, 'accounts[]': id })}`,
    [],
  );

/** Money that arrived in this account in the range. Empty for non-asset accounts. */
export const getAccountIncomeInsight = (id: string, start: string, end: string) =>
  fireflyGetSafe<InsightEntry[]>(
    `/v1/insight/income/asset${qs({ start, end, 'accounts[]': id })}`,
    [],
  );

/**
 * Asset + liability accounts, which is exactly the set the balance chart's
 * `preselected=all` covers. Used to find the accounts the user has flagged
 * `include_net_worth: false`, because the chart endpoint reports their balances
 * but Firefly's own net-worth figure ignores them — without this the dashboard
 * shows two different "total" numbers that cannot be reconciled.
 */
export const getNetWorthAccounts = async (): Promise<Account[]> => {
  const [assets, liabilities] = await Promise.all([
    getAccountsSafe({ type: 'asset', limit: 300 }),
    getAccountsSafe({ type: 'liabilities', limit: 300 }),
  ]);
  return [...assets.data, ...liabilities.data];
};

export const getAccountTransactions = (
  id: string,
  params: { start?: string; end?: string; page?: number; limit?: number } = {},
) =>
  fireflyGetSafe<Paged<Transaction>>(
    `/v1/accounts/${id}/transactions${qs({ ...params, limit: params.limit ?? 25 })}`,
    { data: [], meta: {} },
  );

/**
 * E4-06 — the account's balance at the END of a given day.
 *
 * Firefly answers `GET /accounts/{id}?date=YYYY-MM-DD` with `current_balance`
 * rewound to 23:59:59 on that date; verified against a live instance, where the
 * same account reported 47,460.57 at 2026-06-30 and 50,646.51 at 2026-08-31.
 * Reconciliation needs the balance the day BEFORE the statement period opens,
 * which is what Firefly's own reconcile screen uses as its opening figure, so
 * callers pass that date rather than the range start.
 */
export const getAccountBalanceOn = (
  id: string,
  date: string,
  options: { noCache?: boolean } = {},
) => fireflyGet<{ data: Account }>(`/v1/accounts/${id}${qs({ date })}`, options);

/**
 * E4-06 — the reconciliation holding accounts Firefly maintains for itself.
 *
 * Listed rather than looked up by name because the API has no name lookup and
 * no relationship from the asset account to its holding account; `lib/reconcile`
 * matches on the name Firefly generates. An instance that has never reconciled
 * has none, and that is a normal state, not an error — but a FAILED read is not
 * the same as an empty one, so this throws rather than degrading to `[]`: the
 * empty answer is what makes the page tell someone to go and create an account
 * that may already exist.
 *
 * Uncached by default. Whether the holding account exists decides what the page
 * tells the user to do, and the advice it gives when it is missing is "create it
 * in Firefly and come back" — which lands them on a 60-second-stale answer
 * saying it is still missing.
 */
export const getReconciliationAccounts = (options: { noCache?: boolean } = { noCache: true }) =>
  fireflyGet<Paged<Account>>(`/v1/accounts${qs({ type: 'reconciliation', limit: 300 })}`, options);

/**
 * E4-06 — EVERY transaction touching an account in a range, across pages.
 *
 * Reconciliation is the one screen where a partial list is worse than no list:
 * a missing page does not look like a missing page, it looks like a difference,
 * and the user would "correct" it by writing a transaction for money that was
 * already accounted for. So this pages to exhaustion and reports when it hits
 * the ceiling instead of quietly returning a prefix.
 *
 * It also THROWS rather than using the fail-soft reader the rest of the account
 * views use. `fireflyGetSafe` answers `{ data: [] }` when Firefly is unreachable,
 * which everywhere else degrades to an empty list and here would degrade to a
 * confident difference the size of the whole statement period, next to a button
 * offering to write it into the ledger. Same shape as the dashboard-zeros
 * defect, with a write on the end of it.
 *
 * The cap is a real month of a busy current account with room to spare. Beyond
 * it the page tells the user to narrow the range rather than showing numbers it
 * cannot stand behind.
 */
export const MAX_RECONCILE_PAGES = 20;
export const RECONCILE_PAGE_SIZE = 100;

export async function getAllAccountTransactions(
  id: string,
  start: string,
  end: string,
  options: { noCache?: boolean } = {},
): Promise<{ groups: Transaction[]; truncated: boolean }> {
  const groups: Transaction[] = [];

  for (let page = 1; page <= MAX_RECONCILE_PAGES; page += 1) {
    const response = await fireflyGet<Paged<Transaction>>(
      `/v1/accounts/${id}/transactions${qs({
        start,
        end,
        page,
        limit: RECONCILE_PAGE_SIZE,
      })}`,
      options,
    );
    groups.push(...response.data);

    const pagination = response.meta.pagination;
    // No pagination block at all means Firefly returned everything it had.
    if (!pagination || page >= (pagination.total_pages ?? 1)) {
      return { groups, truncated: false };
    }
  }

  return { groups, truncated: true };
}

// --- transactions -----------------------------------------------------------

export interface TransactionQuery {
  start?: string;
  end?: string;
  type?: string;
  page?: number;
  limit?: number;
}

/**
 * The same rows as the plain list, read through Firefly's search endpoint.
 *
 * Firefly's `/v1/transactions?start=&end=` has been seen to answer 200 with an
 * empty page for a range that holds hundreds of transactions (December 2026:
 * 168 by search, none by list — even for 2020..2027), while search returned
 * them. An empty page is indistinguishable from "no transactions", so the
 * ledger looked wiped. Search takes its dates as operators and treats them as
 * exclusive, so the range is widened by a day each side and clipped back here.
 */
export async function searchTransactionsInRange(
  params: TransactionQuery & { start: string; end: string },
): Promise<Paged<Transaction>> {
  const from = fromIso(params.start);
  const to = fromIso(params.end);
  if (!from || !to) return { data: [], meta: {} };

  const query = [
    params.type ? `type:${params.type}` : '',
    `date_after:${toIso(addDaysYmd(from, -1))}`,
    `date_before:${toIso(addDaysYmd(to, 1))}`,
  ]
    .filter(Boolean)
    .join(' ');

  const result = await fireflyGet<Paged<Transaction>>(
    `/v1/search/transactions${qs({ query, page: params.page ?? 1, limit: params.limit ?? 50 })}`,
  );
  const inRange = (group: Transaction) =>
    group.attributes.transactions.some((split) => {
      const day = split.date.slice(0, 10);
      return day >= params.start && day <= params.end;
    });
  return { ...result, data: result.data.filter(inRange) };
}

export const getTransactions = async (params: TransactionQuery = {}) => {
  const page = await fireflyGet<Paged<Transaction>>(
    `/v1/transactions${qs({ ...params, limit: params.limit ?? 50 })}`,
  );
  // An empty first page for a dated range is not trusted: see searchTransactionsInRange.
  if (page.data.length === 0 && (params.page ?? 1) === 1 && params.start && params.end) {
    const searched = await searchTransactionsInRange({
      ...params,
      start: params.start,
      end: params.end,
    }).catch(() => null);
    if (searched && searched.data.length > 0) return searched;
  }
  return page;
};

export const getTransaction = (id: string) =>
  fireflyGet<{ data: Transaction }>(`/v1/transactions/${id}`);

// --- search -----------------------------------------------------------------

export const searchTransactions = (query: string, page = 1) =>
  fireflyGetSafe<Paged<Transaction>>(`/v1/search/transactions${qs({ query, page, limit: 25 })}`, {
    data: [],
    meta: {},
  });

export const searchAccounts = (query: string) =>
  fireflyGetSafe<{
    data: Array<{ id: string; attributes: { name: string; type: string } }>;
  }>(`/v1/search/accounts${qs({ query, field: 'all', limit: 15 })}`, { data: [] });

// --- secondary widgets ------------------------------------------------------

export const getBudgets = (start: string, end: string) =>
  fireflyGetSafe<Paged<Budget>>(`/v1/budgets${qs({ start, end, limit: 50 })}`, {
    data: [],
    meta: {},
  });

export const getBudgetLimits = (start: string, end: string) =>
  fireflyGetSafe<Paged<BudgetLimit>>(`/v1/budget-limits${qs({ start, end })}`, {
    data: [],
    meta: {},
  });

export const getBills = (start: string, end: string) =>
  fireflyGetSafe<Paged<Bill>>(`/v1/bills${qs({ start, end, limit: 50 })}`, { data: [], meta: {} });

/**
 * Every subscription, with no date window.
 *
 * `getBills` takes a range because the list page shows what is due inside one.
 * Resolving a rule's `link_to_bill` value to a subscription has nothing to do
 * with dates: the rule names a subscription, and that subscription exists
 * whether or not it happens to fall due in the period being viewed. Passing a
 * range here would make the link on a rule appear and disappear depending on
 * which month the reader had selected.
 */
export const getAllBills = () =>
  fireflyGetSafe<Paged<Bill>>(`/v1/bills${qs({ limit: 200 })}`, { data: [], meta: {} });

export const getPiggyBanks = () =>
  fireflyGetSafe<Paged<PiggyBank>>(`/v1/piggy-banks${qs({ limit: 50 })}`, { data: [], meta: {} });

// --- M4: budgets, categories, bills, piggy banks -----------------------------

export const getBudget = (id: string, start?: string, end?: string) =>
  fireflyGet<{ data: Budget }>(`/v1/budgets/${id}${qs({ start, end })}`);

export const getBudgetLimitsForBudget = (id: string) =>
  fireflyGetSafe<Paged<BudgetLimit>>(`/v1/budgets/${id}/limits`, { data: [], meta: {} });

export const getBudgetTransactions = (
  id: string,
  params: { start?: string; end?: string; page?: number; limit?: number } = {},
) =>
  fireflyGetSafe<Paged<Transaction>>(
    `/v1/budgets/${id}/transactions${qs({ ...params, limit: params.limit ?? 25 })}`,
    { data: [], meta: {} },
  );

/** E6-05 — transactions that have no budget assigned. */
export const getTransactionsWithoutBudget = (params: {
  start?: string;
  end?: string;
  page?: number;
  limit?: number;
}) =>
  fireflyGetSafe<Paged<Transaction>>(
    `/v1/budgets/transactions-without-budget${qs({ ...params, limit: params.limit ?? 25 })}`,
    { data: [], meta: {} },
  );
/** E6-06 — envelope totals per period. */
export const getAvailableBudgets = (start?: string, end?: string) =>
  fireflyGetSafe<Paged<AvailableBudget>>(`/v1/available-budgets${qs({ start, end, limit: 50 })}`, {
    data: [],
    meta: {},
  });

/** E9-05 — object groups used to cluster bills and piggy banks. */
export const getObjectGroups = () =>
  fireflyGetSafe<Paged<ObjectGroup>>(`/v1/object-groups${qs({ limit: 200 })}`, {
    data: [],
    meta: {},
  });
/** E9-05 — one group and its members, for the group's own page. */
export const getObjectGroup = (id: string) =>
  fireflyGet<{ data: ObjectGroup }>(`/v1/object-groups/${id}`);
export const getObjectGroupBills = (id: string) =>
  fireflyGetSafe<Paged<Bill>>(`/v1/object-groups/${id}/bills${qs({ limit: 200 })}`, {
    data: [],
    meta: {},
  });
export const getObjectGroupPiggyBanks = (id: string) =>
  fireflyGetSafe<Paged<PiggyBank>>(`/v1/object-groups/${id}/piggy-banks${qs({ limit: 200 })}`, {
    data: [],
    meta: {},
  });

/** E9-05 — every object-group title, sorted, for the form suggestions. */
export const getObjectGroupTitles = async (): Promise<string[]> =>
  (await getObjectGroups()).data
    .map((group) => group.attributes.title)
    .sort((a, b) => a.localeCompare(b));

export const getCategories = (start?: string, end?: string) =>
  fireflyGetSafe<Paged<Category>>(`/v1/categories${qs({ start, end, limit: 200 })}`, {
    data: [],
    meta: {},
  });

export const getCategory = (id: string, start?: string, end?: string) =>
  fireflyGet<{ data: Category }>(`/v1/categories/${id}${qs({ start, end })}`);

export const getCategoryTransactions = (
  id: string,
  params: { start?: string; end?: string; page?: number; limit?: number } = {},
) =>
  fireflyGetSafe<Paged<Transaction>>(
    `/v1/categories/${id}/transactions${qs({ ...params, limit: params.limit ?? 25 })}`,
    { data: [], meta: {} },
  );

export const getBill = (id: string) => fireflyGet<{ data: Bill }>(`/v1/bills/${id}`);

export const getBillTransactions = (id: string, params: { page?: number; limit?: number } = {}) =>
  fireflyGetSafe<Paged<Transaction>>(
    `/v1/bills/${id}/transactions${qs({ ...params, limit: params.limit ?? 25 })}`,
    { data: [], meta: {} },
  );

export const getPiggyBank = (id: string) =>
  fireflyGet<{ data: PiggyBank }>(`/v1/piggy-banks/${id}`);

export interface PiggyEvent {
  id: string;
  type: string;
  attributes: { amount: string; currency_code: string; created_at: string };
}

export const getPiggyEvents = (id: string) =>
  fireflyGetSafe<{ data: PiggyEvent[] }>(`/v1/piggy-banks/${id}/events`, { data: [] });

// --- types mirrored from vendored spec --------------------------------------

export interface AvailableBudget {
  id: string;
  type: string;
  attributes: {
    amount?: string;
    currency_code?: string;
    currency_decimal_places?: number;
    currency_name?: string;
    currency_symbol?: string;
    start?: string;
    end?: string;
    primary_currency_code?: string;
    primary_currency_symbol?: string;
    primary_currency_decimal_places?: number;
    pc_amount?: string;
    spent_in_budgets?: Array<{ sum: string; currency_code: string }>;
    spent_outside_budgets?: Array<{ sum: string; currency_code: string }>;
    pc_spent_in_budgets?: Array<{ sum: string; currency_code: string }>;
    pc_spent_outside_budgets?: Array<{ sum: string; currency_code: string }>;
  };
}

export interface ObjectGroup {
  id: string;
  type: string;
  attributes: {
    title: string;
    order: number;
    created_at?: string;
    updated_at?: string;
  };
}

// --- E16-05: attachment manager ---------------------------------------------

export interface AttachmentAttributes {
  attachable_id: string;
  attachable_type: string;
  filename: string;
  title: string | null;
  notes: string | null;
  mime: string;
  size: number;
  hash: string;
  created_at: string;
  updated_at: string;
}

export type Attachment = Resource<AttachmentAttributes>;

/**
 * Every attachment on the connected ledger.
 *
 * Firefly has no filter parameters here — no `attachable_type`, no search — so
 * the filtering in the manager is done after the fetch. Fine for a personal
 * ledger; a five-figure attachment count would need paging through instead.
 */
export const getAttachments = (params: { page?: number; limit?: number } = {}) =>
  fireflyGetSafe<Paged<Attachment>>(
    `/v1/attachments${qs({ ...params, limit: params.limit ?? 100 })}`,
    { data: [], meta: {} },
  );

// --- M6: tags ---------------------------------------------------------------

export const getTags = (params: { page?: number; limit?: number } = {}) =>
  fireflyGetSafe<Paged<Tag>>(`/v1/tags${qs({ ...params, limit: params.limit ?? 200 })}`, {
    data: [],
    meta: {},
  });

export const getTag = (tag: string) =>
  fireflyGet<{ data: Tag }>(`/v1/tags/${encodeURIComponent(tag)}`);

export const getTagTransactions = (
  tag: string,
  params: { page?: number; limit?: number; start?: string; end?: string } = {},
) =>
  fireflyGetSafe<Paged<Transaction>>(
    `/v1/tags/${encodeURIComponent(tag)}/transactions${qs({ ...params, limit: params.limit ?? 50 })}`,
    { data: [], meta: {} },
  );

// --- M6: rules --------------------------------------------------------------

export const getRuleGroups = () =>
  fireflyGetSafe<Paged<RuleGroup>>('/v1/rule-groups?limit=200', { data: [], meta: {} });

export const getRuleGroup = (id: string) =>
  fireflyGet<{ data: RuleGroup }>(`/v1/rule-groups/${id}`);

export const getRulesInGroup = (id: string) =>
  fireflyGetSafe<Paged<Rule>>(`/v1/rule-groups/${id}/rules?limit=200`, { data: [], meta: {} });

export const getRules = () =>
  fireflyGetSafe<Paged<Rule>>('/v1/rules?limit=200', { data: [], meta: {} });

export const getRule = (id: string) => fireflyGet<{ data: Rule }>(`/v1/rules/${id}`);

export interface RuleTestParams {
  start?: string;
  end?: string;
  /** Asset and liability account ids — see the warning below. */
  accountIds: string[];
}

/**
 * Build the query for a rule dry-run.
 *
 * `accounts[]` IS NOT OPTIONAL, whatever the spec says. The spec describes it
 * as an optional filter that "limits" the test, which reads as "omit it to test
 * everything". Omitting it tests NOTHING: a rule matching 22 transactions
 * reports 0 matches, with a 200 and an empty array, so the dry-run looks like a
 * working feature saying the rule is useless. Verified on 6.5.5 — the same rule
 * returns 22 the moment `accounts[]=1&accounts[]=3&accounts[]=5` is added, with
 * or without a date range.
 *
 * Firefly silently drops anything that is not an asset account or a liability,
 * so passing the user's full set of those is the closest thing to "all".
 */
function ruleTestQuery({ start, end, accountIds }: RuleTestParams): string {
  const search = new URLSearchParams();
  if (start) search.set('start', start);
  if (end) search.set('end', end);
  for (const id of accountIds) search.append('accounts[]', id);
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

/**
 * E11-04 dry-run. Always uncached: the whole point is to show what matches the
 * ledger as it is right now, and a cached answer would quietly lie after an edit.
 */
export const testRule = (id: string, params: RuleTestParams) =>
  fireflyGetSafe<Paged<Transaction>>(`/v1/rules/${id}/test${ruleTestQuery(params)}`, {
    data: [],
    meta: {},
  });

export const testRuleGroup = (id: string, params: RuleTestParams) =>
  fireflyGetSafe<Paged<Transaction>>(`/v1/rule-groups/${id}/test${ruleTestQuery(params)}`, {
    data: [],
    meta: {},
  });

/**
 * The accounts a rule test has to be scoped to. Asset accounts and liabilities
 * only; Firefly drops the rest.
 */
export const getRuleTestAccounts = async (): Promise<string[]> => {
  const [assets, liabilities] = await Promise.all([
    getAccountsSafe({ type: 'asset', limit: 200 }),
    getAccountsSafe({ type: 'liabilities', limit: 200 }),
  ]);
  return [...assets.data, ...liabilities.data].map((account) => account.id);
};

// --- M6: recurring ----------------------------------------------------------

export const getRecurrences = () =>
  fireflyGetSafe<Paged<Recurrence>>('/v1/recurrences?limit=200', { data: [], meta: {} });

export const getRecurrence = (id: string) =>
  fireflyGet<{ data: Recurrence }>(`/v1/recurrences/${id}`);

export const getRecurrenceTransactions = (id: string, params: { page?: number } = {}) =>
  fireflyGetSafe<Paged<Transaction>>(
    `/v1/recurrences/${id}/transactions${qs({ ...params, limit: 50 })}`,
    { data: [], meta: {} },
  );

// --- M6: currencies and exchange rates --------------------------------------

export const getCurrencies = () =>
  fireflyGetSafe<Paged<Currency>>('/v1/currencies?limit=200', { data: [], meta: {} });

export const getCurrency = (code: string) =>
  fireflyGet<{ data: Currency }>(`/v1/currencies/${encodeURIComponent(code)}`);

export const getExchangeRates = () =>
  fireflyGetSafe<Paged<ExchangeRate>>('/v1/exchange-rates?limit=200', { data: [], meta: {} });

// --- M6: transaction links --------------------------------------------------

export const getLinkTypes = () =>
  fireflyGetSafe<Paged<LinkType>>('/v1/link-types?limit=100', { data: [], meta: {} });

export const getTransactionLinks = () =>
  fireflyGetSafe<Paged<TransactionLink>>('/v1/transaction-links?limit=200', {
    data: [],
    meta: {},
  });

/** Links hang off the journal (split) id, not the transaction group id. */
export const getJournalLinks = (journalId: string) =>
  fireflyGetSafe<Paged<TransactionLink>>(`/v1/transaction-journals/${journalId}/links`, {
    data: [],
    meta: {},
  });

// --- M6: preferences, about, admin ------------------------------------------

export const getPreferences = () =>
  fireflyGetSafe<Paged<Preference>>('/v1/preferences', { data: [], meta: {} });

/**
 * The one endpoint that answers with a bare array instead of `{ data: … }`,
 * so it is typed as the array directly rather than unwrapped.
 */
export const getConfiguration = () => fireflyGetSafe<ConfigurationEntry[]>('/v1/configuration', []);

export const getFireflyUsers = () =>
  fireflyGetSafe<Paged<FireflyUser>>('/v1/users?limit=100', { data: [], meta: {} });

export const getUserGroups = () =>
  fireflyGetSafe<Paged<UserGroup>>('/v1/user-groups?limit=100', { data: [], meta: {} });

export const getAboutUser = () =>
  fireflyGetSafe<{ data: FireflyUser } | null>('/v1/about/user', null);
