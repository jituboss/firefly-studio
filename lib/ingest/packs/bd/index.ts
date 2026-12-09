import type { Pack, PackSkip } from '../types';
import { BD_TEMPLATES } from './templates';
import { BD_PAIRS } from './pairs';
import { BD_PAYEE_CATEGORY, BD_PAYEE_EXACT, BD_PAYEE_PATTERNS } from './payees';

const WALLET_TOPUP_CREDIT =
  /\badd\s*money\b[^\n]{0,80}\b(?:successful|received|credited)\b|\b(?:received|credited)\b[^\n]{0,80}\badd\s*money\b/i;

const SKIPS: readonly PackSkip[] = [
  {
    // bKash's own side of "card → bKash add money": the card SMS is the one that books it.
    code: 'topup_credit',
    test: (text) =>
      /b\s?kash/i.test(text) &&
      WALLET_TOPUP_CREDIT.test(text) &&
      !/\b(?:payment|purchase|purchased)\b/i.test(text),
  },
  {
    code: 'non_transaction',
    test: (text) =>
      [
        /Account\s+Binding\s+request/i,
        /\bFlexiPay\s+request\b/i,
        /\btravel\s+quota\b/i,
        /\bcredit\s+limit\s+and\s+only\s+has\b/i,
      ].some((rx) => rx.test(text)),
  },
  { code: 'bill_notice', test: (text) => /eStatement.*t\.ly/is.test(text) },
];

/** The Bangladesh pack: EBL, MTB, City, LankaBangla, Prime, UCB and bKash message formats. */
export const BD_PACK: Pack = {
  id: 'bd',
  label: 'Bangladesh banks & bKash',
  region: 'Bangladesh',
  description:
    'Card and account alerts from EBL, MTB, City, LankaBangla, Prime and UCB, bKash payments, and common local brands.',
  version: '1',
  templates: BD_TEMPLATES,
  pairs: BD_PAIRS,
  payees: { exact: BD_PAYEE_EXACT, patterns: BD_PAYEE_PATTERNS, concept: BD_PAYEE_CATEGORY },
  keywords: [
    {
      concept: 'travel',
      pattern:
        /\b(resort|hotel|lodge|retreat|guest\s*house|air\s*ticket|airlines?|biman|us-?bangla|navana|bus\s*ticket)\b/i,
    },
    { concept: 'food', words: ['foodpanda'] },
    { concept: 'groceries', words: ['chaldal'] },
    { concept: 'utilities', words: ['desco', 'grameenphone', 'banglalink', 'mobile recharge'] },
    { concept: 'transport', words: ['pathao'] },
    { concept: 'transfer', words: ['npsb', 'beftn', 'mfs transfer', 'own account transfer'] },
    { concept: 'savings', words: ['dps', 'redemption'] },
    { concept: 'loan', words: ['retail loan', 'retail principal'] },
    { concept: 'gift', words: ['eid salami', 'eid gift'] },
    { concept: 'wallet', words: ['card to wallet'] },
  ],
  walletTopup: {
    pattern: /bkash[\s_-]*(?:add[\s_-]*money|\.com)|add[\s_-]*money[^.]{0,40}bkash/i,
    walletHint: 'bkash',
    description: 'Card to wallet transfer (bKash add money)',
    concept: 'wallet',
    tag: 'wallet-topup',
  },
  skips: SKIPS,
  promptHints: [
    'Taka / Tk / ৳ means BDT. Amounts may use lakh grouping: 1,23,456.00 is valid.',
    'Dates are day-first: 03-08-2026 is 3 August 2026.',
    'A bKash message carries a TrxID; put it in "reference".',
  ],
  cardWords: ['lankabangla'],
  examples: [
    {
      label: 'Card purchase',
      text: 'EBL CARDS: Purchase txn BDT 1660 from CAFE NORTH - GULSHAN >DH. Card 423800**1167 on 23-Jul-26 06:48:50 PM BST.',
    },
    {
      label: 'bKash payment',
      text: 'Payment of Tk 1,083.00 to FOODPANDA BANGLADESH LIMITED is successful. Balance Tk 4,172.12. TrxID DGU7W1012L at 30/07/2026 22:38',
    },
  ],
};
