import 'server-only';
import { ok, refused, type EnvelopeBody } from '@/lib/agent/envelope';
import { planRevision, type GroupLike } from '@/lib/agent/patch-plan';
import { withinWindow } from '@/lib/agent/scopes';
import { describe } from '@/lib/agent/summary';
import type { ToolInput } from '@/lib/agent/tools';
import { daysBetween, fromIso } from '@/lib/ingest/dates';
import { resolveAccount } from '@/lib/ingest/pipeline';
import { Decimal } from '@/lib/money';
import { loadCompiledMappings } from '@/server/ingest/mappings';
import { tracked } from '@/server/transaction-history';
import type { AgentContext } from '../context';
import { accountAfter, ownAccountOf } from '../account-after';
import { findEntry, updateEntry, type AgentEntryRow } from '../entries';
import { canonical, done, entryRef, summaryFromSplit } from './shared';

/**
 * `revise` and `undo`: only entries this agent created, only inside the owner's window.
 * The lookup is by source in Studio's own table, so a Firefly id for anything else simply does
 * not resolve — there is no path from here to an entry the agent did not make.
 */

async function ownedEntry(
  ctx: AgentContext,
  id: string,
  verb: string,
): Promise<{ entry: AgentEntryRow } | { refusal: EnvelopeBody }> {
  const entry = await findEntry(ctx.sourceId, id);
  if (!entry) {
    return {
      refusal: refused(
        'not_found',
        'No entry with that id was recorded by this agent. Only entries it recorded can be changed.',
      ),
    };
  }
  if (entry.state === 'undone') {
    return { refusal: refused('already_undone', 'That entry was already undone.') };
  }
  if (entry.state === 'gone') {
    return { refusal: refused('not_found', 'That entry no longer exists in Firefly.') };
  }
  if (!withinWindow(entry.createdAt, ctx.settings.windowDays)) {
    return {
      refusal: refused(
        'window_expired',
        `It is more than ${ctx.settings.windowDays} days since this agent recorded that entry, so it can no longer ${verb} it. The owner can change it in Firefly Studio.`,
      ),
    };
  }
  return { entry };
}

