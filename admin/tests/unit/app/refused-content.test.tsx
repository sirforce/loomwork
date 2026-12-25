/** Spec 079: when the API refuses to publish, the editor says why and keeps what was typed. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const params = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock('next/navigation', () => ({ useParams: () => params.current, useRouter: () => ({ push: vi.fn() }) }));

import PageEditorPage from '@/app/(dashboard)/content/pages/[pageType]/[slug]/page';
import CollectionItemPage from '@/app/(dashboard)/content/collections/[key]/[itemId]/page';

const schema = { fields: [{ name: 'Headline', key: 'headline', type: 'short_text' }, { name: 'Lead', key: 'lead', type: 'short_text', required: true }] };
const seen: string[] = [];
let refuse = true;
function stub(extra: object = {}) {
  seen.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x');
    seen.push(`${url.pathname}${url.search}`);
    if ((init?.method ?? 'GET').toUpperCase() !== 'GET') {
      if (!refuse) return new Response('{}', { status: 202 });
      return Response.json({ status: 422, code: 'CONTENT_INVALID', message: 'Not published: Lead is required', details: { problems: [{ locale: 'en', path: 'lead', code: 'required', message: 'Lead is required' }, { locale: 'en', path: 'rows[0].label', code: 'required', message: 'Label is required' }] } }, { status: 422 });
    }
    const answers: Record<string, unknown> = {
      // (The Schedule card, spec 083, finds the item's id; the item has no schedule: its read answers 404 below)
      '/api/cms/admin/content-items/': { data: [{ id: 'item-1' }] },
      // (The Preview links card, spec 083: the item has none)
      '/api/cms/content/page/item-1/preview/': { data: [], meta: { count: 0, can_email: true, most: 50 } },
      '/api/cms/content/collection_item/item-1/preview/': { data: [], meta: { count: 0, can_email: true, most: 50 } },
      '/api/cms/admin/page-types/': { data: [{ id: 'pt', slug: 'guide', name: 'Guide', schema }] },
      '/api/cms/admin/collections/': { data: [{ id: 'c', key: 'boxes', name: 'Boxes', schema }] },
      '/api/cms/pages/guide/press/': { data: { slug: 'press', name: 'Press', page_type: 'guide', status: 'draft', updated: '2026-12-18T00:00:00Z', published: null, fields: { headline: 'Old' }, ...extra } },
      '/api/cms/content/boxes/': { meta: { count: 1, previous_page: null, next_page: null }, data: { boxes: [{ meta: { id: 1, status: 'draft', ...extra }, headline: 'Old' }] } },
    };
    const hit = answers[url.pathname];
    return hit === undefined ? new Response('{}', { status: 404 }) : Response.json(hit);
  }));
}

describe.each([
  ['page', PageEditorPage, { pageType: 'guide', slug: 'press' }, '/api/cms/pages/guide/press/'],
  ['collection item', CollectionItemPage, { key: 'boxes', itemId: '1' }, '/api/cms/content/boxes/'],
])('a refused publish in the %s editor', (_what, Editor, at, path) => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists the problems, keeps the text, and goes away once it is published', async () => {
    refuse = true;
    params.current = at;
    stub();
    render(<Editor />);
    fireEvent.change(await screen.findByDisplayValue('Old'), { target: { value: 'Typed just now' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Not published yet');
    expect(alert.textContent).toContain('Lead is required');
    expect(alert.textContent).toContain('Label is required (in rows[0].label)');
    expect(screen.getByDisplayValue('Typed just now')).toBeTruthy();
    // And under the field itself
    expect(screen.getAllByText('Lead is required')).toHaveLength(2);
    refuse = false;
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('compares with the live version as stored, so references are not shown as changed', async () => {
    params.current = at;
    stub({ status: 'published', has_unpublished_changes: true });
    render(<Editor />);
    await screen.findByTestId('unpublished-changes');
    await waitFor(() => expect(seen.some((u) => u.startsWith(path) && !u.includes('preview'))).toBe(true));
    for (const u of seen.filter((x) => x.startsWith(path))) expect(u).toContain('levels=1');
  });
});
