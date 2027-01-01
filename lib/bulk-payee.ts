import type { TransactionSplit } from '@/server/firefly/types';

/**
 * The bulk "Payee" edit: what to write on one split, or why not.
 *
 * "Payee" is the other side of the money, and which field holds it depends on the direction. A
 * withdrawal spends on a payee, so the payee is its DESTINATION; a deposit is paid by one, so it
 * is the SOURCE. A transfer (and a reconciliation, or an opening balance) has one of your own
 * accounts on both sides: renaming either side would move money between your accounts, not
 * correct a label, so those are never touched.
 *
 * Pure, so the rule is tested without a server.
 */
export type PayeePatch =
  | { kind: 'set'; patch: { destination_name: string } | { source_name: string } }
  | { kind: 'skip'; reason: string };

export function payeePatchFor(split: Pick<TransactionSplit, 'type'>, payee: string): PayeePatch {
  if (split.type === 'withdrawal') return { kind: 'set', patch: { destination_name: payee } };
  if (split.type === 'deposit') return { kind: 'set', patch: { source_name: payee } };
  return { kind: 'skip', reason: split.type };
}
