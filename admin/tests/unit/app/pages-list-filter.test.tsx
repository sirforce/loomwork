import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));
// A plain select in place of the styled one, so that a test can choose a status
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: React.ReactNode }) => (
    <select aria-label={value === 'all' || ['published', 'draft', 'changes'].includes(value) ? 'Status or type' : 'Type'} value={value} onChange={(e) => onValueChange(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
}));

import PagesListPage from '@/app/(dashboard)/content/pages/page';

/** Sixteen pages: the three drafts are the oldest, so none of them is among the first ten */
const PAGES = Array.from({ length: 16 }, (_v, i) => ({
  slug: `page-${String(i + 1).padStart(2, '0')}`,
  name: `Page ${i + 1}`,
  page_type: null,
  status: i >= 13 ? 'draft' : 'published',
  has_unpublished_changes: i === 2,
  updated: new Date(Date.UTC(2026, 11, 19) - i * 3_600_000).toISOString(),
  published: i >= 13 ? null : '2026-09-01T00:00:00Z',
  fields: {},
}));

describe('Pages list: filters work on every page, not on the ten shown', () => {
  afterEach(() => vi.unstubAllGlobals());

  const open = async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://x');
        if (url.pathname === '/api/cms/admin/page-types/') return Response.json({ data: [] });
        if (url.pathname.endsWith('/pages/*/')) return Response.json({ meta: { count: PAGES.length, previous_page: null, next_page: null }, data: PAGES });
        return Response.json({ data: [] });
      })
    );
    render(<PagesListPage />);
    await screen.findByText('Page 1');
  };
  const status = () => screen.getAllByRole('combobox').find((s) => Array.from((s as HTMLSelectElement).options).some((o) => o.value === 'draft'))! as HTMLSelectElement;

  it('shows ten of sixteen, with the count', async () => {
    await open();
    expect(screen.getByText('Showing 1-10 of 16')).toBeTruthy();
    expect(screen.queryByText('Page 14')).toBeNull();
  });

  it('Draft finds the drafts wherever they are, and the paging goes with what is left', async () => {
    await open();
    fireEvent.change(status(), { target: { value: 'draft' } });
    await waitFor(() => expect(screen.getByText('Page 14')).toBeTruthy());
    expect(screen.getByText('Page 16')).toBeTruthy();
    expect(screen.queryByText('Page 1')).toBeNull();
    expect(screen.queryByText('No pages found')).toBeNull();
    // Three rows fit on one page: no "Showing 1-10 of 16", no Next
    expect(screen.queryByText(/^Showing/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it('search works across all pages, and a filter from page two starts again at the first', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Showing 11-16 of 16')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Search pages...'), { target: { value: 'Page 1' } });
    // Page 1 and Page 10 to 16: eight in all
    await waitFor(() => expect(screen.getByText('Page 10')).toBeTruthy());
    expect(screen.getByText('Page 1')).toBeTruthy();
    expect(screen.queryByText(/^Showing/)).toBeNull();
  });

  it('"Unpublished changes" finds the live pages with a draft waiting, and marks them', async () => {
    await open();
    expect(screen.getAllByTestId('unpublished-badge')).toHaveLength(1);
    fireEvent.change(status(), { target: { value: 'changes' } });
    await waitFor(() => expect(screen.queryByText('Page 1')).toBeNull());
    expect(screen.getByText('Page 3')).toBeTruthy();
  });

  it('with no page types yet, says where they are made; and shows the pages of the type a link asks for', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      asked.push(new URL(String(input), 'http://x').pathname);
      return Response.json({ meta: { count: 0, previous_page: null, next_page: null }, data: [] });
    }));
    window.history.replaceState(null, '', '/content/pages?type=tour');
    render(<PagesListPage />);
    const link = await screen.findByRole('link', { name: 'Settings → Content model' });
    expect(link.getAttribute('href')).toBe('/settings/content-model');
    await waitFor(() => expect(asked.some((path) => path.endsWith('/pages/tour/'))).toBe(true));
    window.history.replaceState(null, '', '/');
  });
});
