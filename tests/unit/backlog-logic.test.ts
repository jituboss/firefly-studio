import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildForecast, scheduledEvents } from '@/lib/forecast';
import { projectSavings } from '@/lib/projection';
import { usualCategory } from '@/lib/suggest';
import { arrange, parseAppearance } from '@/lib/account-appearance';
import { freeTitle, parseRuleJson, ruleToJson } from '@/lib/rule-json';
import { RULE_TEMPLATES } from '@/lib/rule-templates';
import { parseQueue } from '@/lib/quick-entry';
import { moveBetween } from '@/lib/reallocate';
import { scrubTraceValue } from '@/lib/trace-scrub';
import { validSignature } from '@/lib/webhook-signature';
import { describeAmount, formatNumber } from '@/lib/money-format';
import { describeMoney, formatMoney } from '@/lib/money';

describe('forecast', () => {
  const forecast = buildForecast({
    opening: '100',
    today: '2026-12-14',
    days: 10,
    events: [
      { date: '2026-12-20', amount: '500', label: 'Pay' },
      { date: '2026-12-16', amount: '-150', label: 'Rent' },
      { date: '2026-12-14', amount: '-999', label: 'Already happened' },
      { date: '2027-01-30', amount: '-999', label: 'Too far' },
    ],
  });

  it('runs the balance forward and finds the low point', () => {
    expect(forecast.lowest).toEqual({ date: '2026-12-16', balance: '-50.00' });
    expect(forecast.end).toBe('450.00');
    expect(forecast.points).toHaveLength(11);
    expect(forecast.events.map((event) => event.label)).toEqual(['Rent', 'Pay']);
  });
});

describe('savings projection', () => {
  it('counts the months', () => {
    expect(projectSavings('40', '100', '20')).toEqual({ months: 3, points: [40, 60, 80, 100] });
    expect(projectSavings('100', '100', '0').months).toBe(0);
    expect(projectSavings('10', '100', '0').months).toBeNull();
  });
});

describe('category suggestion', () => {
  it('needs a repeated majority', () => {
    expect(usualCategory(['Food', 'Food', 'Home'])).toBe('Food');
    expect(usualCategory(['Food'])).toBeNull();
    expect(usualCategory(['Food', 'Food', 'Home', 'Home'])).toBeNull();
    expect(usualCategory([null, undefined])).toBeNull();
  });
});

describe('account appearance', () => {
  it('drops anything it does not recognise', () => {
    expect(
      parseAppearance({ order: ['2', 'x', 3], colours: { '1': 'red', '2': 'url(x)' } }),
    ).toEqual({ order: ['2'], colours: { '1': 'red' } });
  });

  it('puts arranged accounts first and keeps the rest as they were', () => {
    const rows = [{ id: '1' }, { id: '2' }, { id: '3' }];
    expect(arrange(rows, ['3']).map((row) => row.id)).toEqual(['3', '1', '2']);
  });
});

describe('scheduled events', () => {
  const recurrence = (over: Record<string, unknown>) => ({
    id: '1',
    type: 'recurrences',
    attributes: {
      active: true,
      title: 'Rent',
      repetitions: [{ occurrences: ['2026-12-20T00:00:00+00:00'] }],
      transactions: [
        { amount: '100', currency_code: 'EUR', source_id: '1', destination_id: '9', bill_id: '7' },
      ],
      ...over,
    },
  });
  const bill = {
    id: '7',
    type: 'bills',
    attributes: {
      active: true,
      name: 'Rent bill',
      amount_min: '90',
      amount_max: '110',
      currency_code: 'EUR',
      pay_dates: ['2026-12-20'],
    },
  };
  const run = (over: Record<string, unknown>) =>
    scheduledEvents({
      recurrences: [recurrence(over)] as never,
      bills: [bill] as never,
      accountIds: new Set(['1', '2']),
      currency: 'EUR',
    });

  it('counts a subscription its recurrence pays only once', () => {
    expect(run({})).toEqual([{ date: '2026-12-20', amount: '-100', label: 'Rent' }]);
  });

  it('ignores a transfer between counted accounts and an inactive recurrence', () => {
    expect(
      run({
        transactions: [{ amount: '5', currency_code: 'EUR', source_id: '1', destination_id: '2' }],
      }).map((event) => event.label),
    ).toEqual(['Rent bill']);
    expect(run({ active: false }).map((event) => event.label)).toEqual(['Rent bill']);
  });
});

