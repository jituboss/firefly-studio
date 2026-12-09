import 'server-only';
import { ok, refused } from '@/lib/agent/envelope';
import type { ToolInput } from '@/lib/agent/tools';
import { fireflyWrite } from '@/server/firefly/api';
import {
  getAccountBalanceOn,
  getAccountsSafe,
  getReconciliationAccounts,
} from '@/server/firefly/queries';
import {
  correctionPlan,
  findReconciliationAccount,
  reconciliationAccountName,
} from '@/lib/reconcile';
import { subtract, toApiString, toDecimal } from '@/lib/money';
import { toIso } from '@/lib/ingest/dates';
import { daysBetween, fromIso } from '@/lib/ingest/dates';
import type { AgentContext } from '../context';
import { createDraft, spendDraft } from '../drafts';
import { done } from './shared';

/**
 * `adjust`: make an account's balance match what a statement says. Always two calls —
 * the first only works out and describes the correction; only a second call carrying the
 * `confirm_token` writes anything. It uses Studio's own reconciliation arithmetic, so the
 * correction is the one the Reconcile page would have written.
 */

async function work(ctx: AgentContext, name: string, balance: string, date: string) {
  const accounts = (await getAccountsSafe({ type: 'asset', limit: 300 })).data;
  const account = accounts.find(
    (a) => a.attributes.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  if (!account)
    return {
      error: refused(
        'unknown_account',
        `“${name}” is not one of the owner’s asset accounts. See \`vocabulary\`.`,
      ),
    };
  const currency = account.attributes.currency_code ?? (await ctx.connection()).primaryCurrency;
  const decimals = account.attributes.currency_decimal_places ?? 2;

  // Read past the cache: a stale balance would "correct" money that is not missing.
  const book =
    (await getAccountBalanceOn(account.id, date, { noCache: true })).data.attributes
      .current_balance ?? '0';
  const difference = toApiString(subtract(book, balance), decimals);

  const holding = findReconciliationAccount(
    (await getReconciliationAccounts({ noCache: true })).data,
    account.attributes.name,
    currency,
  );
  return { account, currency, decimals, book, difference, holding };
}

export async function adjust(ctx: AgentContext, input: ToolInput<'adjust'>) {
  return ctx.run(async () => {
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
      const now = await work(ctx, p.account, p.balance, p.date);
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
      return done({
        status: 'booked',
        message: `Corrected ${now.account.attributes.name}: ${plan.direction === 'drain' ? 'took' : 'added'} ${plan.amount} ${now.currency} ${plan.direction === 'drain' ? 'out of' : 'to'} it so it reads ${p.balance}.`,
      });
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
    const result = await work(ctx, input.account, input.balance, date);
    if (result.error) return done(result.error);
    if (toDecimal(result.difference).isZero()) {
      return done(
        ok(
          `${result.account.attributes.name} already reads ${input.balance} ${result.currency}. Nothing to correct.`,
        ),
      );
    }
    if (!result.holding)
      return done(missingHolding(result.account.attributes.name, result.currency));

    const drain = toDecimal(result.difference).gt(0);
    const amount = toDecimal(result.difference).abs().toString();
    const token = await createDraft({
      userId: ctx.userId,
      sourceId: ctx.sourceId,
      kind: 'adjust',
      payload: {
        account: result.account.attributes.name,
        balance: input.balance,
        date,
        difference: result.difference,
      },
    });
    const what = `${drain ? 'Take' : 'Add'} ${amount} ${result.currency} ${drain ? 'out of' : 'to'} ${result.account.attributes.name}, so it reads ${input.balance}.`;
    return done({
      status: 'needs_review',
      message: `Not booked yet. Studio books ${result.account.attributes.name} as ${result.book} ${result.currency}, you say ${input.balance}. ${what} Call adjust again with the confirm_token to do it.`,
      requires_confirmation: {
        what,
        why: 'Balance corrections are only booked after a second, confirming call.',
        confirm_token: token,
      },
      data: {
        account: result.account.attributes.name,
        studio_balance: result.book,
        stated_balance: input.balance,
        difference: result.difference,
        date,
      },
    });
  });
}

const missingHolding = (account: string, currency: string) =>
  refused(
    'no_reconciliation_account',
    `Firefly has not created its “${reconciliationAccountName(account, currency)}” holding account yet, and its API cannot create one. The owner needs to reconcile this account once in Firefly itself; after that corrections work here.`,
  );
