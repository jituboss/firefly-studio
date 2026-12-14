/**
 * Every notification kind: what it says, where it goes, and its defaults.
 *
 * Pure and client-safe. The bell, the centre, the push sender and the email
 * all render through this, at read time, so the words match on every surface.
 */

export const CATEGORIES = {
  transactions: 'Transactions',
  budgets: 'Budgets',
  bills: 'Subscriptions',
  savings: 'Piggy banks',
  accounts: 'Accounts',
  reports: 'Reports',
  connections: 'Connections',
  security: 'Security',
  system: 'System',
} as const;

export type Category = keyof typeof CATEGORIES;
export type Severity = 'info' | 'success' | 'warning' | 'critical';
export type Channel = 'inApp' | 'push' | 'email';

export interface NotificationData {
  [key: string]: unknown;
}

interface Rendered {
  title: string;
  /** Detail that may name amounts. Left off a lock screen unless the user opts in. */
  detail?: string;
}

interface Definition {
  category: Category;
  severity: Severity;
  label: string;
  defaults: Record<Channel, boolean>;
  /** The in-app copy cannot be turned off. */
  locked?: boolean;
  action: string;
  render(d: NotificationData): Rendered;
  target(d: NotificationData): string;
}

const s = (d: NotificationData, key: string, fallback = ''): string => {
  const value = d[key];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
};
/** An id from a payload, safe to put in a path. */
const id = (d: NotificationData, key: string) => encodeURIComponent(s(d, key));
const money = (d: NotificationData, key = 'amount') =>
  [s(d, key), s(d, 'currency')].filter(Boolean).join(' ');
const range = (d: NotificationData) =>
  d.start && d.end ? `?start=${id(d, 'start')}&end=${id(d, 'end')}` : '';
const plural = (n: unknown, one: string, many = `${one}s`) =>
  `${Number(n) || 0} ${Number(n) === 1 ? one : many}`;

const on = { inApp: true, push: true, email: false };
const inbox = { inApp: true, push: false, email: false };
const all = { inApp: true, push: true, email: true };

const transaction = (d: NotificationData) =>
  d.groupId ? `/transactions/${id(d, 'groupId')}` : '/transactions';
const budget = (d: NotificationData) =>
  d.budgetId ? `/budgets/${id(d, 'budgetId')}${range(d)}` : '/budgets';
const bill = (d: NotificationData) => (d.billId ? `/bills/${id(d, 'billId')}` : '/bills');
const piggy = (d: NotificationData) =>
  d.piggyId ? `/piggy-banks/${id(d, 'piggyId')}` : '/piggy-banks';
const account = (d: NotificationData) =>
  d.accountId ? `/accounts/${id(d, 'accountId')}` : '/accounts';
const report = (d: NotificationData) => `/reports/income-expense${range(d)}`;
const security = () => '/settings/security';

