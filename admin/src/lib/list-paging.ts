/**
 * Content lists in the Admin UI filter and search in the browser. So they must hold every row first: a filter
 * applied to one page of ten says "nothing found" while the count below still says sixteen.
 */
export interface ListPage<T> {
  data: T[];
  meta: { count: number; previous_page: number | null; next_page: number | null };
}

/** Every row of a list, read page by page (up to `cap`; an Admin list is not the place for more) */
export async function fetchAll<T>(get: (page: number, pageSize: number) => Promise<ListPage<T>>, cap = 1000): Promise<{ rows: T[]; capped: boolean }> {
  const rows: T[] = [];
  for (let page = 1; rows.length < cap; page++) {
    const got = await get(page, 100);
    rows.push(...got.data);
    if (!got.meta.next_page || got.data.length === 0) return { rows, capped: false };
  }
  return { rows: rows.slice(0, cap), capped: true };
}

/** One page of rows that are already filtered, with what to say under it */
export function pageOf<T>(rows: T[], page: number, pageSize: number): { rows: T[]; page: number; total: number; totalPages: number; from: number; to: number } {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const at = Math.min(Math.max(1, page), totalPages);
  const start = (at - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), page: at, total, totalPages, from: total === 0 ? 0 : start + 1, to: Math.min(start + pageSize, total) };
}
