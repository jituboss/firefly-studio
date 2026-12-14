/**
 * The display half of `lib/money.ts`, kept free of decimal.js so that the client
 * component behind every `<Amount>` does not ship an arithmetic library.
 */

export interface FormatMoneyOptions {
  /** ISO 4217 code, e.g. 'EUR'. */
  currency?: string;
  locale?: string;
  /** Firefly currencies carry their own decimal_places; honour it. */
  decimalPlaces?: number;
  /** Render 1 234,56 instead of € 1 234,56. */
  hideSymbol?: boolean;
  /** Always render an explicit + for positive values (deltas). */
  signDisplay?: 'auto' | 'always' | 'never' | 'exceptZero';
  /** 1.2k instead of 1 234,56 — for dense chart axes only. */
  compact?: boolean;
}

/** `value` is a finite number, or a plain decimal string that `Intl` reads exactly. */
export function formatNumber(value: number | string, options: FormatMoneyOptions = {}): string {
  const {
    currency,
    locale = 'en-US',
    decimalPlaces = 2,
    hideSymbol = false,
    signDisplay = 'auto',
    compact = false,
  } = options;

  const formatter = new Intl.NumberFormat(locale, {
    style: currency && !hideSymbol ? 'currency' : 'decimal',
    currency: currency && !hideSymbol ? currency : undefined,
    minimumFractionDigits: compact ? 0 : decimalPlaces,
    maximumFractionDigits: compact ? 1 : decimalPlaces,
    signDisplay,
    notation: compact ? 'compact' : 'standard',
  });

  // The type says number; a decimal string is accepted and is not rounded first.
  return formatter.format(value as number);
}

/** Screen-reader text for a plain decimal string — never colour alone (E21-02). */
export function describeAmount(value: string, currency?: string, locale = 'en-US'): string {
  const negative = value.startsWith('-');
  const zero = /^-?0(\.0*)?$/.test(value);
  const direction = zero ? 'no change' : negative ? 'outgoing' : 'incoming';
  return `${direction} ${formatNumber(negative ? value.slice(1) : value, { currency, locale })}`;
}
