import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';

const proxyFetch = vi.fn();
vi.mock('@/lib/proxy-fetch', () => ({ proxyFetch: (...args: unknown[]) => proxyFetch(...args) }));

import { ShareCardStatus } from '../../../src/components/seo/share-card-status';
import { ShareCardsSection } from '../../../src/components/seo/share-cards-section';
import { describeShareCard, shareCardsApi } from '../../../src/lib/share-cards';
import { ViewerAccessProvider, canRedrawAllShareCards, canRegenerateShareCard, type ViewerAccess } from '../../../src/lib/viewer-access';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const as = (access: ViewerAccess, node: ReactNode) => render(<ViewerAccessProvider value={access}>{node}</ViewerAccessProvider>);

interface Call {
  url: string;
  method: string;
  body: unknown;
}
let calls: Call[];
/** Answers by URL; the last matching route wins so a test can override. */
let routes: Array<[RegExp, () => Response]>;

beforeEach(() => {
  calls = [];
  routes = [];
  proxyFetch.mockReset();
  proxyFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const match = [...routes].reverse().find(([pattern]) => pattern.test(url));
    return match ? match[1]() : json({ message: 'not found' }, 404);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const item = (locales: unknown[], over: Record<string, unknown> = {}) =>
  json({ data: { type: 'page', id: 'p1', published: true, locales, mode: 'queue', ...over } });
const found = () => json({ data: [{ id: 'p1' }] });

describe('share cards client', () => {
  it('finds an item by how the editor knows it', async () => {
    routes.push([/content-items/, found]);
    expect(await shareCardsApi.itemId({ type: 'page', pageType: 'guide', slug: 'cold-brew' })).toBe('p1');
    await shareCardsApi.itemId({ type: 'post', slug: 'roasting' });
    await shareCardsApi.itemId({ type: 'collection_item', collection: 'menu', item: 7 });
    expect(calls.map((c) => c.url)).toEqual([
      '/api/cms/admin/content-items/?type=page&page_size=1&slug=cold-brew&page_type=guide',
      '/api/cms/admin/content-items/?type=post&page_size=1&slug=roasting',
      '/api/cms/admin/content-items/?type=collection_item&page_size=1&collection=menu&item=7',
    ]);
  });

  it('answers null for an item that is not saved yet', async () => {
    routes.push([/content-items/, () => json({ data: [] })]);
    expect(await shareCardsApi.itemId({ type: 'post', slug: 'new' })).toBeNull();
  });

  it('asks for redraws with the bodies the API takes', async () => {
    routes.push([/redraw/, () => json({ data: { queued: true } }, 202)]);
    await shareCardsApi.redrawItem('post', 'abc');
    await shareCardsApi.redrawAll();
    expect(calls).toEqual([
      { url: '/api/cms/admin/seo/share-cards/redraw/', method: 'POST', body: { type: 'post', id: 'abc' } },
      { url: '/api/cms/admin/seo/share-cards/redraw/', method: 'POST', body: { all: true } },
    ]);
  });

  it.each([
    [{ status: 'ready', reason: null }, /in use/],
    [{ status: 'pending', reason: null }, /Waiting to be drawn/],
    [{ status: 'skipped', reason: 'no_text' }, /no title and no site name/],
    [{ status: 'skipped', reason: 'draw_failed' }, /could not be drawn/],
    [{ status: 'none', reason: 'noindex' }, /Hidden from search engines/],
    [{ status: 'none', reason: 'has_image' }, /its own image/],
    [{ status: 'none', reason: 'no_url' }, /no URL pattern/],
    [{ status: 'skipped', reason: 'unsupported_characters' }, /characters the card fonts do not cover/],
    [{ status: 'none', reason: 'something_new' }, /No card/],
  ] as const)('describes %o', (entry, text) => {
    expect(describeShareCard(entry)).toMatch(text);
  });

  it.each([
    [{ role: 'OWNER' }, true, true],
    [{ role: 'ADMIN' }, true, true],
    [{ role: 'EDITOR' }, true, false],
    [{ role: 'VIEWER' }, false, false],
    [{ role: 'VIEWER', isSuperAdmin: true }, true, true],
    [{ role: 'OWNER', isDemoVisitor: true }, false, false],
    [{}, true, true],
  ] as Array<[ViewerAccess, boolean, boolean]>)('%o may regenerate: %s, redraw all: %s', (access, one, all) => {
    expect(canRegenerateShareCard(access)).toBe(one);
    expect(canRedrawAllShareCards(access)).toBe(all);
  });
});

describe('ShareCardStatus', () => {
  const ref = { type: 'page' as const, pageType: 'guide', slug: 'cold-brew' };

  it('shows the card per locale and why a locale has none', async () => {
    routes.push([/content-items/, found]);
    routes.push([/share-cards\/page\/p1/, () => item([
      { locale: 'en', status: 'ready', reason: null, url: 'https://media.test/en.png', updated_at: '2026-12-19T10:00:00Z' },
      { locale: 'ja', status: 'skipped', reason: 'unsupported_characters', url: null, updated_at: null },
    ])]);
    as({ role: 'EDITOR' }, <ShareCardStatus item={ref} />);
    const image = (await screen.findByAltText('Share card (en)')) as HTMLImageElement;
    expect(image.src).toBe('https://media.test/en.png');
    expect(screen.getByText(/Drawn and in use/)).toBeTruthy();
    expect(screen.getByText(/characters the card fonts do not cover/)).toBeTruthy();
    expect(screen.queryByAltText('Share card (ja)')).toBeNull();
    expect(screen.getByRole('button', { name: 'Regenerate' })).toBeTruthy();
  });

  it('regenerates, says it happens in the background, and looks again later', async () => {
    let url: string | null = 'https://media.test/old.png';
    routes.push([/content-items/, found]);
    routes.push([/share-cards\/page\/p1/, () => item([{ locale: 'en', status: 'ready', reason: null, url, updated_at: null }])]);
    routes.push([/redraw/, () => json({ data: { queued: true } }, 202)]);
    as({ role: 'EDITOR' }, <ShareCardStatus item={ref} recheckMs={20} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerate' }));
    expect(await screen.findByText(/drawn in the background/)).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')).toEqual({ url: '/api/cms/admin/seo/share-cards/redraw/', method: 'POST', body: { type: 'page', id: 'p1' } });
    url = 'https://media.test/new.png';
    await waitFor(() => expect((screen.getByAltText('Share card (en)') as HTMLImageElement).src).toBe('https://media.test/new.png'));
  });

  it('a look-again timer does not put one item\'s card on another, or run after the panel is gone', async () => {
    routes.push([/content-items\/\?type=page/, found]);
    routes.push([/content-items\/\?type=post/, () => json({ data: [{ id: 'post1' }] })]);
    routes.push([/share-cards\/page\/p1/, () => item([{ locale: 'en', status: 'ready', reason: null, url: 'https://media.test/page.png', updated_at: null }])]);
    routes.push([/share-cards\/post\/post1/, () => json({ data: { type: 'post', id: 'post1', published: true, mode: 'queue', locales: [{ locale: 'en', status: 'ready', reason: null, url: 'https://media.test/post.png', updated_at: null }] } })]);
    routes.push([/redraw/, () => json({ data: { queued: true } }, 202)]);
    const view = as({ role: 'EDITOR' }, <ShareCardStatus item={ref} recheckMs={40} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerate' }));
    await screen.findByText(/drawn in the background/);
    view.rerender(<ViewerAccessProvider value={{ role: 'EDITOR' }}><ShareCardStatus item={{ type: 'post', slug: 'roasting' }} recheckMs={40} /></ViewerAccessProvider>);
    await waitFor(() => expect((screen.getByAltText('Share card (en)') as HTMLImageElement).src).toBe('https://media.test/post.png'));
    const before = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect((screen.getByAltText('Share card (en)') as HTMLImageElement).src).toBe('https://media.test/post.png');
    // The page's timer was cleared: nothing was fetched for it again
    expect(calls.slice(before).some((c) => c.url.includes('share-cards/page/p1'))).toBe(false);
    view.unmount();
  });

  it('shows the API\'s refusal', async () => {
    routes.push([/content-items/, found]);
    routes.push([/share-cards\/page\/p1/, () => item([{ locale: 'en', status: 'pending', reason: null, url: null, updated_at: null }])]);
    routes.push([/redraw/, () => json({ status: 403, code: 'FORBIDDEN', message: 'Editor role or higher is required for redrawing a share card' }, 403)]);
    as({ role: 'EDITOR' }, <ShareCardStatus item={ref} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Regenerate' }));
    expect(await screen.findByText(/Editor role or higher is required/)).toBeTruthy();
  });

  it.each([
    ['a Viewer', { role: 'VIEWER' }],
    ['the demo visitor', { role: 'VIEWER', isDemoVisitor: true }],
  ] as Array<[string, ViewerAccess]>)('has no Regenerate for %s', async (_name, access) => {
    routes.push([/content-items/, found]);
    routes.push([/share-cards\/page\/p1/, () => item([{ locale: 'en', status: 'ready', reason: null, url: 'https://media.test/en.png', updated_at: null }])]);
    as(access, <ShareCardStatus item={ref} />);
    await screen.findByAltText('Share card (en)');
    expect(screen.queryByRole('button', { name: 'Regenerate' })).toBeNull();
  });

  it('has no Regenerate for an unpublished item, or when cards are switched off', async () => {
    routes.push([/content-items/, found]);
    routes.push([/share-cards\/page\/p1/, () => item([], { published: false })]);
    const first = as({ role: 'OWNER' }, <ShareCardStatus item={ref} />);
    expect(await screen.findByText(/Not published yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Regenerate' })).toBeNull();
    first.unmount();
    routes.push([/share-cards\/page\/p1/, () => item([{ locale: 'en', status: 'pending', reason: null, url: null, updated_at: null }], { mode: 'off' })]);
    as({ role: 'OWNER' }, <ShareCardStatus item={ref} />);
    expect(await screen.findByText(/switched off in this installation/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Regenerate' })).toBeNull();
  });

  it('asks to save first when the item does not exist yet, and says when loading fails', async () => {
    routes.push([/content-items/, () => json({ data: [] })]);
    const first = as({ role: 'EDITOR' }, <ShareCardStatus item={{ type: 'post', slug: 'new' }} />);
    expect(await screen.findByText(/Save this item first/)).toBeTruthy();
    expect(calls.some((c) => c.url.includes('share-cards'))).toBe(false);
    first.unmount();
    routes.push([/content-items/, () => json({ message: 'down' }, 500)]);
    as({ role: 'EDITOR' }, <ShareCardStatus item={{ type: 'post', slug: 'other' }} />);
    expect(await screen.findByText(/Could not load the share card/)).toBeTruthy();
  });
});

describe('ShareCardsSection', () => {
  const list = (ready: number, skipped: number, url: string | null = 'https://media.test/newest.png', mode = 'queue') =>
    json({ data: url ? [{ type: 'page', id: 'p1', locale: 'en', status: 'ready', reason: null, url, updated_at: '2026-12-19T10:00:00Z' }] : [], meta: { count: ready, counts: { ready, skipped }, mode } });

  it('shows counts and the newest card', async () => {
    routes.push([/share-cards\/\?/, () => list(12, 2)]);
    as({ role: 'ADMIN' }, <ShareCardsSection environmentName="Production" />);
    expect(((await screen.findByAltText('Newest share card')) as HTMLImageElement).src).toBe('https://media.test/newest.png');
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(calls[0]!.url).toBe('/api/cms/admin/seo/share-cards/?page_size=1&status=ready');
  });

  it('redraws all only after confirming, naming the environment', async () => {
    routes.push([/share-cards\/\?/, () => list(3, 0)]);
    routes.push([/redraw/, () => json({ data: { queued: true } }, 202)]);
    as({ role: 'OWNER' }, <ShareCardsSection environmentName="Production" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Redraw all' }));
    expect(await screen.findByText(/Every card in Production is drawn again/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText(/Every card in Production/)).toBeNull());
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Redraw all' }));
    await screen.findByText(/Every card in Production/);
    const buttons = screen.getAllByRole('button', { name: 'Redraw all' });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(await screen.findByText(/runs in the background/)).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{ url: '/api/cms/admin/seo/share-cards/redraw/', method: 'POST', body: { all: true } }]);
  });

  it.each([
    ['an Editor', { role: 'EDITOR' }],
    ['a Viewer', { role: 'VIEWER' }],
    ['the demo visitor', { role: 'ADMIN', isDemoVisitor: true }],
  ] as Array<[string, ViewerAccess]>)('has no Redraw all for %s', async (_name, access) => {
    routes.push([/share-cards\/\?/, () => list(3, 0)]);
    as(access, <ShareCardsSection environmentName="Production" />);
    expect(await screen.findByText(/Admins and owners can redraw every card/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Redraw all' })).toBeNull();
  });

  it('says when cards are switched off, when there are none, and when loading fails', async () => {
    routes.push([/share-cards\/\?/, () => list(0, 0, null, 'off')]);
    const first = as({ role: 'OWNER' }, <ShareCardsSection environmentName="Dev" />);
    expect(await screen.findByText(/switched off in this installation/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Redraw all' })).toBeNull();
    expect(screen.queryByAltText('Newest share card')).toBeNull();
    first.unmount();
    routes.push([/share-cards\/\?/, () => json({ message: 'down' }, 500)]);
    as({ role: 'OWNER' }, <ShareCardsSection environmentName="Dev" />);
    expect(await screen.findByText(/Could not load share cards/)).toBeTruthy();
  });

  it('shows the API\'s refusal of a redraw', async () => {
    routes.push([/share-cards\/\?/, () => list(3, 0)]);
    routes.push([/redraw/, () => json({ status: 503, code: 'QUEUE_UNAVAILABLE', message: 'The job queue did not answer. Try again in a moment.' }, 503)]);
    as({ role: 'OWNER' }, <ShareCardsSection environmentName="Production" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Redraw all' }));
    await screen.findByText(/Every card in Production/);
    const buttons = screen.getAllByRole('button', { name: 'Redraw all' });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(await screen.findByText(/The job queue did not answer/)).toBeTruthy();
  });
});
