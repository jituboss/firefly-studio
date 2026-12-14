import { describe, expect, it } from 'vitest';
import { filterNotifications, toOpenable } from '@/lib/notifications/filter';

const item = (read: boolean, category: string, connectionId: string | null) => ({
  read,
  category,
  connectionId,
});
const items = [item(false, 'bills', 'a'), item(true, 'budgets', 'b'), item(true, 'bills', null)];

describe('filtering the notification centre', () => {
  it('narrows by tab, category and connection together', () => {
    expect(filterNotifications(items, { tab: 'all' })).toHaveLength(3);
    expect(filterNotifications(items, { tab: 'unread' })).toEqual([items[0]]);
    expect(filterNotifications(items, { tab: 'all', category: 'bills' })).toHaveLength(2);
    expect(
      filterNotifications(items, { tab: 'all', category: 'bills', connectionId: 'a' }),
    ).toEqual([items[0]]);
  });
});

describe('opening a notification without a reload', () => {
  const row = {
    id: '1',
    kind: 'bill.overdue',
    payload: { billId: '4', name: 'Rent' },
    readAt: null,
    archivedAt: null,
    resolvedAt: null,
    createdAt: new Date('2026-12-14T00:00:00Z'),
  };

  it('goes straight there only on the ledger already open', () => {
    expect(toOpenable({ ...row, connectionId: 'a' }, 'a').direct).toMatch(/^\//);
    expect(toOpenable({ ...row, connectionId: null }, 'a').direct).toMatch(/^\//);
    // Another ledger has to be switched to first, which the open route does.
    expect(toOpenable({ ...row, connectionId: 'b' }, 'a').direct).toBeUndefined();
  });
});
