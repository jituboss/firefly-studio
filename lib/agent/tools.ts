import { z } from 'zod';
import { entrySchema } from './structured';
import type { Scope } from './scopes';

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
  'revise',
  'undo',
  'list',
  'report',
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
] as const;
export type ReportName = (typeof REPORTS)[number];

export const RANGES = [
  'this-month',
  'last-month',
  'this-quarter',
  'year-to-date',
  'last-12-months',
  'this-year',
  'last-year',
] as const;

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
    start: day.optional(),
    end: day.optional(),
    query: z.string().trim().max(200).optional().describe('Firefly search text.'),
    type: z.enum(['withdrawal', 'deposit', 'transfer']).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(25),
    page: z.coerce.number().int().min(1).max(200).default(1),
  }),

  report: z.object({
    report: z.enum(REPORTS),
    range: z.enum(RANGES).optional().describe('Default: this-month.'),
    start: day.optional(),
    end: day.optional(),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{3}$/)
      .optional()
      .describe('Show figures in this currency. Default: your primary currency.'),
    limit: z.coerce.number().int().min(1).max(50).default(10),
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
      'Figures computed by Studio, the same ones its report pages show: balances, spending, income, cashflow, budgets, dues, top_payees, bills. Quote them, do not recompute them.',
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