export const CATALOG = {
  'transaction.created': {
    category: 'transactions',
    severity: 'info',
    label: 'New transaction from elsewhere',
    defaults: on,
    action: 'View',
    render: (d) => ({
      title: `New transaction: ${s(d, 'description', 'untitled')}`,
      detail: `${money(d)}${d.account ? ` · ${s(d, 'account')}` : ''}`,
    }),
    target: transaction,
  },
  'transaction.batch': {
    category: 'transactions',
    severity: 'info',
    label: 'Several new transactions',
    defaults: on,
    action: 'Review',
    render: (d) => ({ title: `${plural(d.count, 'new transaction')} in your ledger` }),
    target: (d) => `/transactions${range(d)}`,
  },
  'transaction.large': {
    category: 'transactions',
    severity: 'warning',
    label: 'Large withdrawal',
    defaults: on,
    action: 'View',
    render: (d) => ({
      title: `Large withdrawal: ${s(d, 'description', 'untitled')}`,
      detail: money(d),
    }),
    target: transaction,
  },
  'transaction.income': {
    category: 'transactions',
    severity: 'success',
    label: 'Money received',
    defaults: inbox,
    action: 'View',
    render: (d) => ({
      title: `Money received: ${s(d, 'description', 'deposit')}`,
      detail: `${money(d)}${d.account ? ` into ${s(d, 'account')}` : ''}`,
    }),
    target: transaction,
  },
  'transaction.uncategorised': {
    category: 'transactions',
    severity: 'info',
    label: 'Uncategorised backlog',
    defaults: inbox,
    action: 'Categorise',
    render: (d) => ({
      title: `${plural(d.count, 'withdrawal')} without a category in the last 30 days`,
    }),
    target: () => '/categories/uncategorised',
  },
  'transaction.duplicate_suspected': {
    category: 'transactions',
    severity: 'warning',
    label: 'Possible duplicate',
    defaults: inbox,
    action: 'Check',
    render: (d) => ({
      title: `Possible duplicate: ${s(d, 'description', 'two similar transactions')}`,
      detail: d.scheduled
        ? `${money(d)} looks like a payment your recurring transaction already added`
        : `${money(d)} appears twice within two days`,
    }),
    target: transaction,
  },
  'transaction.matched': {
    category: 'transactions',
    severity: 'info',
    label: 'Scheduled payment matched',
    defaults: inbox,
    action: 'View',
    render: (d) => ({
      title: `Matched to your scheduled payment: ${s(d, 'description', 'a payment')}`,
      detail: `${money(d)} is recorded once`,
    }),
    target: transaction,
  },
  'transaction.unusual': {
    category: 'transactions',
    severity: 'warning',
    label: 'Unusual spend at a payee',
    defaults: inbox,
    action: 'View',
    render: (d) => ({
      title: `Unusually large payment to ${s(d, 'payee', 'a payee')}`,
      detail: `${money(d)}, usually about ${money(d, 'usual')}`,
    }),
    target: transaction,
  },
  'budget.threshold': {
    category: 'budgets',
    severity: 'warning',
    label: 'Budget nearly used',
    defaults: on,
    action: 'View budget',
    render: (d) => ({
      title: `${s(d, 'name', 'A budget')} is at ${s(d, 'percent')}%`,
      detail: `${money(d, 'spent')} of ${money(d, 'limit')}`,
    }),
    target: budget,
  },
  'budget.exceeded': {
    category: 'budgets',
    severity: 'warning',
    label: 'Budget exceeded',
    defaults: on,
    action: 'View budget',
    render: (d) => ({
      title: `${s(d, 'name', 'A budget')} is over budget`,
      detail: `${money(d, 'spent')} of ${money(d, 'limit')}`,
    }),
    target: budget,
  },
  'budget.pace': {
    category: 'budgets',
    severity: 'info',
    label: 'Spending ahead of pace',
    defaults: inbox,
    action: 'View budget',
    render: (d) => ({
      title: `${s(d, 'name', 'A budget')} is being spent faster than the period passes`,
      detail: `${s(d, 'percent')}% spent, ${s(d, 'elapsed')}% of the period gone`,
    }),
    target: budget,
  },
  'budget.period_summary': {
    category: 'budgets',
    severity: 'info',
    label: 'Budget period closed',
    defaults: inbox,
    action: 'See report',
    render: (d) => ({
      title: `Budget period closed: ${plural(d.over, 'budget')} over`,
      detail: `${money(d, 'spent')} spent of ${money(d, 'limit')} planned`,
    }),
    target: (d) => `/reports/budgets${range(d)}`,
  },
  'budget.no_limit': {
    category: 'budgets',
    severity: 'info',
    label: 'Budget without a limit',
    defaults: inbox,
    action: 'Set a limit',
    render: (d) => ({ title: `${s(d, 'name', 'A budget')} has no limit for this period` }),
    target: budget,
  },
  'bill.upcoming': {
    category: 'bills',
    severity: 'info',
    label: 'Subscription coming up',
    defaults: on,
    action: 'View',
    render: (d) => ({
      title: `${s(d, 'name', 'A subscription')} is due in ${plural(d.days, 'day')}`,
    }),
    target: bill,
  },
  'bill.due_today': {
    category: 'bills',
    severity: 'info',
    label: 'Subscription due today',
    defaults: inbox,
    action: 'View',
    render: (d) => ({ title: `${s(d, 'name', 'A subscription')} is due today` }),
    target: bill,
  },
  'bill.overdue': {
    category: 'bills',
    severity: 'warning',
    label: 'Subscription overdue',
    defaults: on,
    action: 'View',
    render: (d) => ({
      title: `${s(d, 'name', 'A subscription')} is due and has not been paid`,
    }),
    target: bill,
  },
  'bill.paid': {
    category: 'bills',
    severity: 'success',
    label: 'Subscription paid',
    defaults: inbox,
    action: 'View',
    render: (d) => ({ title: `${s(d, 'name', 'A subscription')} was paid` }),
    target: bill,
  },
  'bill.amount_changed': {
    category: 'bills',
    severity: 'warning',
    label: 'Subscription charged a different amount',
    defaults: on,
    action: 'View',
    render: (d) => ({
      title: `${s(d, 'name', 'A subscription')} charged an unusual amount`,
      detail: `${money(d)}, expected ${s(d, 'min')} to ${s(d, 'max')}`,
    }),
    target: (d) => (d.groupId ? transaction(d) : bill(d)),
  },
  'bill.ending': {
    category: 'bills',
    severity: 'info',
    label: 'Subscription ending or up for renewal',
    defaults: inbox,
    action: 'Review',
    render: (d) => ({
      title: `${s(d, 'name', 'A subscription')} ends or renews on ${s(d, 'date')}`,
    }),
    target: bill,
  },
  'piggy.milestone': {
    category: 'savings',
    severity: 'success',
    label: 'Piggy bank milestone',
    defaults: inbox,
    action: 'View',
    render: (d) => ({ title: `${s(d, 'name', 'A piggy bank')} passed ${s(d, 'percent')}%` }),
    target: piggy,
  },
  'piggy.reached': {
    category: 'savings',
    severity: 'success',
    label: 'Piggy bank target reached',
    defaults: on,
    action: 'View',
    render: (d) => ({ title: `${s(d, 'name', 'A piggy bank')} reached its target` }),
    target: piggy,
  },
  'piggy.behind': {
    category: 'savings',
    severity: 'warning',
    label: 'Piggy bank behind schedule',
    defaults: inbox,
    action: 'View',
    render: (d) => ({
      title: `${s(d, 'name', 'A piggy bank')} is behind for ${s(d, 'date')}`,
    }),
    target: piggy,
  },
  'account.low_balance': {
    category: 'accounts',
    severity: 'warning',
    label: 'Low account balance',
    defaults: on,
    action: 'View account',
    render: (d) => ({
      title: `${s(d, 'name', 'An account')} is below your floor`,
      detail: `${money(d, 'balance')}, floor ${money(d, 'floor')}`,
    }),
    target: account,
  },
  'account.cc_payment_due': {
    category: 'accounts',
    severity: 'warning',
    label: 'Credit card payment due',
    defaults: on,
    action: 'View account',
    render: (d) => ({ title: `${s(d, 'name', 'A card')} payment is due on ${s(d, 'date')}` }),
    target: account,
  },
  'account.reconcile_due': {
    category: 'accounts',
    severity: 'info',
    label: 'Reconciliation due',
    defaults: inbox,
    action: 'Reconcile',
    render: (d) => ({ title: `${s(d, 'name', 'An account')} has not been reconciled recently` }),
    target: (d) => (d.accountId ? `/accounts/${id(d, 'accountId')}/reconcile` : '/accounts'),
  },
  'recurrence.ending': {
    category: 'accounts',
    severity: 'info',
    label: 'Recurring transaction ending',
    defaults: inbox,
    action: 'View',
    render: (d) => ({
      title: `${s(d, 'name', 'A recurring transaction')} stops on ${s(d, 'date')}`,
    }),
    target: (d) => (d.recurrenceId ? `/recurring/${id(d, 'recurrenceId')}` : '/recurring'),
  },
  'digest.weekly': {
    category: 'reports',
    severity: 'info',
    label: 'Weekly summary',
    defaults: on,
    action: 'Open report',
    render: (d) => ({
      title: 'Your week in money',
      detail: `Spent ${money(d, 'spent')}, earned ${money(d, 'earned')}${d.top ? `. Top: ${s(d, 'top')}` : ''}`,
    }),
    target: report,
  },
  'digest.monthly': {
    category: 'reports',
    severity: 'info',
    label: 'Monthly summary',
    defaults: all,
    action: 'Open report',
    render: (d) => ({
      title: `Your summary for ${s(d, 'month', 'last month')}`,
      detail: `Spent ${money(d, 'spent')}, earned ${money(d, 'earned')}${d.top ? `. Top: ${s(d, 'top')}` : ''}`,
    }),
    target: report,
  },
  'report.scheduled': {
    category: 'reports',
    severity: 'info',
    label: 'Scheduled report',
    defaults: inbox,
    action: 'Open report',
    render: (d) => ({ title: `Scheduled report: ${s(d, 'name', 'report')}` }),
    target: (d) => (d.query ? `/reports/custom?${s(d, 'query')}` : '/reports'),
  },
  'connection.failing': {
    category: 'connections',
    severity: 'critical',
    label: 'Connection failing',
    defaults: on,
    action: 'Fix connection',
    // Name the cause: a rejected token and an unreachable host need different fixes.
    render: (d) => ({
      title:
        d.status === 'unauthorised'
          ? `${s(d, 'label', 'A Firefly connection')} rejected its token`
          : `${s(d, 'label', 'A Firefly connection')} could not be reached`,
    }),
    target: () => '/settings/connections',
  },
  'connection.recovered': {
    category: 'connections',
    severity: 'success',
    label: 'Connection recovered',
    defaults: inbox,
    action: 'Open dashboard',
    render: (d) => ({ title: `${s(d, 'label', 'A Firefly connection')} is working again` }),
    target: () => '/dashboard',
  },
  'connection.version_changed': {
    category: 'connections',
    severity: 'info',
    label: 'Firefly III version changed',
    defaults: inbox,
    action: 'View',
    render: (d) => ({
      title: `Firefly III went from ${s(d, 'from')} to ${s(d, 'to')}`,
    }),
    target: () => '/settings/firefly',
  },
  'fx.rate_missing': {
    category: 'connections',
    severity: 'warning',
    label: 'Missing exchange rate',
    defaults: inbox,
    action: 'Add a rate',
    render: (d) => ({ title: `No exchange rate for ${s(d, 'codes')}; budgets leave it out` }),
    target: () => '/exchange-rates',
  },
  'security.new_sign_in': {
    category: 'security',
    severity: 'critical',
    label: 'Sign-in from a new device',
    defaults: all,
    locked: true,
    action: 'Review',
    render: (d) => ({
      title: 'New sign-in to your account',
      detail: [s(d, 'device'), s(d, 'ip')].filter(Boolean).join(' · '),
    }),
    target: security,
  },
  'security.password_changed': {
    category: 'security',
    severity: 'critical',
    label: 'Password changed',
    defaults: { inApp: true, push: false, email: true },
    locked: true,
    action: 'Review',
    render: () => ({ title: 'Your password was changed' }),
    target: security,
  },
  'security.mfa_disabled': {
    category: 'security',
    severity: 'critical',
    label: 'Two-factor turned off',
    defaults: all,
    locked: true,
    action: 'Review',
    render: () => ({ title: 'Two-factor authentication was turned off' }),
    target: security,
  },
  'security.recovery_codes_low': {
    category: 'security',
    severity: 'warning',
    label: 'Few recovery codes left',
    defaults: inbox,
    locked: true,
    action: 'Review',
    render: (d) => ({ title: `Only ${plural(d.count, 'recovery code')} left` }),
    target: security,
  },
  'admin.user_signed_up': {
    category: 'system',
    severity: 'info',
    label: 'New account on this instance',
    defaults: inbox,
    action: 'Manage users',
    render: (d) => ({ title: `${s(d, 'email', 'Someone')} created an account` }),
    target: () => '/admin/users',
  },
  test: {
    category: 'system',
    severity: 'info',
    label: 'Test notification',
    defaults: { inApp: true, push: true, email: false },
    action: 'Open',
    render: () => ({ title: 'Test notification from Firefly Studio' }),
    target: () => '/notifications',
  },
} satisfies Record<string, Definition>;

export type Kind = keyof typeof CATALOG;

export const isKind = (value: string): value is Kind => Object.hasOwn(CATALOG, value);
export const definitionOf = (kind: string): Definition | undefined =>
  isKind(kind) ? CATALOG[kind] : undefined;

/** Words for a stored row, including one whose kind this version no longer knows. */
export function describeNotification(kind: string, payload: NotificationData): Rendered {
  return definitionOf(kind)?.render(payload) ?? { title: 'Notification' };
}

/** Always a path from the table above, never a URL taken from the payload. */
export function targetOf(kind: string, payload: NotificationData): string {
  return definitionOf(kind)?.target(payload) ?? '/notifications';
}

/** What may appear on a lock screen. */
export function pushText(
  kind: string,
  payload: NotificationData,
  showAmounts: boolean,
): { title: string; body: string } {
  const { title, detail } = describeNotification(kind, payload);
  return { title, body: showAmounts ? (detail ?? '') : '' };
}
