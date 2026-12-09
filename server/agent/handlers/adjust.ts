import 'server-only';
import { ok, refused, type EnvelopeBody } from '@/lib/agent/envelope';
import { plugPlan, type AccountKind, type PlugPlan } from '@/lib/agent/adjust-plan';
import type { ToolInput } from '@/lib/agent/tools';
import { fireflyWrite } from '@/server/firefly/api';
import {
  getAccount,
  getAccountBalanceOn,
  getAccountsSafe,
  getReconciliationAccounts,
  searchAccounts,
} from '@/server/firefly/queries';
import type { Account } from '@/server/firefly/types';
import {
  correctionPlan,
  findReconciliationAccount,
  reconciliationAccountName,
} from '@/lib/reconcile';
import { resolveAccount } from '@/lib/ingest/pipeline';
import { loadCompiledMappings } from '@/server/ingest/mappings';
import { subtract, toApiString, toDecimal } from '@/lib/money';
import { toIso } from '@/lib/ingest/dates';
import { daysBetween, fromIso } from '@/lib/ingest/dates';
import type { AgentContext } from '../context';
import { createDraft, spendDraft } from '../drafts';
import { accountAfter } from '../account-after';
import { done } from './shared';

/**
 * `adjust`: make an account's balance match what a statement says. Always two calls — the first
 * only works out and describes the correction; only a second call carrying the `confirm_token`
 * writes anything.
 *
 * Two ways to book the gap, chosen by the owner on the agent:
 *   - `reconcile` — Firefly's own reconciliation holding account, with Studio's reconciliation
 *     arithmetic, so it is the correction the Reconcile page would have written (asset accounts).
 *   - `plug` — a deposit from a revenue account the owner named, or a withdrawal to an expense
 *     account the owner named; for cards and loans too. Accounts are never created.
 */

type Looked =
  | { error: EnvelopeBody }
  | {
      account: Account;
      kind: AccountKind;
      currency: string;
      decimals: number;
      book: string;
    };

async function findAccount(ctx: AgentContext, name: string): Promise<Account | null> {
  const [assets, liabilities] = await Promise.all([
    getAccountsSafe({ type: 'asset', limit: 300 }),
    getAccountsSafe({ type: 'liabilities', limit: 300 }),
  ]);
  const all = [...assets.data, ...liabilities.data];
  const wanted = name.trim().toLowerCase();
  const direct = all.find((a) => a.attributes.name.trim().toLowerCase() === wanted);
  if (direct) return direct;
  // Then the owner's nicknames, the way `record` reads them.
  const [mappings, directory] = await Promise.all([
    loadCompiledMappings(ctx.userId),
    (await ctx.ledger()).directory(),
  ]);
  const hit = resolveAccount(null, name, '', mappings, directory);
  return hit
    ? (all.find((a) => a.attributes.name.trim().toLowerCase() === hit.name.toLowerCase()) ?? null)
    : null;
}

const kindOf = (a: Account): AccountKind =>
  a.attributes.type === 'liabilities' || a.attributes.account_role === 'ccAsset'
    ? 'liability'
    : 'asset';

async function look(ctx: AgentContext, name: string, date: string): Promise<Looked> {
  const account = await findAccount(ctx, name);
  if (!account) {
    return {
      error: refused(
        'unknown_account',
        `“${name}” is not one of the owner’s accounts or nicknames. See \`vocabulary\`.`,
      ),
    };
  }
  // Read past the cache: a stale balance would "correct" money that is not missing.
  const book =
    (await getAccountBalanceOn(account.id, date, { noCache: true })).data.attributes
      .current_balance ?? '0';
  return {
    account,
    kind: kindOf(account),
    currency: (
      account.attributes.currency_code ?? (await ctx.connection()).primaryCurrency
    ).toUpperCase(),
    decimals: account.attributes.currency_decimal_places ?? 2,
    book,
  };
}

