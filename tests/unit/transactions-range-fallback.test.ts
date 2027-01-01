import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireflyGet } from '@/server/firefly/api';
import { getTransactions, searchTransactionsInRange } from '@/server/firefly/queries';

vi.mock('@/server/firefly/api', () => ({ fireflyGet: vi.fn(), fireflyGetSafe: vi.fn() }));
const get = vi.mocked(fireflyGet);

const group = (id: string, date: string) => ({
  id,
  attributes: { transactions: [{ date: `${date}T12:00:00+06:00` }] },
});

beforeEach(() => get.mockReset());

describe('searchTransactionsInRange', () => {
  it('widens the exclusive search dates by a day and clips back to the range', async () => {
    get.mockResolvedValue({
      data: [
        group('1', '2026-11-30'),
        group('2', '2026-12-01'),
        group('3', '2026-12-31'),
        group('4', '2027-01-01'),
      ],
      meta: { pagination: { total_pages: 1 } },
    });
    const result = await searchTransactionsInRange({ start: '2026-12-01', end: '2026-12-31' });
    const path = decodeURIComponent(String(get.mock.calls[0]![0]));
    expect(path).toContain('date_after:2026-11-30');
    expect(path).toContain('date_before:2027-01-01');
    expect(result.data.map((g) => g.id)).toEqual(['2', '3']);
  });

  it('carries the type filter into the query', async () => {
    get.mockResolvedValue({ data: [], meta: {} });
    await searchTransactionsInRange({ start: '2026-12-01', end: '2026-12-31', type: 'withdrawal' });
    expect(decodeURIComponent(String(get.mock.calls[0]![0]))).toContain('type:withdrawal');
  });
});

describe('getTransactions', () => {
  it('falls back to search when the dated list comes back empty', async () => {
    get
      .mockResolvedValueOnce({ data: [], meta: {} })
      .mockResolvedValueOnce({ data: [group('9', '2026-12-15')], meta: {} });
    const result = await getTransactions({ start: '2026-12-01', end: '2026-12-31' });
    expect(result.data).toHaveLength(1);
    expect(String(get.mock.calls[1]![0])).toContain('/v1/search/transactions');
  });

  it('does not search when the list has rows', async () => {
    get.mockResolvedValueOnce({ data: [group('9', '2026-12-15')], meta: {} });
    await getTransactions({ start: '2026-12-01', end: '2026-12-31' });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('does not search when no range was asked for', async () => {
    get.mockResolvedValueOnce({ data: [], meta: {} });
    await getTransactions({});
    expect(get).toHaveBeenCalledTimes(1);
  });
});