export async function revise(ctx: AgentContext, input: ToolInput<'revise'>) {
  const owned = await ownedEntry(ctx, input.id, 'change');
  if ('refusal' in owned) return done(owned.refusal);
  const { entry } = owned;

  const ledger = await ctx.ledger();
  const found = await ledger.getGroup(entry.groupId);
  if (!found) {
    await updateEntry(entry.id, { state: 'gone' });
    return done(
      refused('not_found', 'That entry was deleted in Firefly, so there is nothing to change.'),
    );
  }
  const group: GroupLike = found;
  const split = group.splits[0];

  const directory = await ledger.directory();
  const fix = (kind: 'category' | 'budget', value: string | null | undefined) => {
    if (value === undefined || value === null || value === '') return { value: value ?? undefined };
    const name = canonical(directory?.[kind], value);
    return name ? { value: name } : { error: kind };
  };
  const category = fix('category', input.category);
  const budget = fix('budget', input.budget);
  if ('error' in category) {
    return done(
      refused(
        'unknown_category',
        `“${input.category}” is not an existing category. See \`vocabulary\`.`,
      ),
    );
  }
  if ('error' in budget) {
    return done(
      refused('unknown_budget', `“${input.budget}” is not an existing budget. See \`vocabulary\`.`),
    );
  }

  // Own accounts go through the owner's nicknames (and the longest one wins) before the plain name.
  const mappings =
    directory && (input.account || (input.payee && split?.type === 'transfer'))
      ? await loadCompiledMappings(ctx.userId)
      : null;
  const ownAccount = (name: string): string | null => {
    if (!directory) return name;
    const hit = mappings
      ? resolveAccount(null, name, split?.currency_code ?? '', mappings, directory)
      : null;
    return canonical(new Set([...directory.asset, ...directory.liability]), hit?.name ?? name);
  };
  let account = input.account;
  if (account && directory) {
    const own = ownAccount(account);
    if (!own) {
      return done(
        refused(
          'unknown_account',
          `“${account}” is not one of the owner’s accounts. See \`vocabulary\`.`,
        ),
      );
    }
    account = own;
  }
  let payee = input.payee;
  if (payee && directory && split) {
    const pool =
      split.type === 'deposit'
        ? new Set([...directory.revenue, ...directory.liability])
        : split.type === 'transfer'
          ? new Set([...directory.asset, ...directory.liability])
          : new Set([...directory.expense, ...directory.liability]);
    // The receiving end of a transfer is one of the owner's accounts: nicknames count.
    const known = split.type === 'transfer' ? ownAccount(payee) : canonical(pool, payee);
    if (!known) {
      return done(
        refused(
          split.type === 'transfer' ? 'unknown_account' : 'unknown_payee',
          `“${payee}” is not an existing payee. Use one from \`vocabulary\`, or leave it as it is.`,
        ),
      );
    }
    payee = known;
  }

  const ceiling = ctx.settings.amountCeiling;
  if (input.amount && ceiling && new Decimal(input.amount).gt(new Decimal(ceiling))) {
    return done(
      refused(
        'not_allowed',
        `${input.amount} is above this agent’s limit of ${ceiling}. Undo the entry and record it again to get a confirmation step.`,
      ),
    );
  }
  if (input.date) {
    const stated = fromIso(input.date);
    const age = stated ? daysBetween(ctx.today(), stated) : null;
    if (!stated || age === null || age < -1 || age > 366 * 5) {
      return done(refused('invalid_input', `The date ${input.date} is not usable.`));
    }
  }

  const liabilityIds: Record<string, string> = {};
  if (directory) {
    for (const name of [payee, account]) {
      if (name && [...directory.liability].some((n) => n.toLowerCase() === name.toLowerCase())) {
        const id = await ledger.liabilityIdByName(name);
        if (id) liabilityIds[name.toLowerCase()] = id;
      }
    }
  }

  const plan = planRevision(
    group,
    {
      amount: input.amount,
      date: input.date,
      description: input.description,
      payee,
      account,
      category: input.category === null ? null : category.value,
      budget: input.budget === null ? null : budget.value,
      tags: input.tags,
      note: input.note,
    },
    { liabilityIds },
  );
  if (!plan.ok) return done(refused(plan.code, plan.message));
  if (plan.changed.length === 0) {
    return done(
      ok('Nothing to change: the entry already looks like that.', undefined, {
        entry: entryRef(entry),
      }),
    );
  }
  if (input.dry_run) {
    return done(
      ok(`Dry run: would change ${plan.changed.join(', ')}. Nothing was changed.`, {
        would_change: plan.changed,
      }),
    );
  }

  await ctx.run(() =>
    tracked(
      {
        userId: ctx.userId,
        groupId: entry.groupId,
        action: 'edited',
        actor: `agent:${ctx.label}`,
      },
      () => ledger.writeSteps(entry.groupId, plan.steps),
    ),
  );
  const after = await ledger.getGroup(entry.groupId);
  const summary = after?.splits[0] ? summaryFromSplit(after.splits[0]) : undefined;
  // The name heard at booking outlives a revision; the owner's review may still learn from it.
  const heard = (entry.summary as { heard?: string }).heard;
  await updateEntry(entry.id, {
    summary: summary && heard ? { ...summary, heard } : summary,
    revised: true,
  });
  const balance = summary ? await accountAfter(ctx, ownAccountOf(summary)) : null;
  return done({
    status: 'booked',
    message: `Updated ${plan.changed.join(', ')}.`,
    entry: entryRef(entry, summary),
    ...(balance ? { data: { account_after: balance } } : {}),
  });
}

export async function undo(ctx: AgentContext, input: ToolInput<'undo'>) {
  const owned = await ownedEntry(ctx, input.id, 'undo');
  if ('refusal' in owned) return done(owned.refusal);
  const { entry } = owned;

  const ledger = await ctx.ledger();
  const group = await ledger.getGroup(entry.groupId);
  if (!group) {
    await updateEntry(entry.id, { state: 'gone' });
    return done(ok('That entry is already gone from Firefly. Nothing to undo.'));
  }
  if (group.splits.some((s) => s.reconciled)) {
    return done(
      refused(
        'reconciled',
        'That entry has been reconciled against a statement, so removing it would break the reconciliation. The owner can change it in Firefly Studio.',
      ),
    );
  }
  const summary = entryRef(entry).summary;
  const line = describe({
    type: summary.type as 'withdrawal',
    amount: summary.amount,
    currency: summary.currency,
    date: summary.date,
    source: summary.source,
    destination: summary.destination,
  });
  if (input.dry_run) return done(ok(`Dry run: would remove ${line}. Nothing was changed.`));

  await ledger.deleteGroup(entry.groupId);
  await updateEntry(entry.id, { state: 'undone' });
  const balance = await accountAfter(ctx, ownAccountOf(summary));
  return done(
    ok(`Undone: removed ${line}.`, balance ? { account_after: balance } : undefined, {
      entry: entryRef({ ...entry, state: 'undone' }),
    }),
  );
}
