/**
 * A pack is knowledge about a corner of the world, shipped with the app and updated with it.
 *
 * What belongs in a pack is a *fact*: how a bank words its SMS, which brand is which, what a
 * telco's name looks like. What does not is anything a person decides — their account names,
 * their category names, which shop is a trip. Those are rules (`ingest_mappings`), and a pack
 * never reads or writes them. A pack speaks in concepts (`lib/ingest/concepts.ts`); the user's
 * rules translate those into their own words.
 *
 * Packs are chosen per source. Adding one is a new folder and one line in `index.ts`.
 */

import type { SkipCode } from '../filters';
import type { Extracted, PairTag } from '../types';

export interface Template {
  id: string;
  label: string;
  read(text: string): Extracted | null;
}

export interface PackKeyword {
  /** A concept key. */
  concept: string;
  /** Lower-case substrings of the description. */
  words?: readonly string[];
  pattern?: RegExp;
}

export interface PackPayees {
  /** Spelling (any case) → the one name Firefly should have. */
  exact: Readonly<Record<string, string>>;
  /** [regex source, flags, name], matched against the payee, then the description. */
  patterns: ReadonlyArray<readonly [string, string, string]>;
  /** Lower-case canonical name → concept key. */
  concept: Readonly<Record<string, string>>;
}

/** "Add money" from a card into a wallet is a deposit into the wallet, not a purchase. */
export interface WalletTopup {
  /** Matches the message / description / merchant of the card charge. */
  pattern: RegExp;
  /** The `account_ref` hint that names the wallet ("bkash"). */
  walletHint: string;
  description: string;
  concept: string;
  tag: string;
}

/** A message this region sends that is not a transaction. */
export interface PackSkip {
  code: SkipCode;
  /** Defaults to the code's standard label. */
  reason?: string;
  test(text: string): boolean;
}

/**
 * Some events reach the phone as two messages that only make sense together: a loan installment
 * announced as its interest and then its principal, a card bill paid in another currency announced
 * once by the bank (home currency) and once by the card (foreign currency). A pack names the two
 * halves; the engine holds the first until the second arrives, then books them as one thing.
 *
 * - `split`: both halves are withdrawals from one account; they become one transaction with two
 *   splits, in the order of `roles`.
 * - `bridge`: `roles` is [home-currency debit, foreign-currency credit]. They become the payment
 *   itself — a transfer with a foreign amount, or two transfers through the user's exchange account.
 *
 * Whatever happens, a half that never meets its partner is booked on its own when `windowSeconds`
 * runs out, so nothing is ever lost to waiting.
 */
export interface PackPair {
  id: string;
  label: string;
  mode: 'split' | 'bridge';
  roles: readonly [string, string];
  windowSeconds: number;
  /** Title of the combined transaction (`split` only); `{date}` is replaced. */
  title?: string;
  /** Which half this message is, or null when it is neither. `key` ties the halves together. */
  classify(text: string, read: Extracted): Omit<PairTag, 'id'> | null;
}

export interface Pack {
  id: string;
  label: string;
  /** Short line for the picker: who it is for. */
  region: string;
  description: string;
  /** Bumped when a template or table changes behaviour; shown in the UI. */
  version: string;
  templates: readonly Template[];
  payees?: PackPayees;
  keywords?: readonly PackKeyword[];
  walletTopup?: WalletTopup;
  /** Events that arrive as two messages (see `PackPair`). */
  pairs?: readonly PackPair[];
  /** Words in an account name that mean "this is a credit card" (beyond the global networks). */
  cardWords?: readonly string[];
  /** Region-specific noise: promos, wallet receipts, account notices. */
  skips?: readonly PackSkip[];
  /** Extra lines for the language model's instructions (currency words, date order, id names). */
  promptHints?: readonly string[];
  /** Real-format samples for the playground (scrubbed). */
  examples?: readonly { label: string; text: string }[];
}
