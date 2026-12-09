import { z } from 'zod';
import { entrySchema } from './structured';
import type { Scope } from './scopes';
import { RANGES, RANGE_PATTERN } from './ranges';

export { RANGES };

/**
 * The one list of tools. REST routes, `openapi.json`, the `/tools` manifest and the MCP endpoint are
 * all generated from it, so a tool cannot exist in one place and be missing from another.
 *
 * Adding a field here is additive and safe within `/v1`; renaming or removing one is not.
 */

const flag = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((v) => v === true || v === 'true' || v === '1');

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const amount = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,12}(\.\d{1,4})?$/.test(v) && Number(v) > 0, {
    message: 'must be a positive number like 500 or 12.50',
  });
const signed = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^-?\d{1,12}(\.\d{1,4})?$/.test(v), {
    message: 'must be a number like 1250.40 or -300',
  });
const name = z.string().trim().min(1).max(120);

export const TOOL_NAMES = [
  'me',
  'vocabulary',
  'record',
  'record_many',
  'revise',
  'undo',
  'list',
  'report',
  'subscriptions',
  'alerts',
  'adjust',
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const REPORTS = [
  'balances',
  'spending',
  'income',
  'cashflow',
  'budgets',
  'dues',
  'top_payees',
  'bills',
  'liabilities',
  'networth',
  'compare',
  'monthly',
  'annual',
  'inactive',
] as const;
export type ReportName = (typeof REPORTS)[number];

export const GROUP_BYS = ['category', 'payee', 'budget', 'account', 'month'] as const;
export const SUBSCRIPTION_VIEWS = ['all', 'changes', 'missed', 'untracked'] as const;

/** A named period, or `month:YYYY-MM` / `year:YYYY`. */
const period = z.union([z.enum(RANGES), z.string().regex(RANGE_PATTERN)]);

export const VOCAB_KINDS = ['accounts', 'categories', 'budgets', 'payees', 'currencies'] as const;

export const schemas = {
  me: z.object({}),

  vocabulary: z.object({
    kind: z.enum(VOCAB_KINDS).optional().describe('Only this list. Default: all of them.'),
    q: z.string().trim().max(80).optional().describe('Only names containing this text.'),
    limit: z.coerce.number().int().min(1).max(500).default(200).describe('Per list.'),
  }),

  record: z.object({
    text: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .optional()
      .describe(
        'A bank message, or (if this source allows plain notes) casual text like "lunch 500 at Kimbap". Read by Studio.',
      ),
    entry: entrySchema
      .optional()
      .describe('A structured entry, for when you already know the amount and the payee.'),
    dry_run: flag.optional().describe('Read it and say what would be booked, without booking.'),
    allow_duplicate: flag
      .optional()
      .describe('Book it even if Studio thinks the same entry is already there.'),
    confirm_token: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe('From a `requires_confirmation` answer: book that entry now.'),
  }),

  record_many: z.object({
    entries: z
      .array(entrySchema)
      .min(1)
      .max(50)
      .describe(
        'Up to 50 structured entries, for example the rows read from a statement or receipt.',
      ),
    skip_existing: flag
      .default(true)
      .describe(
        'Skip a row that is already booked: the same day and amount with the same description or the same accounts. Each existing entry matches one row, so two identical payments are not both skipped when only one is booked.',
      ),
    dry_run: flag.optional().describe('Say what each row would do, without booking.'),
  }),

  revise: z.object({
    id: z.string().trim().min(1).max(64).describe('The `entry.id` from `record`.'),
    amount: amount.optional(),
    date: day.optional(),
    description: z.string().trim().min(1).max(200).optional(),
    payee: name.optional().describe('The other side: shop, payer, or receiving account.'),
    account: name.optional().describe('One of your own accounts.'),
    category: z.string().trim().max(120).nullable().optional().describe('null clears it.'),
    budget: z.string().trim().max(120).nullable().optional().describe('null clears it.'),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
    note: z.string().trim().max(500).optional(),
    dry_run: flag.optional(),
  }),

  undo: z.object({
    id: z.string().trim().min(1).max(64).describe('The `entry.id` from `record`.'),
    dry_run: flag.optional(),
  }),

  list: z.object({
    scope: z
      .enum(['all', 'mine'])
      .default('all')
      .describe('`mine`: only what this agent recorded, with the ids `revise` and `undo` take.'),
    range: period.optional().describe('A named period. Default: this-month (or `start`/`end`).'),
    start: day.optional(),
    end: day.optional(),
    query: z.string().trim().max(200).optional().describe('Firefly search text.'),
    type: z.enum(['withdrawal', 'deposit', 'transfer']).optional(),
    account: name.optional().describe('One of your accounts, by name or nickname (either side).'),
    payee: name.optional().describe('The shop, payer or receiving account.'),
    category: name.optional(),
    budget: name.optional(),
    tag: z.string().trim().min(1).max(40).optional(),
    min_amount: amount.optional(),
    max_amount: amount.optional(),
    description_contains: z.string().trim().min(1).max(100).optional(),
    sort: z
      .enum(['date_desc', 'amount_desc'])
      .default('date_desc')
      .describe('Newest first, or largest first.'),
    limit: z.coerce.number().int().min(1).max(50).default(25),
    page: z.coerce.number().int().min(1).max(200).default(1),
  }),

  report: z.object({
    report: z.enum(REPORTS),
    range: period.optional().describe('Default: this-month.'),
    start: day.optional(),
    end: day.optional(),
    against: period
      .optional()
      .describe('`compare`: the period to compare with. Default: the period before `range`.'),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{3}$/)
      .optional()
      .describe('Show figures in this currency. Default: your primary currency.'),
    category: name.optional().describe('`spending`, `income`, `top_payees`: only this category.'),
    payee: name.optional().describe('…only this payee (or payer).'),
    budget: name.optional().describe('…only this budget.'),
    account: name.optional().describe('…only this account, by name or nickname.'),
    group_by: z
      .enum(GROUP_BYS)
      .optional()
      .describe('`spending`, `income`: break the total down by this.'),
    months: z.coerce
      .number()
      .int()
      .min(1)
      .max(36)
      .default(12)
      .describe('`monthly`: how many months back, this one included.'),
    what: z
      .enum(['cashflow', 'card_dues'])
      .default('cashflow')
      .describe('`monthly`: income/spending/net per month, or each card’s balance owed per month.'),
    include_card_payments: flag
      .default(false)
      .describe(
        'Spending reports leave out payments to a card (withdrawals to a card liability, and any category the owner marked as not spending), because the purchases already counted. Set this to count them.',
      ),
    same_span: flag
      .default(false)
      .describe(
        '`compare` of a month still in progress: compare only the same number of days of the other period (1–18 Dec against 1–18 Nov), not the whole of it.',
      ),
    limit: z.coerce.number().int().min(1).max(50).default(10),
  }),

  subscriptions: z.object({
    what: z
      .enum(SUBSCRIPTION_VIEWS)
      .default('all')
      .describe(
        '`all` recurring charges; `changes` (the amount changed); `missed` (expected, did not come); `untracked` (not yet a bill or recurring transaction in Firefly).',
      ),
    refresh: flag
      .optional()
      .describe('Recompute now instead of using the answer from the last few hours.'),
    months: z.coerce
      .number()
      .int()
      .min(3)
      .max(36)
      .default(24)
      .describe('How much history to read.'),
    min_occurrences: z.coerce.number().int().min(2).max(12).default(3),
    tolerance_percent: z.coerce
      .number()
      .int()
      .min(5)
      .max(40)
      .default(15)
      .describe('How far a charge may drift from its cadence and still count as on time.'),
  }),

  alerts: z.object({
    date: day.optional().describe('The day to check. Default: today.'),
    bills_days: z.coerce.number().int().min(0).max(60).optional(),
    card_days: z.coerce.number().int().min(0).max(60).optional(),
    budget_spent_percent: z.coerce.number().int().min(1).max(100).optional(),
    budget_ahead_points: z.coerce.number().int().min(0).max(100).optional(),
    unusual_multiple: z.coerce.number().int().min(1).max(100).optional(),
    unusual_floor: amount.optional(),
    big_amount: amount.optional(),
  }),

  adjust: z.object({
    account: name.optional().describe('One of your asset accounts.'),
    balance: signed
      .optional()
      .describe('What the account really holds, e.g. from a statement. Studio works out the gap.'),
    date: day.optional().describe('The balance is as of the end of this day. Default: today.'),
    confirm_token: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe('From the draft this call returned: book the correction.'),
  }),
} as const satisfies Record<ToolName, z.ZodType>;

