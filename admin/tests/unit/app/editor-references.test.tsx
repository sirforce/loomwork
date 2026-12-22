/**
 * The editors save what they read. The content API puts the content behind a reference in its place unless it is
 * read with `levels=1`, so an editor that reads without it writes a copy over every reference on the page
 * (found on production content, 22 December 2026).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const params = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock('next/navigation', () => ({ useParams: () => params.current, useRouter: () => ({ push: vi.fn() }) }));

import PageEditorPage from '@/app/(dashboard)/content/pages/[pageType]/[slug]/page';
import CollectionItemPage from '@/app/(dashboard)/content/collections/[key]/[itemId]/page';

const reference = { name: 'Coffees', key: 'coffees', type: 'reference', reference_type: 'collection', collection_key: 'products', multiple: true };
const headline = { name: 'Headline', key: 'headline', type: 'short_text' };
/** What the API gives for item 3: the item itself, or its number when asked to leave references alone */
const three = (levels: string | null) => (levels === '1' ? 3 : { meta: { id: 3, collection: 'products', locale: 'en' }, name: 'Daybreak' });

function stub() {
  const sent: Array<{ path: string; body: any }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x');
    if ((init?.method ?? 'GET').toUpperCase() !== 'GET') {
      sent.push({ path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(null, { status: 202 });
    }
    const levels = url.searchParams.get('levels');
    const meta = { count: 1, previous_page: null, next_page: null };
    const answers: Record<string, unknown> = {
      '/api/cms/admin/page-types/': { data: [{ id: 'pt', slug: 'guide', name: 'Guide', schema: { fields: [headline, reference] } }] },
      '/api/cms/admin/collections/': { data: [{ id: 'c', key: 'boxes', name: 'Boxes', schema: { fields: [headline, reference] } }] },
      '/api/cms/pages/guide/press/': { data: { slug: 'press', name: 'Press', page_type: 'guide', status: 'draft', updated: '2026-12-18T00:00:00Z', published: null, fields: { headline: 'Press', coffees: [three(levels)] } } },
      '/api/cms/content/boxes/': { meta, data: { boxes: [{ meta: { id: 1, status: 'draft' }, headline: 'Box', coffees: [three(levels)] }] } },
      '/api/cms/content/products/': { meta, data: { products: [{ meta: { id: 3 }, name: 'Daybreak' }] } },
    };
    const hit = answers[url.pathname];
    return hit === undefined ? new Response('{}', { status: 404 }) : Response.json(hit);
  }));
  return sent;
}

describe('editors keep references as references', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['a page', PageEditorPage, { pageType: 'guide', slug: 'press' }, '/api/cms/pages/guide/press/'],
    ['a collection item', CollectionItemPage, { key: 'boxes', itemId: '1' }, '/api/cms/content/boxes/1/'],
  ])('publishing %s sends the id it holds, not a copy of the item', async (_what, Editor, at, path) => {
    params.current = at;
    const sent = stub();
    render(<Editor />);
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(sent.some((c) => c.path === path)).toBe(true));
    expect(sent.find((c) => c.path === path)!.body.fields.coffees).toEqual([3]);
  });
});
