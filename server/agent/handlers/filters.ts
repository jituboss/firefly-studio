import 'server-only';
import { refused, type EnvelopeBody } from '@/lib/agent/envelope';
import type { SplitFilter } from '@/lib/agent/ledger-math';
import { activePacks } from '@/lib/ingest/packs';
import { payeeNames, resolveAccount } from '@/lib/ingest/pipeline';
import { loadCompiledMappings } from '@/server/ingest/mappings';
import type { AgentContext } from '../context';
import { canonical } from './shared';

export interface NameFilters {
  account?: string | undefined;
  payee?: string | undefined;
  category?: string | undefined;
  budget?: string | undefined;
}

/**
 * The names an agent filters by, turned into the ledger's own spellings the way `record` does it:
 * accounts through the owner's nicknames, payees through their aliases, categories and budgets by
 * name. An unknown account, category or budget is refused (a typo must not read as "no spending");
 * an unknown payee simply matches nothing.
 */
export async function resolveNameFilters(
  ctx: AgentContext,
  names: NameFilters,
  currency: string,
): Promise<{ filter: SplitFilter; applied: Record<string, string> } | { refusal: EnvelopeBody }> {
  const filter: SplitFilter = {};
  const applied: Record<string, string> = {};
  if (!names.account && !names.payee && !names.category && !names.budget)
    return { filter, applied };

  const ledger = await ctx.ledger();
  const directory = await ledger.directory();
  const mappings = await loadCompiledMappings(ctx.userId);

  if (names.account) {
    const hit = resolveAccount(null, names.account, currency, mappings, directory);
    const own =
      hit &&
      canonical(new Set([...(directory?.asset ?? []), ...(directory?.liability ?? [])]), hit.name);
    if (!own) {
      return {
        refusal: refused(
          'unknown_account',
          `“${names.account}” is not one of the owner’s accounts or nicknames. See \`vocabulary\`.`,
        ),
      };
    }
    filter.accounts = [own];
    applied.account = own;
  }
  if (names.category) {
    // By name, or by a name the owner's category rules know it by; never a guess.
    const asked = names.category.trim().toLowerCase();
    const declared = mappings.categories.find((c) => c.names.has(asked))?.name;
    const own =
      canonical(directory?.category, names.category) ??
      (declared ? canonical(directory?.category, declared) : null);
    if (!own) {
      return {
        refusal: refused('unknown_category', `“${names.category}” is not an existing category.`),
      };
    }
    filter.category = own;
    applied.category = own;
  }
  if (names.budget) {
    const own = canonical(directory?.budget, names.budget);
    if (!own) {
      return { refusal: refused('unknown_budget', `“${names.budget}” is not an existing budget.`) };
    }
    filter.budget = own;
    applied.budget = own;
  }
  if (names.payee) {
    filter.payees = payeeNames(names.payee, mappings, activePacks(undefined));
    applied.payee = filter.payees[filter.payees.length - 1]!;
  }
  return { filter, applied };
}
