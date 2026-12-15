/**
 * The export centre's vocabulary: what can be downloaded, and what a request
 * for it may say.
 *
 * Pure so the route and the page agree, and so the rules can be tested without
 * a server. The route builds the upstream URL from THIS list only — a resource
 * name from the request is looked up here and never concatenated into a path.
 */

export const EXPORT_RESOURCES = [
  { id: 'transactions', label: 'Transactions', note: 'Every split, with dates and accounts.' },
  { id: 'accounts', label: 'Accounts', note: 'Asset, expense, revenue and liability accounts.' },
  { id: 'bills', label: 'Subscriptions', note: 'Bills and what they expect to be paid.' },
  { id: 'budgets', label: 'Budgets', note: 'Budgets with their limits.' },
  { id: 'categories', label: 'Categories', note: 'The category list.' },
  { id: 'piggy-banks', label: 'Piggy banks', note: 'Goals and what is set aside.' },
  { id: 'recurring', label: 'Recurring transactions', note: 'Schedules and their templates.' },
  { id: 'rules', label: 'Rules', note: 'Rules and rule groups.' },
  { id: 'tags', label: 'Tags', note: 'The tag list.' },
] as const;

export type ExportResource = (typeof EXPORT_RESOURCES)[number]['id'];

const IDS: ReadonlySet<string> = new Set(EXPORT_RESOURCES.map((entry) => entry.id));

export const isExportResource = (value: string): value is ExportResource => IDS.has(value);

/** Only transactions can be narrowed by date; Firefly ignores the rest. */
export const DATE_SCOPED: ReadonlySet<ExportResource> = new Set<ExportResource>(['transactions']);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day, not just something shaped like one. */
export function isCalendarDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export type ExportQuery = { ok: true; query: string } | { ok: false; error: string };

/**
 * The query string sent to Firefly. `start` and `end` come as a pair, in order,
 * and only for resources that take them; anything else is dropped rather than
 * forwarded.
 */
export function buildExportQuery(
  resource: ExportResource,
  start: string | null,
  end: string | null,
): ExportQuery {
  const params = new URLSearchParams({ type: 'csv' });
  const wantsRange = Boolean(start) || Boolean(end);
  if (wantsRange && DATE_SCOPED.has(resource)) {
    if (!start || !end) return { ok: false, error: 'Give both a start and an end date.' };
    if (!isCalendarDay(start) || !isCalendarDay(end)) {
      return { ok: false, error: 'Dates must be real days, written YYYY-MM-DD.' };
    }
    if (start > end) return { ok: false, error: 'The start must not be after the end.' };
    params.set('start', start);
    params.set('end', end);
  }
  return { ok: true, query: params.toString() };
}

/** A name we choose, so nothing Firefly or the request says reaches the header. */
export function exportFilename(resource: ExportResource, today: string): string {
  return `firefly-${resource}-${today}.csv`;
}
