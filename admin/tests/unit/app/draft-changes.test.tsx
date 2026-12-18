import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const params = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock('next/navigation', () => ({
  useParams: () => params.current,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/components/content/fields/wysiwyg-field', () => ({
  WysiwygField: ({ value }: { value: string }) => <textarea aria-label="Rich text" readOnly value={value ?? ''} />,
}));

import PageEditorPage from '@/app/(dashboard)/content/pages/[pageType]/[slug]/page';
import CollectionItemPage from '@/app/(dashboard)/content/collections/[key]/[itemId]/page';

type Call = { method: string; path: string; search: string; body: Record<string, unknown> | null };

/** A fetch stub that answers by path and records what was sent. */
function stubFetch(routes: Record<string, unknown>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ method, path: url.pathname, search: url.search, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (method !== 'GET') return new Response(null, { status: 202 });
      const hit = routes[url.pathname];
      return hit === undefined ? new Response('{}', { status: 404 }) : Response.json(hit);
    })
  );
  return calls;
}

const pageType = {
  data: [{ id: 'pt', slug: 'landing-page', name: 'Landing page', schema: { fields: [{ name: 'Headline', key: 'headline', type: 'short_text' }] } }],
};
const page = (extra: Record<string, unknown>) => ({
  data: { slug: 'work', name: 'Work', page_type: 'landing-page', status: 'published', updated: '2026-12-18T00:00:00Z', published: '2026-11-02T00:00:00Z', fields: { headline: 'Recent work' }, ...extra },
});

describe('Page editor: draft changes on a published page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('after a reload it still says there are unpublished changes, and offers to publish them', async () => {
    params.current = { pageType: 'landing-page', slug: 'work' };
    const calls = stubFetch({ '/api/cms/admin/page-types/': pageType, '/api/cms/pages/landing-page/work/': page({ has_unpublished_changes: true }) });
    render(<PageEditorPage />);

    expect(await screen.findByTestId('unpublished-changes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unpublish' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish changes' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const sent = calls.find((c) => c.method === 'PATCH')!;
    expect(sent.path).toBe('/api/cms/pages/landing-page/work/');
    expect(sent.body).toMatchObject({ status: 'published', fields: { headline: 'Recent work' } });
  });

  it('a published page with nothing pending shows neither the notice nor a publish button', async () => {
    params.current = { pageType: 'landing-page', slug: 'work' };
    stubFetch({ '/api/cms/admin/page-types/': pageType, '/api/cms/pages/landing-page/work/': page({ has_unpublished_changes: false }) });
    render(<PageEditorPage />);

    expect(await screen.findByDisplayValue('Recent work')).toBeTruthy();
    expect(screen.queryByTestId('unpublished-changes')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Publish/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Unpublish' })).toBeTruthy();
  });
});

describe('Collection item editor: status and publishing', () => {
  afterEach(() => vi.unstubAllGlobals());

  const collections = { data: [{ id: 'c1', key: 'faqs', name: 'FAQs', schema: { fields: [{ name: 'Question', key: 'q', type: 'short_text' }] } }] };
  const items = (meta: Record<string, unknown>) => ({
    meta: { count: 1, previous_page: null, next_page: null },
    data: { faqs: [{ meta: { id: 1, ...meta }, q: 'Edited question' }] },
  });

  it("reads the editor's view (drafts included) and can publish an item's pending changes", async () => {
    params.current = { key: 'faqs', itemId: '1' };
    const calls = stubFetch({ '/api/cms/admin/collections/': collections, '/api/cms/content/faqs/': items({ status: 'published', has_unpublished_changes: true }) });
    render(<CollectionItemPage />);

    expect(await screen.findByTestId('unpublished-changes')).toBeTruthy();
    expect(screen.getByTestId('item-status').textContent).toBe('published');
    expect(calls.find((c) => c.path === '/api/cms/content/faqs/')!.search).toContain('preview=1');

    fireEvent.click(screen.getByRole('button', { name: 'Publish changes' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const sent = calls.find((c) => c.method === 'PATCH')!;
    expect(sent.path).toBe('/api/cms/content/faqs/1/');
    expect(sent.body).toMatchObject({ status: 'published', fields: { q: 'Edited question' } });
  });

  it('a draft item can be published, and a published one unpublished', async () => {
    params.current = { key: 'faqs', itemId: '1' };
    stubFetch({ '/api/cms/admin/collections/': collections, '/api/cms/content/faqs/': items({ status: 'draft', has_unpublished_changes: false }) });
    const first = render(<CollectionItemPage />);
    expect(await screen.findByRole('button', { name: 'Publish' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Unpublish' })).toBeNull();
    first.unmount();

    stubFetch({ '/api/cms/admin/collections/': collections, '/api/cms/content/faqs/': items({ status: 'published', has_unpublished_changes: false }) });
    render(<CollectionItemPage />);
    expect(await screen.findByRole('button', { name: 'Unpublish' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Publish/ })).toBeNull();
  });
});