export interface ToolDef {
  name: ToolName;
  title: string;
  description: string;
  /** The scope a token needs. null: any valid token. */
  scope: Scope | null;
  /** Changes something in Firefly or in what Studio remembers (so honours `Idempotency-Key`). */
  mutates: boolean;
  /** May also be called with GET and query parameters. */
  get: boolean;
}

export const TOOLS: readonly ToolDef[] = [
  {
    name: 'me',
    title: 'Check the connection',
    description:
      'Who this token is, what it may do, and whether Studio is connected to Firefly. Needs no scope. Call it first.',
    scope: null,
    mutates: false,
    get: true,
  },
  {
    name: 'vocabulary',
    title: 'Names that exist',
    description:
      'The account, category, budget and payee names that exist in the ledger. Use these exact names in `record` and `revise`.',
    scope: 'read',
    mutates: false,
    get: true,
  },
  {
    name: 'record',
    title: 'Record a transaction',
    description:
      'Record money that moved. Send `text` (read by Studio, like a bank message) or a structured `entry`. Studio applies the owner’s rules and never invents accounts. Answers with what happened in one sentence; never asks a question back.',
    scope: 'capture',
    mutates: true,
    get: false,
  },
  {
    name: 'record_many',
    title: 'Record several transactions',
    description:
      'Record up to 50 structured entries at once (a statement or receipt). Each row goes through the same rules and gates as `record`; rows already booked are skipped and said so. Booked rows stay booked if another fails; every row has its own status.',
    scope: 'capture',
    mutates: true,
    get: false,
  },
  {
    name: 'revise',
    title: 'Change an entry you recorded',
    description:
      'Change an entry this agent recorded, within the time window the owner set. Cannot touch any other entry.',
    scope: 'entries',
    mutates: true,
    get: false,
  },
  {
    name: 'undo',
    title: 'Take back an entry you recorded',
    description:
      'Remove an entry this agent recorded, within the time window the owner set. Cannot touch any other entry.',
    scope: 'entries',
    mutates: true,
    get: false,
  },
  {
    name: 'list',
    title: 'List transactions',
    description:
      'Transactions in a period, or search them. With `scope: "mine"`, only what this agent recorded (with the ids `revise` and `undo` take).',
    scope: 'read',
    mutates: false,
    get: true,
  },
  {
    name: 'report',
    title: 'Run a report',
    description:
      'Figures computed by Studio, the same ones its report pages show: balances, spending, income, cashflow, budgets, dues, top_payees, bills, liabilities, networth, compare, monthly, annual, inactive. `spending`/`income` can be filtered and grouped. Every answer has a ready-to-relay `message`. Quote the figures, do not add up or annualise anything yourself.',
    scope: 'read',
    mutates: false,
    get: true,
  },
  {
    name: 'subscriptions',
    title: 'Recurring charges',
    description:
      'Recurring charges Studio found in the history (payee, typical amount, cadence, last and next date), which changed price, which were missed, and which are not yet a bill in Firefly.',
    scope: 'read',
    mutates: false,
    get: true,
  },
  {
    name: 'alerts',
    title: 'What needs attention',
    description:
      'Findings for a daily money check: bills due, card payments due, budgets running ahead, unusual spending. Thresholds come from the owner’s settings. Empty when quiet.',
    scope: 'read',
    mutates: false,
    get: true,
  },
  {
    name: 'adjust',
    title: 'Correct an account balance',
    description:
      'Two steps. First call with `account` and `balance`: Studio returns the difference and a `confirm_token`. Second call with only `confirm_token` books the correction.',
    scope: 'adjust',
    mutates: true,
    get: false,
  },
];

export const toolDef = (name: string): ToolDef | undefined => TOOLS.find((t) => t.name === name);

export type ToolInput<N extends ToolName> = z.output<(typeof schemas)[N]>;
