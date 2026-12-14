'use client';

import * as React from 'react';
import { describeAmount, formatNumber } from '@/lib/money-format';

/**
 * E21-08 — the person's regional format, for every `<Amount>` below. Amounts
 * are rendered from Server Components, which cannot read a context, so the
 * formatting itself happens here, on a string that crosses the boundary.
 */
const NumberLocale = React.createContext('en-US');

export function NumberLocaleProvider({
  locale,
  children,
}: {
  locale: string;
  children: React.ReactNode;
}) {
  return <NumberLocale.Provider value={locale}>{children}</NumberLocale.Provider>;
}

export function MoneyText({
  value,
  currency,
  locale,
  decimalPlaces,
  signed,
  compact,
  describe,
}: {
  value: string;
  currency?: string;
  /** Overrides the person's own, where a caller has a reason to. */
  locale?: string;
  decimalPlaces: number;
  signed: boolean;
  compact: boolean;
  describe?: string;
}) {
  const preferred = React.useContext(NumberLocale);
  const chosen = locale ?? preferred;
  const formatted = formatNumber(value, {
    currency,
    locale: chosen,
    decimalPlaces,
    compact,
    // `exceptZero` keeps a bare 0 from rendering as "+0".
    signDisplay: signed ? 'exceptZero' : 'auto',
  });
  return (
    <>
      {/* The visible glyph is inside the formatted string via signDisplay; this
          label is what a screen reader announces instead of a bare minus sign. */}
      <span aria-hidden="true">{formatted}</span>
      <span className="sr-only">{describe ?? describeAmount(value, currency, chosen)}</span>
    </>
  );
}
