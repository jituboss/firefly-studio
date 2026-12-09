import type { Pack } from '../types';

/**
 * Language-level hints that hold anywhere English is spoken: a description that says "pharmacy" is
 * health, "netflix" is a subscription. No banks, no countries — those belong in a regional pack.
 */
export const GLOBAL_PACK: Pack = {
  id: 'global',
  label: 'Everyday words',
  region: 'Anywhere',
  description:
    'Recognises common words in a description — restaurant, pharmacy, salary, subscription — when nothing about the payee settles the category.',
  version: '1',
  templates: [],
  keywords: [
    { concept: 'food', words: ['lunch', 'dine in', 'dining', 'restaurant', 'coffee'] },
    { concept: 'groceries', words: ['grocery'] },
    { concept: 'utilities', words: ['internet', 'electricity'] },
    { concept: 'transport', words: ['uber', 'fuel'] },
    { concept: 'shopping', words: ['shopping', 'online shopping', 'purchase from'] },
    {
      concept: 'subscription',
      words: [
        'youtube premium',
        'netflix',
        'xbox',
        'spotify',
        'subscription',
        'godaddy',
        'domain renewal',
      ],
    },
    { concept: 'card_payment', words: ['credit card payment', 'card payment'] },
    { concept: 'card_interest', words: ['card interest', 'interest on card'] },
    { concept: 'transfer', words: ['fund transfer'] },
    { concept: 'fees', words: ['fees', 'charges', 'banking'] },
    { concept: 'loan', words: ['home loan', 'loan payment'] },
    { concept: 'health', words: ['healthcare', 'pharmacy', 'doctor', 'medical'] },
    { concept: 'insurance', words: ['insurance'] },
    { concept: 'gift', words: ['gift'] },
    { concept: 'cash', words: ['cash wd', 'atm', 'cash withdrawal'] },
    { concept: 'income', words: ['salary', 'bonus', 'reimbursement'] },
    { concept: 'wallet', words: ['cashback'] },
  ],
};
