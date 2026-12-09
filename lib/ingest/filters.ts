/**
 * Messages that are not transactions, recognised without a model.
 *
 * The patterns here hold anywhere (one-time passwords, declined and reserved notices, statement
 * reminders); a region's own noise — a wallet's "add money" receipt, a bank's promo wording — is a
 * pack's `skips`. Each filter has a code, so the Capture inbox can say *why* something was skipped instead of just dropping it.
 *
 * Order matters only for the reason shown: an OTP that also mentions an amount is still an OTP.
 */

import type { Pack } from './packs/types';

export interface Skip {
  code: SkipCode;
  reason: string;
}

export type SkipCode =
  | 'otp'
  | 'no_amount'
  | 'merchant_receipt'
  | 'topup_credit'
  | 'bill_notice'
  | 'non_transaction'
  | 'reserved'
  | 'declined'
  | 'ignore_rule'
  | 'test';

export const SKIP_LABELS: Record<SkipCode, string> = {
  otp: 'One-time password',
  no_amount: 'No amount in the message',
  merchant_receipt: "Merchant's own receipt",
  topup_credit: 'Wallet add-money credit',
  bill_notice: 'Bill / statement notice',
  non_transaction: 'Not a transaction',
  reserved: 'Reservation, not a charge',
  declined: 'Declined',
  ignore_rule: 'Matched an ignore rule',
  test: 'Test message — nothing to book',
};

/*
 * Why: "Do NOT share your OTP or PIN with anyone. Your wallet OTP for PAYMENT of 327.00 to a
 * merchant is 527975" once slipped past the filter ("your" wasn't allowed), was booked with an
 * invented date, and made the real payment SMS look like its duplicate.
 */
const OTP_PATTERNS: RegExp[] = [
  /\bOTP\b.*(?:validity|valid\s+for|minutes)/i,
  /\b\d{4,8}\b.*is\s+(?:your|the)\s+(?:OTP|one\s*time|verification)\s*(?:code|password)?/i,
  /Do\s+NOT\s+share\s+(?:your\s+|this\s+|the\s+)?(?:OTP|PIN|code|password)/i,
  /is\s+the\s+OTP\s+for/i,
  /\d{4,8}\s+is\s+the\s+(?:OTP|verification\s+code|one\s*time\s+password)/i,
  /OTP:\s*\d{4,8}/i,
  /verification\s+code\s+is\s+\d{4,8}/i,
  /\b(?:OTP|one[\s-]*time\s+(?:password|pin|code)|verification\s+code)\b[^\n]{0,120}?\bis\s*:?\s*\d{4,8}\b/i,
  /\b(?:OTP|code)\b[^\n]{0,120}\bexpires?\s+in\b/i,
];

export const isOtp = (text: string): boolean => OTP_PATTERNS.some((rx) => rx.test(text));

const AMOUNT =
  /(?:\b(?:Tk|BDT|USD|INR|EUR|GBP|Taka)\.?\s*[:-]?\s*\d|৳\s*\d|\d[\d,]*(?:\.\d+)?\s*(?:Tk|BDT|USD|Taka)\b|\$\s?\d)/i;

/** Mentions a money amount at all (Tk 350.00, BDT 5750, USD9.99, 327.00 BDT, ৳500). */
export const hasAmount = (text: string): boolean => AMOUNT.test(text);

const RECEIPT =
  /\b(?:post-?paid\s+bill\s+payment|bill\s+payment|recharge(?:\s+request)?|payment)\b[^\n]{0,60}\bsuccessful(?:ly)?\b/i;
const LEDGER_WORDS =
  /\b(?:TrxID|TxnID|Trx\s*ID|Balance|Bal|A\/C|Acct|Account|Card|debited|credited|withdrawn)\b/i;

/** A biller's own confirmation — no wallet/bank ledger words. The bank/wallet SMS is the record. */
export const isMerchantReceipt = (text: string): boolean =>
  RECEIPT.test(text) && !LEDGER_WORDS.test(text);

