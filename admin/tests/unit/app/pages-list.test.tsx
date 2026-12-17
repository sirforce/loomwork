import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));

import PagesListPage from '@/app/(dashboard)/content/pages/page';

describe('Pages list', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists draft pages under "All Status" (reads in preview)', async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://x');
      if (url.pathname === '/api/cms/admin/page-types/') return Response.json({ data: [] });
      const preview = url.searchParams.get('preview') === '1';
      return Response.json({
        meta: { count: 1, previous_page: null, next_page: null },
        data: preview ? [{ slug: 'draft-page', name: 'Draft page', status: 'draft', updated: '2026-12-16T00:00:00Z', published: null, fields: {} }] : [],
      });
    });
    vi.stubGlobal('fetch', fetch);
    render(<PagesListPage />);
    expect(await screen.findByText('Draft page')).toBeTruthy();
  });
});
