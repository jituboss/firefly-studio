import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireflyGet } from '@/server/firefly/api';
import {
  getAllAccountTransactions,
  MAX_RECONCILE_PAGES,
  RECONCILE_PAGE_SIZE,
} from '@/server/firefly/queries';

vi.mock('@/server/firefly/api', () => ({ fireflyGet: vi.fn(), fireflyGetSafe: vi.fn() }));
const get = vi.mocked(fireflyGet);

const page = (totalPages: number) => ({
  data: [{ id: 'x' }],
  meta: { pagination: { total_pages: totalPages } },
});

beforeEach(() => get.mockReset());

describe('getAllAccountTransactions', () => {
  it('reads every page', async () => {
    get.mockResolvedValue(page(3));
    const result = await getAllAccountTransactions('7', '2026-01-01', '2026-01-31');
    expect(result).toMatchObject({ truncated: false });
    expect(result.groups).toHaveLength(3);
    expect(get.mock.calls[2]![0]).toContain(`page=3&limit=${RECONCILE_PAGE_SIZE}`);
  });

  it('treats a missing pagination block as the whole answer', async () => {
    get.mockResolvedValue({ data: [], meta: {} });
    await getAllAccountTransactions('7', '2026-01-01', '2026-01-31');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('says so when it stops at the page cap', async () => {
    get.mockResolvedValue(page(MAX_RECONCILE_PAGES + 1));
    const result = await getAllAccountTransactions('7', '2026-01-01', '2026-01-31');
    expect(result.truncated).toBe(true);
    expect(get).toHaveBeenCalledTimes(MAX_RECONCILE_PAGES);
  });
});
