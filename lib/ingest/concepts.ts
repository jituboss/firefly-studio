/**
 * Concepts: what a transaction is *about*, independent of what anyone calls the category.
 *
 * A pack knows that Foodpanda is food and that a card-bill SMS is a card payment. It does not
 * know whether you file those under "Food & Dining", "Eating out" or nothing at all — that is
 * yours. So packs speak in concepts, and the pipeline translates a concept into a category name
 * in this order:
 *
 *   1. a category rule of yours bound to the concept           ("food" → "Eating out")
 *   2. a category that already exists in your Firefly whose name is one of the concept's synonyms
 *   3. nothing — the transaction is booked uncategorised, and the trace says why
 *
 * The engine never invents a category. Starter categories (`presets.ts`) are an opt-in way to
 * give every concept a name in one click.
 */

export interface Concept {
  key: string;
  /** What the starter preset calls it. */
  label: string;
  /** Other names for it, lower case — used to recognise a category you already have in Firefly. */
  synonyms: readonly string[];
}

export const CONCEPTS: readonly Concept[] = [
  {
    key: 'food',
    label: 'Food & Dining',
    synonyms: ['food', 'dining', 'restaurants', 'eating out', 'food & drink', 'food and drink'],
  },
  { key: 'groceries', label: 'Groceries', synonyms: ['grocery', 'supermarket'] },
  { key: 'household', label: 'Household', synonyms: ['home', 'house', 'home & garden'] },
  {
    key: 'utilities',
    label: 'Utilities',
    synonyms: ['bills', 'bills & utilities', 'utility', 'internet', 'phone'],
  },
  {
    key: 'transport',
    label: 'Transportation',
    synonyms: ['transport', 'fuel', 'commute', 'rides'],
  },
  {
    key: 'vehicle',
    label: 'Vehicle',
    synonyms: ['car', 'auto', 'car maintenance', 'vehicle maintenance'],
  },
  { key: 'shopping', label: 'Shopping', synonyms: ['online shopping', 'retail'] },
  {
    key: 'subscription',
    label: 'Subscriptions',
    synonyms: ['subscription', 'memberships', 'digital services'],
  },
  { key: 'entertainment', label: 'Entertainment', synonyms: ['leisure', 'fun', 'movies'] },
  { key: 'travel', label: 'Travel', synonyms: ['trips', 'holiday', 'vacation', 'lodging'] },
  {
    key: 'health',
    label: 'Healthcare',
    synonyms: ['health', 'medical', 'pharmacy', 'doctor'],
  },
  { key: 'insurance', label: 'Insurance', synonyms: [] },
  { key: 'education', label: 'Education', synonyms: ['school', 'tuition', 'courses'] },
  { key: 'gift', label: 'Gifts', synonyms: ['gift', 'donations', 'charity'] },
  {
    key: 'cash',
    label: 'Cash withdrawal',
    synonyms: ['atm', 'atm withdrawal', 'cash', 'cash withdrawals'],
  },
  { key: 'fees', label: 'Fees', synonyms: ['bank fees', 'charges', 'fees & charges'] },
  { key: 'loan', label: 'Loan', synonyms: ['loans', 'loan payment', 'mortgage'] },
  { key: 'savings', label: 'Savings', synonyms: ['saving', 'deposit scheme'] },
  {
    key: 'transfer',
    label: 'Transfer',
    synonyms: ['transfers', 'funds transfer', 'money transfer'],
  },
  {
    key: 'card_payment',
    label: 'Credit card payment',
    synonyms: ['credit card', 'credit card payments', 'card payment', 'card payments'],
  },
  {
    key: 'card_interest',
    label: 'Credit card interest',
    synonyms: ['card interest', 'interest', 'credit card interests'],
  },
  {
    key: 'wallet',
    label: 'Mobile wallet',
    synonyms: ['mobile payment', 'mobile wallet', 'wallet'],
  },
  { key: 'income', label: 'Income', synonyms: ['salary', 'wages', 'pay', 'paycheck'] },
];

export const CONCEPT_KEYS: readonly string[] = CONCEPTS.map((c) => c.key);

const BY_KEY = new Map(CONCEPTS.map((c) => [c.key, c]));

export const conceptOf = (key: string | null | undefined): Concept | null =>
  BY_KEY.get((key ?? '').trim().toLowerCase()) ?? null;

/** Every name that stands for the concept, lower case: its key, its label and its synonyms. */
export function namesFor(concept: Concept): string[] {
  return [concept.key.replace(/_/g, ' '), concept.label.toLowerCase(), ...concept.synonyms];
}