/** An existing revenue or expense account by name. Never created. */
async function plugAccount(
  name: string | null,
  type: 'revenue' | 'expense',
  setting: string,
): Promise<{ id: string; name: string } | { error: EnvelopeBody }> {
  if (!name) {
    return {
      error: refused(
        'not_allowed',
        `The owner has not set ${setting} for this agent, so Studio cannot book that correction. They can set it under Capture → Agents.`,
      ),
    };
  }
  const found = (await searchAccounts(name)).data.filter(
    (row) => row.attributes.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  for (const row of found) {
    const account = (await getAccount(row.id)).data;
    if (account.attributes.type === type) return { id: account.id, name: account.attributes.name };
  }
  return {
    error: refused(
      'unknown_account',
      `“${name}” (${setting}) is not an existing ${type} account in Firefly. Studio never creates accounts; the owner needs to fix this setting or create it.`,
    ),
  };
}

export async function adjust(ctx: AgentContext, input: ToolInput<'adjust'>) {
  return ctx.run(async () => {
    const mode = ctx.settings.adjustMode;

    if (input.confirm_token) {
      const spent = await spendDraft(ctx.sourceId, 'adjust', input.confirm_token);
      if (!spent.ok) {
        return done(
          spent.reason === 'expired'
            ? refused(
                'confirm_expired',
                'That confirmation has expired. Start the adjustment again.',
              )
            : refused(
                'confirm_token_invalid',
                'That confirm_token is not valid, or was already used.',
              ),
        );
      }
      const p = spent.payload as {
        account: string;
        balance: string;
        date: string;
        difference: string;
      };
      return mode === 'plug' ? bookPlug(ctx, p) : bookReconcile(ctx, p);
    }

    if (!input.account || input.balance === undefined) {
      return done(
        refused(
          'invalid_input',
          'Send `account` and `balance`, or a `confirm_token` from an earlier draft.',
        ),
      );
    }
    const date = input.date ?? toIso(ctx.today());
    const stated = fromIso(date);
    const age = stated ? daysBetween(ctx.today(), stated) : null;
    if (!stated || age === null || age < 0 || age > 366 * 5) {
      return done(
        refused('invalid_input', 'The date must be today or in the past, within five years.'),
      );
    }
    return mode === 'plug'
      ? draftPlug(ctx, input.account, input.balance, date)
      : draftReconcile(ctx, input.account, input.balance, date);
  });
}

// ── plug mode ─────────────────────────────────────────────────────────────────────────────────

async function planPlug(ctx: AgentContext, name: string, balance: string, date: string) {
  const seen = await look(ctx, name, date);
  if ('error' in seen) return { error: seen.error };
  const result = plugPlan({
    kind: seen.kind,
    book: seen.book,
    stated: balance,
    decimals: seen.decimals,
  });
  if (!result.ok) return { error: refused('invalid_input', result.message) };
  return { error: undefined, seen, plan: result.plan };
}

const wording = (
  kind: AccountKind,
  name: string,
  plan: PlugPlan,
  currency: string,
  plug: string,
) =>
  kind === 'liability'
    ? `${plan.direction === 'up' ? 'Take' : 'Add'} ${plan.amount} ${currency} ${plan.direction === 'up' ? 'off' : 'to'} what is owed on ${name} (a ${plan.type} ${plan.type === 'deposit' ? 'from' : 'to'} ${plug}), so it owes ${plan.owedAfter}.`
    : `${plan.direction === 'up' ? 'Add' : 'Take'} ${plan.amount} ${currency} ${plan.direction === 'up' ? 'to' : 'out of'} ${name} (a ${plan.type} ${plan.type === 'deposit' ? 'from' : 'to'} ${plug}), so it reads ${plan.target}.`;

async function draftPlug(ctx: AgentContext, name: string, balance: string, date: string) {
  const planned = await planPlug(ctx, name, balance, date);
  if (planned.error) return done(planned.error);
  const { seen, plan } = planned;
  const label = seen.account.attributes.name;
  if (!plan) {
    return done(
      ok(
        `${label} already ${seen.kind === 'liability' ? 'owes' : 'reads'} ${balance} ${seen.currency}. Nothing to correct.`,
      ),
    );
  }
  const plug =
    plan.type === 'deposit'
      ? await plugAccount(
          ctx.settings.adjustUpSource,
          'revenue',
          'the account to book increases against',
        )
      : await plugAccount(
          ctx.settings.adjustDownDestination,
          'expense',
          'the account to book decreases against',
        );
  if ('error' in plug) return done(plug.error);

  const token = await createDraft({
    userId: ctx.userId,
    sourceId: ctx.sourceId,
    kind: 'adjust',
    payload: { account: label, balance, date, difference: plan.amount + plan.type },
  });
  const what = wording(seen.kind, label, plan, seen.currency, plug.name);
  const state =
    seen.kind === 'liability'
      ? `Studio books ${label} as owing ${plan.owedBefore} ${seen.currency}, you say ${balance} is owed.`
      : `Studio books ${label} as ${plan.book} ${seen.currency}, you say ${balance}.`;
  return done({
    status: 'needs_review',
    message: `Not booked yet. ${state} ${what} Call adjust again with the confirm_token to do it.`,
    requires_confirmation: {
      what,
      why: 'Balance corrections are only booked after a second, confirming call.',
      confirm_token: token,
    },
    data: {
      mode: 'plug',
      account: label,
      kind: seen.kind,
      studio_balance: plan.book,
      stated_balance: balance,
      gap: plan.amount,
      direction: plan.direction,
      booked_as: plan.type,
      against: plug.name,
      balance_after: plan.target,
      ...(seen.kind === 'liability'
        ? { owed_before: plan.owedBefore, owed_after: plan.owedAfter }
        : {}),
      date,
    },
  });
}

async function bookPlug(
  ctx: AgentContext,
  p: { account: string; balance: string; date: string; difference: string },
) {
  const planned = await planPlug(ctx, p.account, p.balance, p.date);
  if (planned.error) return done(planned.error);
  const { seen, plan } = planned;
  if (!plan) return done(ok('The balance already matches. Nothing was changed.'));
  if (plan.amount + plan.type !== p.difference) {
    return done(
      refused(
        'draft_stale',
        `The balance moved since the draft (the gap is now ${plan.amount}). Nothing was changed; start again.`,
      ),
    );
  }
  const plug =
    plan.type === 'deposit'
      ? await plugAccount(
          ctx.settings.adjustUpSource,
          'revenue',
          'the account to book increases against',
        )
      : await plugAccount(
          ctx.settings.adjustDownDestination,
          'expense',
          'the account to book decreases against',
        );
  if ('error' in plug) return done(plug.error);

  const own = seen.account.id;
  await fireflyWrite('/v1/transactions', 'POST', {
    // The owner's rules must not turn a correction into a budgeted expense.
    apply_rules: false,
    error_if_duplicate_hash: false,
    transactions: [
      {
        type: plan.type,
        date: p.date,
        amount: plan.amount,
        description: `Balance correction (${p.date})`,
        currency_code: seen.currency,
        source_id: plan.type === 'deposit' ? plug.id : own,
        destination_id: plan.type === 'deposit' ? own : plug.id,
        category_name: ctx.settings.adjustCategory,
        tags: [ctx.settings.sourceTag],
        external_id: `agent:${ctx.callId}`,
        notes: `Recorded by the agent “${ctx.label}” via Firefly Studio`,
      },
    ],
  });
  const label = seen.account.attributes.name;
  const after = await accountAfter(ctx, label);
  return done({
    status: 'booked',
    message:
      seen.kind === 'liability'
        ? `Corrected ${label}: ${plan.direction === 'up' ? 'took' : 'added'} ${plan.amount} ${seen.currency} ${plan.direction === 'up' ? 'off' : 'to'} what is owed, so it owes ${plan.owedAfter}.`
        : `Corrected ${label}: ${plan.direction === 'up' ? 'added' : 'took'} ${plan.amount} ${seen.currency} ${plan.direction === 'up' ? 'to' : 'out of'} it so it reads ${plan.target}.`,
    ...(after ? { data: { account_after: after } } : {}),
  });
}

// ── reconcile mode (Firefly's own holding account) ────────────────────────────────────────────

async function workReconcile(ctx: AgentContext, name: string, balance: string, date: string) {
  const seen = await look(ctx, name, date);
  if ('error' in seen) return { error: seen.error };
  if (seen.kind !== 'asset') {
    return {
      error: refused(
        'invalid_input',
        `${seen.account.attributes.name} is a card or loan. Correcting those needs the owner to switch this agent’s balance corrections to “plug” mode (Capture → Agents).`,
      ),
    };
  }
  const difference = toApiString(subtract(seen.book, balance), seen.decimals);
  const holding = findReconciliationAccount(
    (await getReconciliationAccounts({ noCache: true })).data,
    seen.account.attributes.name,
    seen.currency,
  );
  return { error: undefined, ...seen, difference, holding };
}

async function draftReconcile(ctx: AgentContext, name: string, balance: string, date: string) {
  const result = await workReconcile(ctx, name, balance, date);
  if (result.error) return done(result.error);
  if (toDecimal(result.difference).isZero()) {
    return done(
      ok(
        `${result.account.attributes.name} already reads ${balance} ${result.currency}. Nothing to correct.`,
      ),
    );
  }
  if (!result.holding) return done(missingHolding(result.account.attributes.name, result.currency));

  const drain = toDecimal(result.difference).gt(0);
  const amount = toDecimal(result.difference).abs().toString();
  const token = await createDraft({
    userId: ctx.userId,
    sourceId: ctx.sourceId,
    kind: 'adjust',
    payload: {
      account: result.account.attributes.name,
      balance,
      date,
      difference: result.difference,
    },
  });
  const what = `${drain ? 'Take' : 'Add'} ${amount} ${result.currency} ${drain ? 'out of' : 'to'} ${result.account.attributes.name}, so it reads ${balance}.`;
  return done({
    status: 'needs_review',
    message: `Not booked yet. Studio books ${result.account.attributes.name} as ${result.book} ${result.currency}, you say ${balance}. ${what} Call adjust again with the confirm_token to do it.`,
    requires_confirmation: {
      what,
      why: 'Balance corrections are only booked after a second, confirming call.',
      confirm_token: token,
    },
    data: {
      mode: 'reconcile',
      account: result.account.attributes.name,
      studio_balance: result.book,
      stated_balance: balance,
      difference: result.difference,
      date,
    },
  });
}

async function bookReconcile(
  ctx: AgentContext,
  p: { account: string; balance: string; date: string; difference: string },
) {
  const now = await workReconcile(ctx, p.account, p.balance, p.date);
  if (now.error) return done(now.error);
  if (!now.holding) return done(missingHolding(p.account, now.currency));
  if (now.difference !== p.difference) {
    return done(
      refused(
        'draft_stale',
        `The balance moved since the draft (the gap is now ${now.difference}, it was ${p.difference}). Nothing was changed; start again.`,
      ),
    );
  }
  const plan = correctionPlan({
    difference: now.difference,
    assetAccountId: now.account.id,
    reconciliationAccountId: now.holding.id,
    start: p.date,
    end: p.date,
    decimals: now.decimals,
  });
  if (!plan) return done(ok('The balance already matches. Nothing was changed.'));
  await fireflyWrite('/v1/transactions', 'POST', {
    transactions: [
      {
        type: 'reconciliation',
        date: p.date,
        amount: plan.amount,
        description: plan.description,
        source_id: plan.sourceId,
        destination_id: plan.destinationId,
        currency_code: now.currency,
        reconciled: true,
      },
    ],
  });
  const after = await accountAfter(ctx, now.account.attributes.name);
  return done({
    status: 'booked',
    message: `Corrected ${now.account.attributes.name}: ${plan.direction === 'drain' ? 'took' : 'added'} ${plan.amount} ${now.currency} ${plan.direction === 'drain' ? 'out of' : 'to'} it so it reads ${p.balance}.`,
    ...(after ? { data: { account_after: after } } : {}),
  });
}

const missingHolding = (account: string, currency: string) =>
  refused(
    'no_reconciliation_account',
    `Firefly has not created its “${reconciliationAccountName(account, currency)}” holding account yet, and its API cannot create one. The owner needs to reconcile this account once in Firefly itself, or switch this agent’s balance corrections to “plug” mode (Capture → Agents); after that corrections work here.`,
  );