describe('rule JSON', () => {
  const rule = {
    title: 'T',
    trigger: 'store-journal',
    triggers: [{ id: '9', type: 'description_contains', value: 'x', prohibited: true }],
    actions: [{ type: 'add_tag', value: 'y' }],
    rule_group_id: '3',
  };

  it('round-trips without ids or the group', () => {
    const json = ruleToJson(rule as never);
    expect(json).not.toContain('rule_group_id');
    expect(parseRuleJson(json)?.triggers[0]).toMatchObject({ prohibited: true, value: 'x' });
  });

  it('finds a free name', () => {
    expect(freeTitle('A', new Set())).toBe('A');
    expect(freeTitle('A', new Set(['a', 'a (2)']))).toBe('A (3)');
  });

  it('refuses what it does not understand', () => {
    expect(parseRuleJson('nope')).toBeNull();
    expect(
      parseRuleJson(JSON.stringify({ ...rule, actions: [{ type: 'format_disk' }] })),
    ).toBeNull();
  });

  it('ships templates it can itself read', () => {
    for (const template of RULE_TEMPLATES) {
      expect(
        parseRuleJson(JSON.stringify({ ...template, trigger: 'store-journal' })),
      ).not.toBeNull();
    }
  });
});

describe('quick entry queue', () => {
  const entry = {
    id: 'studio-abcdefgh1234',
    date: '2026-12-14',
    description: 'Tea',
    amount: '2.50',
    sourceId: '1',
    destination: '',
    category: '',
  };

  it('keeps good entries and drops the rest', () => {
    expect(parseQueue(JSON.stringify([entry, { ...entry, amount: '0' }, null]))).toEqual([entry]);
    expect(parseQueue('{')).toEqual([]);
  });
});

describe('envelope move', () => {
  const envelope = { amount: '100', currency: 'EUR', start: '2026-12-01', end: '2026-12-31' };

  it('moves between like envelopes', () => {
    expect(moveBetween(envelope, envelope, '30')).toEqual({ from: '70', to: '130' });
  });

  it('refuses to empty one, mix currencies or mix periods', () => {
    expect(moveBetween(envelope, envelope, '100')).toHaveProperty('error');
    expect(moveBetween(envelope, { ...envelope, currency: 'USD' }, '1')).toHaveProperty('error');
    expect(moveBetween(envelope, { ...envelope, end: '2026-12-15' }, '1')).toHaveProperty('error');
    expect(moveBetween(envelope, envelope, '-1')).toHaveProperty('error');
  });
});

describe('trace scrubbing', () => {
  it('drops query strings and cron tokens, keeps the rest', () => {
    expect(scrubTraceValue('GET http://ff/api/v1/search?query=Acme')).toBe(
      'GET http://ff/api/v1/search',
    );
    expect(scrubTraceValue('/api/v1/cron/abc123')).toBe('/api/v1/cron/[redacted]');
    expect(scrubTraceValue('/api/cron/notifications')).toBe('/api/cron/notifications');
  });
});

describe('webhook signature', () => {
  const secret = 'abc';
  const body = '{"a":1}';
  const signed = (t: number) =>
    `t=${t},v1=${createHmac('sha3-256', secret).update(`${t}.${body}`).digest('hex')}`;

  it('accepts a fresh, untouched delivery only', () => {
    expect(validSignature(signed(1000), body, secret, 1100)).toBe(true);
    expect(validSignature(signed(1000), `${body} `, secret, 1100)).toBe(false);
    expect(validSignature(signed(1000), body, 'other', 1100)).toBe(false);
    expect(validSignature(signed(1000), body, secret, 1400)).toBe(false);
    expect(validSignature(null, body, secret, 1000)).toBe(false);
  });
});

describe('client money text', () => {
  it('formats a string exactly as the Decimal path does', () => {
    for (const value of ['0', '1234.5', '-99', '4692202.505', '0.0000001']) {
      expect(formatNumber(value, { currency: 'EUR' })).toBe(
        formatMoney(value, { currency: 'EUR' }),
      );
      expect(describeAmount(value, 'EUR')).toBe(describeMoney(value, 'EUR'));
    }
  });
});
