import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({
  useParams: () => ({ pageType: 'brew-guide', slug: 'batch-brewer' }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/content/fields/wysiwyg-field', () => ({
  WysiwygField: () => <textarea aria-label="Rich text" readOnly />,
}));

import PageEditorPage from '@/app/(dashboard)/content/pages/[pageType]/[slug]/page';

function page(seoUrl: string | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://x');
      if (url.pathname.endsWith('/pages/brew-guide/batch-brewer/')) {
        return Response.json({ data: { slug: 'batch-brewer', name: 'Batch brewer', page_type: 'brew-guide', status: 'published', updated: '2026-12-19T00:00:00Z', published: '2026-09-01T00:00:00Z', fields: { title: 'Batch brewer' }, seo: { title: 'Batch brewer', description: null, url: seoUrl, canonical: seoUrl, robots: 'index, follow', answer: null, open_graph: { title: 'Batch brewer', description: null, url: seoUrl, type: 'article', image: null, site_name: 'Ember & Oak' }, twitter: { card: 'summary', site: null, title: 'Batch brewer', description: null, image: null }, alternates: [], json_ld: [] } } });
      }
      return Response.json({ data: [] });
    })
  );
}

describe('View Live on a published page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens the page on the site, at its address there', async () => {
    page('https://coffee.example/brew-guides/batch-brewer');
    render(<PageEditorPage />);
    const link = await screen.findByRole('link', { name: /View Live/ });
    expect(link.getAttribute('href')).toBe('https://coffee.example/brew-guides/batch-brewer');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('with no site address, says where to set one instead of linking into the Admin UI', async () => {
    page('/brew-guides/batch-brewer');
    render(<PageEditorPage />);
    expect((await screen.findByTestId('no-live-address')).textContent).toMatch(/Settings → SEO/);
    expect(screen.queryByRole('link', { name: /View Live/ })).toBeNull();
  });
});
