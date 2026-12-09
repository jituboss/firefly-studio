import type { Account } from '@/server/firefly/types';
import type { LiabilityKind, LiabilityProfile } from './scopes';

/**
 * What a liability is. Firefly only knows `loan`, `debt`, `mortgage` (and `creditcard` in some
 * versions); an owner's cards are usually "debt" or "loan". So the owner can say what each one is
 * (kind, credit limit, payment due day); where they have not, this falls back to Firefly's own
 * type, then to the word "card" in the name. Pure.
 */

export interface Classified {
  kind: LiabilityKind;
  limit: string | null;
  dueDay: number | null;
  /** Where the kind came from. */
  from: 'owner' | 'firefly' | 'name';
}

const CARD_WORD = /\bcard\b|\bvisa\b|\bmastercard\b|\bamex\b/i;

export function classifyLiability(
  account: Pick<Account, 'attributes'>,
  profiles: Readonly<Record<string, LiabilityProfile>>,
): Classified {
  const a = account.attributes;
  const wanted = a.name.trim().toLowerCase();
  const profile = Object.entries(profiles).find(
    ([name]) => name.trim().toLowerCase() === wanted,
  )?.[1];
  const limit = profile?.limit ?? null;
  const dueDay = profile?.dueDay ?? null;
  if (profile?.kind) return { kind: profile.kind, limit, dueDay, from: 'owner' };
  if (a.account_role === 'ccAsset' || a.liability_type === 'creditcard') {
    return { kind: 'card', limit, dueDay, from: 'firefly' };
  }
  if (a.liability_type === 'mortgage') return { kind: 'mortgage', limit, dueDay, from: 'firefly' };
  if (CARD_WORD.test(a.name)) return { kind: 'card', limit, dueDay, from: 'name' };
  if (a.liability_type === 'loan') return { kind: 'loan', limit, dueDay, from: 'firefly' };
  return { kind: 'other', limit, dueDay, from: 'firefly' };
}

/** Lower-cased names of the liabilities that are cards: a payment to one is not spending. */
export function cardNames(
  accounts: readonly Pick<Account, 'attributes'>[],
  profiles: Readonly<Record<string, LiabilityProfile>>,
): Set<string> {
  return new Set(
    accounts
      .filter(
        (a) =>
          (a.attributes.type === 'liabilities' || a.attributes.account_role === 'ccAsset') &&
          classifyLiability(a, profiles).kind === 'card',
      )
      .map((a) => a.attributes.name.trim().toLowerCase()),
  );
}
