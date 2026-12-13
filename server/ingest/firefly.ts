import 'server-only';
import { callFirefly, FireflyRequestError } from '@/server/firefly/client';
import { invalidateTags } from '@/server/firefly/cache';
import { getConnectionToken } from '@/server/connections';
import { addDaysYmd, fromIso, toIso } from '@/lib/ingest/dates';
import { Decimal } from '@/lib/money';
import type { SplitLike } from '@/lib/agent/patch-plan';
import type { Candidate, Directory } from '@/lib/ingest/types';

/**
 * Firefly, as Capture sees it.
 *
 * Everything else in the app reaches Firefly through the signed-in user's session. A message
 * arrives with no browser and no session — only a source — so this layer takes the connection
 * explicitly and goes through the same `callFirefly` (SSRF guard, timeout, error mapping).
 */

interface AccountPage {
  data: {
    id?: string;
    attributes: { name: string; active?: boolean; account_role?: string | null };
  }[];
  meta?: { pagination?: { total_pages?: number } };
}

interface GroupResponse {
  data: { id: string; attributes: { transactions: { transaction_journal_id: string }[] } };
}

interface SplitRow {
  transaction_journal_id?: string;
  amount: string;
  description: string;
  source_name: string | null;
  destination_name: string | null;
  external_id: string | null;
  type: string;
}
interface ListResponse {
  data: { id: string; attributes: { transactions: SplitRow[] } }[];
  meta?: { pagination?: { total_pages?: number } };
}

const DIRECTORY_TTL_MS = 5 * 60 * 1000;
const FORCE_MIN_AGE_MS = 3000;
const directories = new Map<string, { at: number; value: Directory }>();

