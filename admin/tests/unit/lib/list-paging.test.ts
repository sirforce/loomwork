import { describe, expect, it, vi } from 'vitest';
import { fetchAll, pageOf } from '@/lib/list-paging';

describe('content lists hold every row before they filter', () => {
  it('reads a list page by page until there is no next one', async () => {
    const get = vi.fn(async (page: number, _pageSize: number) => ({ data: page <= 2 ? Array.from({ length: 100 }, (_v, i) => (page - 1) * 100 + i) : [200, 201], meta: { count: 202, previous_page: null, next_page: page < 3 ? page + 1 : null } }));
    const all = await fetchAll(get);
    expect(all.rows).toHaveLength(202);
    expect(all.capped).toBe(false);
    expect(get.mock.calls.map((c) => c[0])).toEqual([1, 2, 3]);
    expect(get.mock.calls[0]![1]).toBe(100);
  });

  it('stops at the cap, and says so; and never loops on an empty page', async () => {
    const endless = vi.fn(async () => ({ data: Array.from({ length: 100 }, () => 1), meta: { count: 9999, previous_page: null, next_page: 2 } }));
    const capped = await fetchAll(endless, 250);
    expect(capped).toMatchObject({ capped: true });
    expect(capped.rows).toHaveLength(250);
    const empty = vi.fn(async () => ({ data: [], meta: { count: 5, previous_page: null, next_page: 2 } }));
    expect(await fetchAll(empty)).toEqual({ rows: [], capped: false });
    expect(empty).toHaveBeenCalledTimes(1);
  });

  it('pages what is left after filtering, and says what is shown', () => {
    const rows = Array.from({ length: 16 }, (_v, i) => i + 1);
    expect(pageOf(rows, 1, 10)).toEqual({ rows: rows.slice(0, 10), page: 1, total: 16, totalPages: 2, from: 1, to: 10 });
    expect(pageOf(rows, 2, 10)).toMatchObject({ rows: [11, 12, 13, 14, 15, 16], from: 11, to: 16 });
    // A filter that leaves nothing: no rows, and no "1-10 of 16"
    expect(pageOf([], 1, 10)).toEqual({ rows: [], page: 1, total: 0, totalPages: 1, from: 0, to: 0 });
    // A page that no longer exists after a filter is the last one that does
    expect(pageOf([1, 2, 3], 4, 10)).toMatchObject({ page: 1, rows: [1, 2, 3] });
    expect(pageOf(rows, 0, 10).page).toBe(1);
  });
});
