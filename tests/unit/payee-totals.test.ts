import { describe, expect, it } from 'vitest';
import { buildRates } from '@/lib/fx';
import { shownTotal, totalsByPayee } from '@/lib/payee-totals';
import { summariseNetWorth } from '@/lib/account-summary';
import type { Account, InsightEntry } from '@/server/firefly/types';

const rates = buildRates([{ from: 'USD', to: 'BDT', rate: '120', date: '2026-07-01' }]);
const entry = (id: string, difference: string, currency_code: string): InsightEntry => ({
  id,
  name: id,
  difference,
  difference_float: Number(difference),
  currency_code,
});

describe('payee lifetime totals', () => {
  it('adds a foreign-currency payee into the primary currency instead of showing zero', () => {
    const totals = totalsByPayee(
      [entry('1', '-100.00', 'BDT'), entry('1', '-2.00', 'USD'), entry('2', '-5.00', 'USD')],
      'BDT',
      rates,
    );
    expect(totals.get('1')).toMatchObject({ amount: '340', currency: 'BDT', converted: ['USD'] });
    expect(totals.get('2')).toMatchObject({ amount: '600', converted: ['USD'], unconverted: [] });
    expect(shownTotal(totals.get('1')!).note).toBe('incl. USD converted');
  });

  it('keeps money with no rate in its own currency rather than dropping it', () => {
    const totals = totalsByPayee([entry('9', '-40.00', 'EUR')], 'BDT', rates);
    const shown = shownTotal(totals.get('9')!);
    expect(shown).toMatchObject({ value: '40', currency: 'EUR', note: 'no exchange rate' });
  });

  it('notes what was left out when part of it cannot be converted', () => {
    const totals = totalsByPayee(
      [entry('7', '-10.00', 'BDT'), entry('7', '-3.00', 'EUR')],
      'BDT',
      rates,
    );
    expect(shownTotal(totals.get('7')!)).toMatchObject({
      value: '10',
      currency: 'BDT',
      note: '+ EUR 3 not converted',
    });
  });

  it('works without any rates', () => {
    const totals = totalsByPayee([entry('1', '-2.00', 'USD')], 'BDT', null);
    expect(shownTotal(totals.get('1')!).currency).toBe('USD');
  });
});

describe('net worth with exchange rates', () => {
  const acct = (name: string, current_balance: string, currency_code: string): Account =>
    ({
      id: name,
      type: 'accounts',
      attributes: {
        name,
        type: 'asset',
        current_balance,
        currency_code,
        active: true,
        include_net_worth: true,
      },
    }) as never;

  it('folds a dollar account into the headline when a rate exists', () => {
    const summary = summariseNetWorth(
      [acct('A', '1000', 'BDT'), acct('B', '10', 'USD')],
      'BDT',
      rates,
    );
    expect(summary.assets).toBe('2200');
    expect(summary.otherCurrencies).toEqual([]);
    expect(summary.convertedCurrencies).toEqual(['USD']);
  });

  it('still excludes it, and says so, when there is no rate', () => {
    const summary = summariseNetWorth(
      [acct('A', '1000', 'BDT'), acct('B', '10', 'USD')],
      'BDT',
      null,
    );
    expect(summary.assets).toBe('1000');
    expect(summary.otherCurrencies).toEqual([{ currency: 'USD', amount: '10' }]);
  });
});