export class Ledger {
  private constructor(
    readonly connectionId: string,
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  static async open(userId: string, connectionId: string): Promise<Ledger | null> {
    const credentials = await getConnectionToken(userId, connectionId);
    return credentials ? new Ledger(connectionId, credentials.baseUrl, credentials.token) : null;
  }

  private call<T>(
    path: string,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
    body?: unknown,
  ): Promise<T> {
    return callFirefly<T>({ baseUrl: this.baseUrl, token: this.token, path, method, body });
  }

  private async names(type: string, cards?: Set<string>): Promise<Set<string>> {
    const out = new Set<string>();
    for (let page = 1; page <= 30; page += 1) {
      const result = await this.call<AccountPage>(
        `/v1/accounts?type=${type}&limit=200&page=${page}`,
      );
      for (const row of result.data) {
        out.add(row.attributes.name);
        if (cards && row.attributes.account_role === 'ccAsset') cards.add(row.attributes.name);
      }
      if (page >= (result.meta?.pagination?.total_pages ?? 1)) break;
    }
    return out;
  }

  private async categoryNames(): Promise<Set<string>> {
    const out = new Set<string>();
    for (let page = 1; page <= 10; page += 1) {
      const result = await this.call<AccountPage>(`/v1/categories?limit=200&page=${page}`);
      for (const row of result.data) out.add(row.attributes.name);
      if (page >= (result.meta?.pagination?.total_pages ?? 1)) break;
    }
    return out;
  }

  /** The user's account and budget names, cached for five minutes. null when Firefly cannot be read. */
  async directory(force = false): Promise<Directory | null> {
    const hit = directories.get(this.connectionId);
    if (!force && hit && Date.now() - hit.at < DIRECTORY_TTL_MS) return hit.value;
    // A burst of forced reads (a batch of entries naming a new payee) reads Firefly once.
    if (force && hit && Date.now() - hit.at < FORCE_MIN_AGE_MS) return hit.value;
    try {
      const card = new Set<string>();
      const [asset, expense, revenue, liability, budgets, category] = await Promise.all([
        this.names('asset', card),
        this.names('expense'),
        this.names('revenue'),
        this.names('liabilities'),
        this.call<{ data: { attributes: { name: string } }[] }>('/v1/budgets?limit=200'),
        this.categoryNames(),
      ]);
      const value: Directory = {
        asset,
        expense,
        revenue,
        liability,
        budget: new Set(budgets.data.map((b) => b.attributes.name)),
        category,
        card,
      };
      directories.set(this.connectionId, { at: Date.now(), value });
      return value;
    } catch {
      return hit?.value ?? null;
    }
  }

  forgetDirectory(): void {
    directories.delete(this.connectionId);
  }

  private async onDay(date: string, spread: number): Promise<SplitRow[]> {
    const day = fromIso(date);
    if (!day) return [];
    const start = toIso(addDaysYmd(day, -spread));
    const end = toIso(addDaysYmd(day, spread));
    const rows: SplitRow[] = [];
    for (let page = 1; page <= 5; page += 1) {
      const result = await this.call<ListResponse>(
        `/v1/transactions?start=${start}&end=${end}&type=all&limit=100&page=${page}`,
      );
      for (const group of result.data) rows.push(...group.attributes.transactions);
      if (page >= (result.meta?.pagination?.total_pages ?? 1)) break;
    }
    return rows;
  }

  /** A provider id (a provider's own id) or our own message id already on a transaction. */
  async hasExternalId(externalId: string): Promise<boolean> {
    try {
      const result = await this.call<{ data: unknown[] }>(
        `/v1/search/transactions?query=${encodeURIComponent(`external_id_is:"${externalId}"`)}&limit=1`,
      );
      return result.data.length > 0;
    } catch {
      return false;
    }
  }

  /** The group that already carries this external id (our own message id), if any. */
  async groupByExternalId(externalId: string): Promise<string | null> {
    try {
      const result = await this.call<{ data: { id: string }[] }>(
        `/v1/search/transactions?query=${encodeURIComponent(`external_id_is:"${externalId}"`)}&limit=1`,
      );
      return result.data[0]?.id ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Firefly looks a withdrawal's destination up among expense accounts, so a *liability* named
   * there would be created again as a new expense account. Its id is unambiguous.
   */
  private async liabilityId(name: string): Promise<string | null> {
    const wanted = name.trim().toLowerCase();
    for (let page = 1; page <= 10; page += 1) {
      const result = await this.call<AccountPage>(
        `/v1/accounts?type=liabilities&limit=200&page=${page}`,
      );
      const hit = result.data.find((row) => row.attributes.name.trim().toLowerCase() === wanted);
      if (hit?.id) return hit.id;
      if (page >= (result.meta?.pagination?.total_pages ?? 1)) break;
    }
    return null;
  }

  private async splitOf(
    c: Candidate,
    externalId: string,
    note: string,
    directory: Directory | null,
  ): Promise<Record<string, unknown>> {
    const split: Record<string, unknown> = {
      type: c.type,
      date: c.date,
      amount: c.amount,
      description: c.description,
      currency_code: c.currency,
      source_name: c.source,
      destination_name: c.destination,
      external_id: externalId,
      notes: note,
    };
    const only = (name: string | null, here: ReadonlySet<string>, other: ReadonlySet<string>) =>
      !!name &&
      [...here].some((n) => n.toLowerCase() === name.toLowerCase()) &&
      ![...other].some((n) => n.toLowerCase() === name.toLowerCase());
    if (
      directory &&
      c.type === 'withdrawal' &&
      only(c.destination, directory.liability, directory.expense)
    ) {
      const id = await this.liabilityId(c.destination!);
      if (id) {
        split.destination_id = id;
        delete split.destination_name;
      }
    }
    if (
      directory &&
      c.type === 'deposit' &&
      only(c.source, directory.liability, directory.revenue)
    ) {
      const id = await this.liabilityId(c.source!);
      if (id) {
        split.source_id = id;
        delete split.source_name;
      }
    }
    if (c.category) split.category_name = c.category;
    if (c.budget) split.budget_name = c.budget;
    if (c.tags.length > 0) split.tags = c.tags;
    if (c.foreignAmount && c.foreignCurrency && c.foreignCurrency !== c.currency) {
      split.foreign_amount = c.foreignAmount;
      split.foreign_currency_code = c.foreignCurrency;
    }
    return split;
  }

  /** What is booked on a day (for the duplicate checks that need the rows themselves). */
  async rowsOn(date: string): Promise<SplitRow[]> {
    try {
      return await this.onDay(date, 0);
    } catch {
      return [];
    }
  }

  /** Same day, same amount, and the same description or the same pair of accounts. */
  async findDuplicate(c: Candidate): Promise<boolean> {
    try {
      const rows = await this.onDay(c.date, 0);
      return rows.some(
        (r) =>
          new Decimal(r.amount).abs().eq(new Decimal(c.amount)) &&
          (r.description.trim().toLowerCase() === c.description.trim().toLowerCase() ||
            ((r.source_name ?? '') === (c.source ?? '') &&
              (r.destination_name ?? '') === (c.destination ?? ''))),
      );
    } catch {
      return false;
    }
  }

  /** Any transaction with this amount within a day either side — the other half of a payment already booked. */
  async sameAmountBooked(amount: string, date: string): Promise<boolean> {
    try {
      const rows = await this.onDay(date, 1);
      return rows.some((r) => new Decimal(r.amount).abs().minus(new Decimal(amount)).abs().lt(0.5));
    } catch {
      return false;
    }
  }

  /** One transaction made of one or more splits (a loan installment is two). */
  async createGroup(
    parts: { candidate: Candidate; externalId: string }[],
    opts: { applyRules: boolean; note: string; title?: string },
  ): Promise<{ groupId: string }> {
    const directory = await this.directory();
    const transactions = await Promise.all(
      parts.map((p) => this.splitOf(p.candidate, p.externalId, opts.note, directory)),
    );
    const result = await this.call<GroupResponse>('/v1/transactions', 'POST', {
      error_if_duplicate_hash: false,
      apply_rules: opts.applyRules,
      fire_webhooks: true,
      ...(opts.title && parts.length > 1 ? { group_title: opts.title } : {}),
      transactions,
    });
    // New payees and the fallback account may now exist; the cached lists are stale.
    this.forgetDirectory();
    await invalidateTags(this.connectionId, [
      'transactions',
      'accounts',
      'summary',
      'insight',
      'charts',
    ]);
    return { groupId: result.data.id };
  }

  /** One transaction group, as Firefly has it. null when it does not exist (deleted behind our back). */
  async getGroup(id: string): Promise<{
    id: string;
    title: string | null;
    splits: SplitLike[];
  } | null> {
    try {
      const result = await this.call<{
        data: { id: string; attributes: { group_title: string | null; transactions: SplitLike[] } };
      }>(`/v1/transactions/${encodeURIComponent(id)}`);
      return {
        id: result.data.id,
        title: result.data.attributes.group_title,
        splits: result.data.attributes.transactions,
      };
    } catch (error) {
      if (error instanceof FireflyRequestError && error.code === 'not_found') return null;
      throw error;
    }
  }

  /** Run the writes of a revision plan in order, then drop what the ledger cached. */
  async writeSteps(groupId: string, steps: Record<string, unknown>[]): Promise<void> {
    for (const step of steps) {
      await this.call(`/v1/transactions/${encodeURIComponent(groupId)}`, 'PUT', step);
    }
    this.forgetDirectory();
    await this.forget();
  }

  async deleteGroup(id: string): Promise<void> {
    await this.call(`/v1/transactions/${encodeURIComponent(id)}`, 'DELETE');
    await this.forget();
  }

  /** The id of a liability account by name, for booking to it without creating a payee. */
  /** One of the user's own accounts with its balance at the end of a day. Never cached. */
  async accountOn(
    name: string,
    date: string,
  ): Promise<{ balance: string; currency: string | null; owedToUs: boolean } | null> {
    const wanted = name.trim().toLowerCase();
    for (const type of ['liabilities', 'asset']) {
      for (let page = 1; page <= 10; page += 1) {
        const result = await this.call<AccountPage>(
          `/v1/accounts?type=${type}&limit=200&page=${page}`,
        );
        const hit = result.data.find((r) => r.attributes.name.trim().toLowerCase() === wanted);
        if (hit?.id) {
          const { data } = await this.call<{
            data: {
              attributes: {
                current_balance?: string;
                currency_code?: string;
                liability_direction?: string | null;
              };
            };
          }>(`/v1/accounts/${hit.id}?date=${date}`);
          if (data.attributes.current_balance === undefined) return null;
          return {
            balance: data.attributes.current_balance,
            currency: data.attributes.currency_code?.toUpperCase() ?? null,
            // Firefly: "debit" is a debt of ours, "credit" one owed to us.
            owedToUs: data.attributes.liability_direction === 'credit',
          };
        }
        if (page >= (result.meta?.pagination?.total_pages ?? 1)) break;
      }
    }
    return null;
  }

  liabilityIdByName(name: string): Promise<string | null> {
    return this.liabilityId(name);
  }

  private forget(): Promise<void> {
    return invalidateTags(this.connectionId, [
      'transactions',
      'accounts',
      'summary',
      'insight',
      'charts',
    ]);
  }

  create(
    c: Candidate,
    opts: { externalId: string; applyRules: boolean; note: string },
  ): Promise<{ groupId: string }> {
    return this.createGroup([{ candidate: c, externalId: opts.externalId }], opts);
  }
}

export { FireflyRequestError };
