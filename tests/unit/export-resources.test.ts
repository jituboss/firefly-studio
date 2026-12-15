import { describe, expect, it } from 'vitest';
import {
  buildExportQuery,
  exportFilename,
  isCalendarDay,
  isExportResource,
  EXPORT_RESOURCES,
} from '@/lib/export-resources';

describe('export resources', () => {
  it('knows the nine Firefly exports and nothing else', () => {
    expect(EXPORT_RESOURCES).toHaveLength(9);
    expect(isExportResource('transactions')).toBe(true);
    expect(isExportResource('piggy-banks')).toBe(true);
    for (const bad of ['', 'users', '../users', 'accounts/1', 'Accounts', 'accounts?x=1']) {
      expect(isExportResource(bad)).toBe(false);
    }
  });

  it('accepts only real calendar days', () => {
    expect(isCalendarDay('2026-02-28')).toBe(true);
    expect(isCalendarDay('2026-02-30')).toBe(false);
    expect(isCalendarDay('2026-2-3')).toBe(false);
    expect(isCalendarDay('tomorrow')).toBe(false);
  });

  it('asks for CSV and scopes only transactions by date', () => {
    expect(buildExportQuery('accounts', null, null)).toEqual({ ok: true, query: 'type=csv' });
    // A range on a resource that cannot use one is dropped, not forwarded.
    expect(buildExportQuery('accounts', '2026-01-01', '2026-02-01')).toEqual({
      ok: true,
      query: 'type=csv',
    });
    expect(buildExportQuery('transactions', '2026-01-01', '2026-02-01')).toEqual({
      ok: true,
      query: 'type=csv&start=2026-01-01&end=2026-02-01',
    });
  });

  it('refuses half a range, a bad day, and a backwards range', () => {
    expect(buildExportQuery('transactions', '2026-01-01', null).ok).toBe(false);
    expect(buildExportQuery('transactions', 'x', '2026-01-01').ok).toBe(false);
    expect(buildExportQuery('transactions', '2026-03-01', '2026-01-01').ok).toBe(false);
  });

  it('names the file itself', () => {
    expect(exportFilename('piggy-banks', '2026-12-15')).toBe('firefly-piggy-banks-2026-12-15.csv');
  });
});