/*
 * Credit-card bill and statement notices announce an amount, a minimum due and a deadline. They are
 * not transactions, whichever bank sends them.
 */
const BILL_NOTICE: RegExp[] = [
  /Total\s+Due.*Min(?:imum)?\.?\s*Due.*(?:Pay\s+by|Pay\s+Due\s+Date|Due\s+[Dd]ate|Last\s+date\s+of\s+payment|Last\s+Pmt)/is,
  /(?:Bill|Card#).*Total\s+[Dd]ue.*Min(?:imum)?\.?\s*[Dd]ue/is,
  /(?:bill|statement).*Min(?:imum)?\.?\s*[Dd]ue.*(?:Payment\s+Due\s+Date|Due\s+[Dd]ate|Pay\s+by)/is,
];

export const isBillNotice = (text: string): boolean => BILL_NOTICE.some((rx) => rx.test(text));

const NON_TRANSACTION: RegExp[] = [
  /card\s+(?:has\s+been\s+)?(?:successfully\s+)?activat(?:ed|ion)/i,
  /Welcome\s+to.*(?:Club|Program|Rewards|Portal)/is,
  /\bis\s+now\s+active\b/i,
  /\b(?:is|are)\s+currently\s+blocked\b/i,
  /\bplease\s+make\s+(?:a\s+)?payment\b/i,
];
const RESERVED = /\bis\s+being\s+reserved\b/i;
const DECLINED = /\btransaction\s+has\s+been\s+declined\b|\bhas\s+been\s+declined\b/i;

/**
 * A quantified group that itself contains an unbounded quantifier — `(a+)+`, `(\d*)*`, `(x|y+)*` —
 * can take exponential time on a near-miss. User patterns run against every incoming message, so
 * such a pattern is refused rather than trusted not to be hit. (`(?:\.\d+)?` is fine: a group
 * made optional once cannot repeat.)
 */
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d*,\d*\})/;

export function isCatastrophic(pattern: string): boolean {
  return NESTED_QUANTIFIER.test(pattern);
}

/** Compile a user's pattern; an invalid or dangerous one matches nothing rather than breaking capture. */
export function safeRegex(pattern: string, flags = 'i'): RegExp | null {
  if (pattern.length > 400 || isCatastrophic(pattern)) return null;
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

/** The first filter that claims this message, or null when it should go on to parsing. */
export function classify(
  text: string,
  userIgnore: readonly string[] = [],
  packs: readonly Pack[] = [],
): Skip | null {
  // The line the setup guide's "send a test" button sends. It proves delivery; it is not a transaction.
  if (/-\s*TEST MESSAGE\s*$/.test(text)) return { code: 'test', reason: SKIP_LABELS.test };
  for (const pattern of userIgnore) {
    const rx = safeRegex(pattern);
    if (rx?.test(text))
      return { code: 'ignore_rule', reason: `Matched your ignore rule “${pattern}”` };
  }
  if (isOtp(text)) return { code: 'otp', reason: SKIP_LABELS.otp };
  if (NON_TRANSACTION.some((rx) => rx.test(text)))
    return { code: 'non_transaction', reason: SKIP_LABELS.non_transaction };
  for (const pack of packs) {
    for (const rule of pack.skips ?? []) {
      if (rule.test(text))
        return { code: rule.code, reason: rule.reason ?? SKIP_LABELS[rule.code] };
    }
  }
  if (RESERVED.test(text)) return { code: 'reserved', reason: SKIP_LABELS.reserved };
  if (DECLINED.test(text)) return { code: 'declined', reason: SKIP_LABELS.declined };
  if (!hasAmount(text)) return { code: 'no_amount', reason: SKIP_LABELS.no_amount };
  if (isMerchantReceipt(text))
    return { code: 'merchant_receipt', reason: SKIP_LABELS.merchant_receipt };
  if (isBillNotice(text)) return { code: 'bill_notice', reason: SKIP_LABELS.bill_notice };
  return null;
}
