/**
 * The Bangladesh bank pack: deterministic readers for the SMS shapes the country's banks and
 * wallets actually send. Every template here was written against real messages (EBL, MTB, City,
 * LankaBangla, Prime, UCB, bKash), and `tests/unit/ingest-pipeline.test.ts` pins each one to a scrubbed
 * example.
 *
 * A template only *reads*. It says what the message states — amount, currency, the account it
 * names, the other party — and leaves every decision (which Firefly account, which category,
 * whether to book at all) to the pipeline and the user's own mappings. That is why a template
 * can be shared by everyone while the account names stay personal.
 *
 * Adding a bank: write a template, add a fixture with a scrubbed message, done. A template that
 * does not match returns null and the message falls through to the next one, then to the model.
 */

import { normaliseAmount } from '../../amount';
import type { Template } from '../types';

const NUM = String.raw`[\d][\d,\s]*(?:\.\d+)?`;
const REF = String.raw`[\dxX*#]+`;

function amount(raw: string | undefined): string | null {
  return normaliseAmount(raw);
}

/** "FOODI EXPRESS LIMITED +8801…" / "CRIMSON CUP - TAJGAON >DH" → the name alone. */
export function cleanMerchant(raw: string): string {
  return raw
    .replace(/\s*\+?\d{7,}.*$/, '')
    .replace(/\s*>\s*[A-Z]{1,4}\s*$/, '')
    .replace(/\s+[A-Z]{2}$/, (m) => (/^\s+(?:BD|US|CA|SG|IN|GB|AE)$/.test(m) ? '' : m))
    .replace(/[\s,.-]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function balance(text: string): string | null {
  const m = new RegExp(
    String.raw`(?:Avail(?:able)?\.?\s*Bal(?:ance)?|Current\s+[Bb]alance|Balance(?:\s+is)?|Bal)[:\s]*(?:Tk\.?|BDT)?\s*(${NUM})(?:\s*BDT)?`,
    'i',
  ).exec(text);
  return amount(m?.[1]);
}

const t = (id: string, label: string, read: Template['read']): Template => ({ id, label, read });

export const BD_TEMPLATES: readonly Template[] = [
  // EBL CARDS: Purchase txn BDT 1660 from CRIMSON CUP - TAJGAON >DH. Card 423800**1167 on 23-Jul-26 …
  t('ebl-card-purchase', 'EBL card purchase', (text) => {
    const m = new RegExp(
      String.raw`EBL\s+CARDS:\s*Purchase\s+txn\s+([A-Z]{3})\s?(${NUM})\s+from\s+(.+?)\.\s*Card\s+(${REF})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'purchase',
      type: 'withdrawal',
      currency: m[1]!.toUpperCase(),
      amount: amount(m[2]),
      counterparty: cleanMerchant(m[3]!),
      accountRef: m[4]!,
      balanceAfter: balance(text),
      description: `Purchase at ${cleanMerchant(m[3]!)}`,
    };
  }),

  // EBL CARDS: Payment of BDT 10631.30 credited to Card 423800**1167 on …
  t('ebl-card-payment', 'EBL card payment', (text) => {
    const m = new RegExp(
      String.raw`EBL\s+CARDS:\s*Payment\s+of\s+([A-Z]{3})\s?(${NUM})\s+credited\s+to\s+Card\s+(${REF})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'card_payment',
      type: 'withdrawal',
      currency: m[1]!.toUpperCase(),
      amount: amount(m[2]),
      accountRef: m[3]!,
      balanceAfter: balance(text),
      description: 'Credit card payment',
    };
  }),

  // EBL CARDS: NPSB Fund Transfer BDT 25000 using Card 452017**7708 on … Your A/C 101**7277 Balance BDT …
  t('ebl-npsb', 'EBL NPSB transfer', (text) => {
    const m = new RegExp(
      String.raw`EBL\s+CARDS:.*?NPSB\s+Fund\s+Transfer\s+BDT\s+(${NUM})\s+using\s+Card\s+(${REF})`,
      'is',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'bank_debit',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      accountRef: m[2]!,
      category: 'transfer',
      description: 'NPSB Fund Transfer',
      balanceAfter: balance(text),
    };
  }),

  // AC 101***277 is debited with BDT 31952.76 as Interest on Retail Loan on 23-JUL-26 11:10:25 PM Balance is BDT 401.54
  t('ebl-account', 'EBL account debit / credit', (text) => {
    const m = new RegExp(
      String.raw`AC\s+\d+\*+(\d+)\s+is\s+(debited|credited)\s+with\s+BDT\s+(${NUM})\s+as\s+(.+?)\s+on\s+\d{1,2}-[A-Za-z]{3}-\d{2,4}`,
      'i',
    ).exec(text);
    if (!m) return null;
    const debit = m[2]!.toLowerCase() === 'debited';
    return {
      kind: debit ? 'bank_debit' : 'bank_credit',
      type: debit ? 'withdrawal' : 'deposit',
      currency: 'BDT',
      amount: amount(m[3]),
      accountRef: m[1]!,
      description: m[4]!.replace(/\s{2,}/g, ' ').trim(),
      balanceAfter: balance(text),
    };
  }),

  // Your A/C (***1447) has been credited BDT 20,000.00 for ATM Bill Payment / FT. Avl Bal: …
  t('ebl-account-ft', 'Bank account credit (FT)', (text) => {
    const m = new RegExp(
      String.raw`Your\s+A\/C\s+\(\*+(\d+)\)\s+has\s+been\s+credited\s+BDT\s+(${NUM})\s+for\s+(.+?)\.\s`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'bank_credit',
      type: 'deposit',
      currency: 'BDT',
      amount: amount(m[2]),
      accountRef: m[1]!,
      description: m[3]!.trim(),
      balanceAfter: balance(text),
    };
  }),

  // Dear Customer, Your A/C XXXXX838650 has been Debited by BDT 8,670.00 on 23/07/26. Available balance …
  t('mtb-account', 'MTB account debit / credit', (text) => {
    const m = new RegExp(
      String.raw`Your\s+A\/C\s+X+(\d+)\s+has\s+been\s+(Debited|Credited)\s+by\s+BDT\s+(${NUM})`,
      'i',
    ).exec(text);
    if (!m) return null;
    const debit = m[2]!.toLowerCase() === 'debited';
    return {
      kind: debit ? 'bank_debit' : 'bank_credit',
      type: debit ? 'withdrawal' : 'deposit',
      currency: 'BDT',
      amount: amount(m[3]),
      accountRef: m[1]!,
      description: debit ? 'Bank debit' : 'Bank credit',
      balanceAfter: balance(text),
    };
  }),

  // Successful MOTO transaction of BDT 543.80 from Foodpanda Bangladesh Limi by card- 4988***5707 on …
  t('mtb-card-purchase', 'MTB card purchase', (text) => {
    const m = new RegExp(
      String.raw`(?:MOTO|purchase)\s+transaction\s+of\s+BDT\s+(${NUM})\s+from\s+(.+?)\s+by\s+(?:MTB\s+)?card-?\s*(${REF})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'purchase',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: cleanMerchant(m[2]!),
      accountRef: m[3]!,
      balanceAfter: balance(text),
      description: `Purchase at ${cleanMerchant(m[2]!)}`,
    };
  }),

  // Reversal transaction of BDT 17,019.52 from  DESCO by MTB card- 4988***5707 on …
  t('mtb-card-reversal', 'MTB card reversal', (text) => {
    const m = new RegExp(
      String.raw`Reversal\s+transaction\s+of\s+BDT\s+(${NUM})\s+from\s+(.+?)\s+by\s+(?:MTB\s+)?card-?\s*(${REF})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'refund',
      type: 'deposit',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: cleanMerchant(m[2]!),
      accountRef: m[3]!,
      balanceAfter: balance(text),
      description: `Refund from ${cleanMerchant(m[2]!)}`,
    };
  }),

  // Payment of BDT 14,792.83 received on MTB Card-4988***5707 … / Payment of BDT 30000.00 credited to Card- 498851***5707
  t('mtb-card-payment', 'MTB card payment', (text) => {
    const m = new RegExp(
      String.raw`Payment\s+of\s+BDT\s+(${NUM})\s+(?:received\s+on\s+MTB\s+Card|credited\s+to\s+Card)-?\s*(${REF})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'card_payment',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      accountRef: m[2]!,
      description: 'Credit card payment',
    };
  }),

  // You have Purchased 1,866.00 BDT from Foodpanda Bangladesh L, 128 Gulshan Avenue using LankaBangla Card 5305xxx203 on …
  t('lankabangla-purchase', 'LankaBangla card purchase', (text) => {
    const m = new RegExp(
      String.raw`You\s+have\s+Purchased\s+(${NUM})\s+BDT\s+from\s+(.+?)\s+using\s+LankaBangla\s+Card\s+(${REF})`,
      'i',
    ).exec(text);
    if (!m) return null;
    const name = cleanMerchant(m[2]!.split(',')[0]!);
    return {
      kind: 'purchase',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: name,
      accountRef: m[3]!,
      balanceAfter: balance(text),
      description: `Purchase at ${name}`,
    };
  }),

  // Dear Cardholder BDT 11000.00 has been credited to your card# 447780*775 on 04-08-2026. Thanks for your payment.
  t('lankabangla-payment', 'LankaBangla card payment', (text) => {
    const m = new RegExp(
      String.raw`Dear\s+Cardholder\s+BDT\s+(${NUM})\s+has\s+been\s+credited\s+to\s+your\s+card#\s*(${REF})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'card_payment',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      accountRef: m[2]!,
      description: 'Credit card payment',
    };
  }),

  // You have transacted BDT 17260.08 at DESCO 8 on 29/07/2026 07:25:52 using Card# *5524. Balance: …
  t('prime-card-purchase', 'Prime card purchase', (text) => {
    const m = new RegExp(
      String.raw`You\s+have\s+transacted\s+BDT\s+(${NUM})\s+at\s+(.+?)\s+on\s+\d{1,2}\/\d{1,2}\/\d{2,4}.*?Card#\s*(${REF})`,
      'is',
    ).exec(text);
    if (!m) return null;
    const name = cleanMerchant(m[2]!.replace(/\s+\d$/, ''));
    return {
      kind: 'purchase',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: name,
      accountRef: m[3]!,
      balanceAfter: balance(text),
      description: `Purchase at ${name}`,
    };
  }),

  // Your CARD NO: 376***125 is debited for BDT 612.00 purchased at FOODPANDA. Bal Tk. 5,772.98.
  t('city-card-purchase', 'City card purchase', (text) => {
    const a = new RegExp(
      String.raw`CARD\s+NO:\s*(${REF})\s+is\s+debited\s+for\s+BDT\s+(${NUM})\s+purchased\s+at\s+(.+?)\.\s`,
      'i',
    ).exec(text);
    if (a) {
      return {
        kind: 'purchase',
        type: 'withdrawal',
        currency: 'BDT',
        amount: amount(a[2]),
        counterparty: cleanMerchant(a[3]!),
        accountRef: a[1]!,
        balanceAfter: balance(text),
        description: `Purchase at ${cleanMerchant(a[3]!)}`,
      };
    }
    // Tk. 500.00 purchased at TESTSHOP CARD NO: 376***125 Bal Tk. 5,000.00 CITY BANK
    const b = new RegExp(
      String.raw`Tk\.?\s*(${NUM})\s+purchased\s+at\s+(.+?)\s+CARD\s+NO:\s*(${REF})`,
      'i',
    ).exec(text);
    if (!b) return null;
    return {
      kind: 'purchase',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(b[1]),
      counterparty: cleanMerchant(b[2]!),
      accountRef: b[3]!,
      balanceAfter: balance(text),
      description: `Purchase at ${cleanMerchant(b[2]!)}`,
    };
  }),

  // Tk. 14,808.45 payment received CARD NO: 376***125 Client ID: 2329300
  t('city-card-payment', 'City card payment', (text) => {
    const m = new RegExp(
      String.raw`Tk\.?\s*(${NUM})\s+payment\s+received\s+CARD\s+NO:\s*(${REF})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'card_payment',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      accountRef: m[2]!,
      description: 'Credit card payment',
    };
  }),

  // Thank you for payment BDT 20,000.00 through UCB One against your UCB Card# 4291 (Client ID # …)
  t('ucb-card-payment', 'UCB card payment', (text) => {
    const m = new RegExp(
      String.raw`Thank\s+you\s+for\s+payment\s+BDT\s+(${NUM})\s+through\s+.+?\s+against\s+your\s+.*?Card#\s*(${REF})`,
      'is',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'card_payment',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      accountRef: m[2]!,
      description: 'Credit card payment',
    };
  }),

  // Your EBL Visa card 423800**1167 spent Tk 1,234.50 at AGORA SUPERMARKET on 22-Jul-26 18:45. Balance: …
  t('card-spent-at', 'Card “spent at”', (text) => {
    const m = new RegExp(
      String.raw`card\s+(${REF})\s+spent\s+(?:Tk\.?|BDT)\s*(${NUM})\s+at\s+(.+?)\s+on\s+\d`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'purchase',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[2]),
      counterparty: cleanMerchant(m[3]!),
      accountRef: m[1]!,
      balanceAfter: balance(text),
      description: `Purchase at ${cleanMerchant(m[3]!)}`,
    };
  }),

  // UCB Card# 4291(ID#1700839) charged at FOODI EXPRESS LIMITED for BDT 8,047.00 on 16:15 28.10.26. Avl limit …
  t('ucb-card-purchase', 'UCB card purchase', (text) => {
    const m = new RegExp(
      String.raw`Card#\s*(${REF})(?:\([^)]*\))?\s+charged\s+at\s+(.+?)\s+for\s+BDT\s+(${NUM})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'purchase',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[3]),
      counterparty: cleanMerchant(m[2]!),
      accountRef: m[1]!,
      description: `Purchase at ${cleanMerchant(m[2]!)}`,
    };
  }),

  // Your A/C (***1447) has been debited BDT 20,000.00. Avl Bal: BDT 507.15 @ 08:40 PM.
  t('ucb-account-debit', 'UCB account debit', (text) => {
    const m = new RegExp(
      String.raw`Your\s+A\/C\s+\(\*+(\d+)\)\s+has\s+been\s+debited\s+BDT\s+(${NUM})`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'bank_debit',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[2]),
      accountRef: m[1]!,
      description: 'Bank debit',
      balanceAfter: balance(text),
    };
  }),

  // BDT 10,000.00 has been added to your UCB A/C ***1447 for ATM Bill Payment / FT. Avl Bal BDT …
  t('ucb-account-credit', 'UCB account credit', (text) => {
    const m = new RegExp(
      String.raw`BDT\s+(${NUM})\s+has\s+been\s+added\s+to\s+your\s+.*?A\/C\s+\*+(\d+)\s+for\s+(.+?)\.\s`,
      'is',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'bank_credit',
      type: 'deposit',
      currency: 'BDT',
      amount: amount(m[1]),
      accountRef: m[2]!,
      description: m[3]!.trim(),
      balanceAfter: balance(text),
    };
  }),

  // MTB has been Credited by BDT 3,06,758.00 on 01/12/26 from Cartup Salary. Available Balance …
  t('mtb-credit-from', 'MTB credit from a sender', (text) => {
    const m = new RegExp(
      String.raw`MTB\s+has\s+been\s+Credited\s+by\s+BDT\s+(${NUM})\s+on\s+\S+\s+from\s+(.+?)\.\s`,
      'i',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'bank_credit',
      type: 'deposit',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: m[2]!.trim(),
      accountHint: 'mtb',
      description: `Credit from ${m[2]!.trim()}`,
      balanceAfter: balance(text),
    };
  }),

  // Tk 15.00 for Payment to Cartup is refunded. TrxID CGWNHE3TYPXIE49 at …
  t('bkash-refund', 'bKash refund', (text) => {
    const m = new RegExp(
      String.raw`Tk\.?\s*(${NUM})\s+for\s+Payment\s+to\s+(.+?)\s+is\s+refunded\.?.*?TrxID\s+(\S+)`,
      'is',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'wallet',
      type: 'deposit',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: m[2]!.trim(),
      accountHint: 'bkash',
      externalRef: m[3]!.replace(/[.,;]+$/, ''),
      balanceAfter: balance(text),
      description: `Refund from ${m[2]!.trim()}`,
      tags: ['bkash'],
    };
  }),

  // bKash — "Payment of Tk 263.00 to Grameenphone Ltd-MYGP-RM44473 is successful. Balance Tk 2,553.54. TrxID DGP7OY6V75 at …"
  t('bkash-payment', 'bKash payment', (text) => {
    const m = new RegExp(
      String.raw`Payment\s+of\s+Tk\.?\s*(${NUM})\s+to\s+(.+?)\s+is\s+successful\.?.*?TrxID\s+(\S+)`,
      'is',
    ).exec(text);
    if (!m) return null;
    const recipient = m[2]!
      .replace(/-?RM\d+$/i, '')
      .replace(/-\d+$/, '')
      .trim();
    const name = recipient.replace(/\s*-\s*[A-Z0-9]+$/i, '').trim() || recipient;
    return {
      kind: 'wallet',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: name,
      accountHint: 'bkash',
      externalRef: m[3]!.replace(/[.,;]+$/, ''),
      balanceAfter: balance(text),
      description: `bKash payment to ${name}`,
      tags: ['bkash'],
    };
  }),

  // bKash — "Tk 500.00 sent to 01712… is successful." / "Cash Out", "Send Money"
  t('bkash-send', 'bKash send money', (text) => {
    const m = new RegExp(
      String.raw`Tk\.?\s*(${NUM})\s+sent\s+to\s+(.+?)\s+is\s+successful\.?.*?TrxID\s+(\S+)`,
      'is',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'wallet',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: m[2]!.trim(),
      accountHint: 'bkash',
      externalRef: m[3]!.replace(/[.,;]+$/, ''),
      balanceAfter: balance(text),
      description: `bKash send money to ${m[2]!.trim()}`,
      tags: ['bkash'],
    };
  }),

  t('bkash-cash-in', 'bKash cash in', (text) => {
    const m = new RegExp(
      String.raw`Cash\s+In\s+of\s+Tk\.?\s*(${NUM})\s+from\s+(.+?)\s+is\s+successful\.?.*?TrxID\s+(\S+)`,
      'is',
    ).exec(text);
    if (!m) return null;
    return {
      kind: 'wallet',
      type: 'deposit',
      currency: 'BDT',
      amount: amount(m[1]),
      counterparty: m[2]!.trim(),
      accountHint: 'bkash',
      externalRef: m[3]!.replace(/[.,;]+$/, ''),
      balanceAfter: balance(text),
      description: `bKash cash in from ${m[2]!.trim()}`,
      tags: ['bkash'],
    };
  }),

  t('bkash-recharge', 'bKash recharge / loan repayment', (text) => {
    const m = new RegExp(
      String.raw`(Recharge|Digital\s+Loan\s+Repayment)\s+of\s+Tk\.?\s*(${NUM})(?:\s+to\s+(.+?))?\s+is\s+successful\.?.*?TrxID\s+(\S+)`,
      'is',
    ).exec(text);
    if (!m) return null;
    const loan = /loan/i.test(m[1]!);
    return {
      kind: 'wallet',
      type: 'withdrawal',
      currency: 'BDT',
      amount: amount(m[2]),
      counterparty: loan ? 'bKash Digital Loan' : 'Mobile Recharge',
      category: loan ? 'loan' : 'utilities',
      accountHint: 'bkash',
      externalRef: m[4]!.replace(/[.,;]+$/, ''),
      balanceAfter: balance(text),
      description: loan
        ? 'bKash digital loan repayment'
        : `Mobile recharge${m[3] ? ` for ${m[3].trim()}` : ''}`,
      tags: ['bkash'],
    };
  }),
];
