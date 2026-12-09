import { moneyKind, type MoneyKind } from '@/lib/account-summary';
import { classifyLiability } from './liabilities';
import type { LiabilityKind, LiabilityProfile } from './scopes';
import { convert, type RateTable } from '@/lib/fx';
import { Decimal, toDecimal } from '@/lib/money';
import { toIso, type Ymd } from '@/lib/ingest/dates';
import type { Account } from '@/server/firefly/types';
import { nextDueDate } from './alerts';
import { money2 } from './ledger-math';

/**
 * Net worth and what is owed, from the accounts as Firefly lists them. Pure.
 *
 * Firefly signs balances: a card or loan you owe on is negative. "Owed" is that, made positive;
 * net worth is assets less what is owed, which is the same as summing the signed balances.
 */

export interface AccountLine {
  name: string;
  kind: MoneyKind;
  /** What a liability is: a card, loan, mortgage or other. Null for an asset. */
  type: LiabilityKind | null;
  side: 'asset' | 'liability';
  currency: string;
  /** Firefly's signed balance, in the account's own currency. */
  balance: string;
  /** What is owed, positive (zero for a card in credit). Only for liabilities. */
  owed: string | null;
  /** Cards: the credit limit the owner set, and what is left of it. */
  limit: string | null;
  available: string | null;
  due_day: number | null;
  next_due: string | null;
}

export interface AccountsSummary {
  currency: string;
  lines: AccountLine[];
  /** Same order as `lines`: the signed balance in the report currency, or null without a rate. */
  converted: (Decimal | null)[];
  assets: Decimal;
  owed: Decimal;
  cardsOwed: Decimal;
  loansOwed: Decimal;
  net: Decimal;
  excluded: string[];
  convertedFrom: string[];
  notConverted: { name: string; currency: string; balance: string }[];
}

export function summariseAccounts(
  accounts: readonly Account[],
  currency: string,
  rates: RateTable,
  profiles: Readonly<Record<string, LiabilityProfile>>,
  today: Ymd,
  /** Count every active account, whether or not Firefly includes it in net worth. */
  options: { allActive?: boolean } = {},
): AccountsSummary {
  const target = currency.toUpperCase();
  const money = accounts.filter(
    (a) => a.attributes.type === 'asset' || a.attributes.type === 'liabilities',
  );
  const counted = money.filter(
    (a) =>
      a.attributes.active !== false &&
      (options.allActive || a.attributes.include_net_worth !== false),
  );
  const lines: AccountLine[] = [];
  const converted: (Decimal | null)[] = [];
  const from = new Set<string>();
  const notConverted: AccountsSummary['notConverted'] = [];
  let assets = toDecimal(0);
  let cardsOwed = toDecimal(0);
  let loansOwed = toDecimal(0);

  for (const a of counted) {
    const own = (a.attributes.currency_code ?? target).toUpperCase();
    const balance = a.attributes.current_balance ?? '0';
    const kind = moneyKind(a);
    const owing = a.attributes.type === 'liabilities' || a.attributes.account_role === 'ccAsset';
    const klass = owing ? classifyLiability(a, profiles) : null;
    let inTarget: Decimal | null = toDecimal(balance);
    if (own !== target) {
      const value = convert(balance, own, target, rates);
      inTarget = value === null ? null : toDecimal(value);
      if (inTarget) from.add(own);
      else notConverted.push({ name: a.attributes.name, currency: own, balance: money2(balance) });
    }
    const day = klass?.dueDay ?? null;
    const owedHere = owing ? Decimal.max(0, toDecimal(balance).negated()) : null;
    lines.push({
      name: a.attributes.name,
      kind,
      type: klass?.kind ?? null,
      side: owing ? 'liability' : 'asset',
      currency: own,
      balance: money2(balance),
      owed: owedHere ? money2(owedHere) : null,
      limit: klass?.kind === 'card' && klass.limit ? money2(klass.limit) : null,
      available:
        klass?.kind === 'card' && klass.limit && owedHere
          ? money2(Decimal.max(0, toDecimal(klass.limit).minus(owedHere)))
          : null,
      due_day: day,
      next_due: day ? toIso(nextDueDate(today, day)) : null,
    });
    converted.push(inTarget);
    if (!inTarget) continue;
    if (owing) {
      const owed = inTarget.negated();
      if (klass?.kind === 'card') cardsOwed = cardsOwed.plus(Decimal.max(0, owed));
      else loansOwed = loansOwed.plus(Decimal.max(0, owed));
    } else {
      assets = assets.plus(inTarget);
    }
  }

  // What is owed is the signed liability balances, negated (an overpaid card reduces it).
  const owedSigned = lines.reduce(
    (t, line, i) =>
      line.side === 'liability' && converted[i] ? t.plus(converted[i]!.negated()) : t,
    toDecimal(0),
  );
  return {
    currency: target,
    lines,
    converted,
    assets,
    owed: owedSigned,
    cardsOwed,
    loansOwed,
    net: assets.minus(owedSigned),
    excluded: money.filter((a) => !counted.includes(a)).map((a) => a.attributes.name),
    convertedFrom: [...from].sort(),
    notConverted,
  };
}
