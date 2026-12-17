/**
 * Notification banners (spec 061) in the SvelteKit site: the loader puts the page's banners on the chrome (scoped by
 * locale-less path, localized), SiteHeader renders the stack under the demo bar and above the header, the page
 * head loads /lw-banners.js only when the site has banners, the route serves the shared script, and the cached
 * site settings live no longer than their `banners_next_change_at`.
 */
import { render as svelteRender } from 'svelte/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SiteHeader from '../src/lib/components/SiteHeader.svelte';
import { BANNER_SCRIPT } from '../src/lib/loomwork/banners';
import { applySiteChrome } from '../src/lib/loomwork/demo';
import { createLoader } from '../src/lib/server/loomwork/loader';
import type { Chrome } from '../src/lib/loomwork/types';
import * as scriptRoute from '../src/routes/lw-banners.js/+server';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';

const render = (component: any, props: { chrome: Chrome; currentPath: string }) => svelteRender(component, { props });

function loaderFor(set: string, site: Record<string, unknown> = {}) {
  const api = fakeApi(loadPack(set));
  Object.assign(api.site, site);
  vi.stubGlobal('fetch', api.fetch);
  return { api, loader: createLoader({ apiUrl: API, readToken: TOKEN }) };
}

afterEach(() => {
  vi.useRealTimers();
  vi.stubGlobal('fetch', undefined);
});

describe('chrome.banners', () => {
  it('Harbor Table: the Monday notice only on /reservations; the head script on every page', async () => {
    const { loader } = loaderFor('harbor-table');
    const reservations = (await loader.load('/reservations')).chrome;
    expect(reservations.banners?.map((b) => b.id)).toEqual(['closed-mondays']);
    expect(reservations.banners?.[0]).toMatchObject({ title: 'Closed Mondays', dismissible: false, collapsible: true });
    const home = (await loader.load('/')).chrome;
    expect(home.banners).toBeUndefined();
    expect(home.bannerScript).toBe(true);
  });

  it('Ember & Oak: site-wide, localized under /fr with a locale-less path', async () => {
    const { loader } = loaderFor('ember-and-oak');
    expect((await loader.load('/')).chrome.banners?.map((b) => b.title)).toEqual(['Holiday shipping']);
    expect((await loader.load('/fr/')).chrome.banners?.map((b) => b.title)).toEqual(['Livraisons des fêtes']);
  });

  it('a site without banners: neither banners nor the head script', async () => {
    const { loader } = loaderFor('northlight-studio', { banners: [] });
    const { chrome } = await loader.load('/');
    expect(chrome.banners).toBeUndefined();
    expect(chrome.bannerScript).toBeUndefined();
  });
});

describe('SiteHeader', () => {
  it('renders the stack under the demo bar and above the header', async () => {
    const { loader } = loaderFor('relay');
    const chrome = applySiteChrome((await loader.load('/')).chrome, { demo: true });
    const html = render(SiteHeader, { chrome, currentPath: '/' }).body;
    const demo = html.indexOf('class="demo-bar"');
    const stack = html.indexOf('<div class="lw-banners" data-lw-banners="" tabindex="-1">');
    expect(html.indexOf('<section class="lw-banner lw-banner--warning"')).toBeGreaterThan(stack);
    const header = html.indexOf('<header');
    expect(demo).toBeGreaterThan(-1);
    expect(stack).toBeGreaterThan(demo);
    expect(header).toBeGreaterThan(stack);
    expect(html).toContain('<strong>Sundays 02:00–04:00 UTC</strong>');
    expect(html).toContain('aria-label="Warning: Scheduled maintenance"');
  });

  it('renders no stack without banners', async () => {
    const { loader } = loaderFor('harbor-table');
    const { chrome } = await loader.load('/');
    const { body, head } = render(SiteHeader, { chrome, currentPath: '/' });
    expect(body).not.toContain('lw-banners');
    expect(head).toContain('<script src="/lw-banners.js"></script>'); // the site has banners, just not here
  });
});

describe('the head script', () => {
  it('banners.css is a global stylesheet', () => {
    expect(readFileSync(resolve(__dirname, '..', 'src', 'routes', '+layout.svelte'), 'utf8')).toContain("import '../lib/loomwork/banners.css';");
  });

  it('a plain blocking <script src> only when the site has banners', async () => {
    const { loader } = loaderFor('relay');
    const { chrome } = await loader.load('/');
    expect(render(SiteHeader, { chrome, currentPath: '/' }).head).toMatch(/<script src="\/lw-banners\.js"><\/script>/);
    const none = render(SiteHeader, { chrome: { ...chrome, banners: undefined, bannerScript: undefined }, currentPath: '/' });
    expect(none.head).not.toContain('lw-banners');
    expect(none.body).not.toContain('lw-banners');
  });

  it('/lw-banners.js serves the shared script as JavaScript, prerendered', async () => {
    expect(scriptRoute.prerender).toBe(true);
    const res = scriptRoute.GET();
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(res.headers.get('cache-control')).toMatch(/^public/);
    expect(await res.text()).toBe(BANNER_SCRIPT);
  });
});

describe('cached site settings and banners_next_change_at', () => {
  it('fetches the settings again once their next banner change has passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const now = Date.parse('2026-12-17T12:00:00Z');
    vi.setSystemTime(now);
    const { api, loader } = loaderFor('harbor-table', {
      banners: [{ id: 'soon', message: 'Starts soon', tone: 'info', scope: 'site', starts_at: new Date(now + 30_000).toISOString(), updated_at: 'u' }],
      banners_next_change_at: new Date(now + 30_000).toISOString(),
    });
    const siteFetches = () => api.requests.filter((r) => r.startsWith('/v2/seo/site/')).length;
    expect((await loader.load('/')).chrome.banners).toBeUndefined();
    const before = siteFetches();
    vi.setSystemTime(now + 20_000);
    await loader.load('/');
    expect(siteFetches()).toBe(before); // still cached
    vi.setSystemTime(now + 30_000);
    api.site.banners_next_change_at = null;
    expect((await loader.load('/')).chrome.banners?.map((b) => b.id)).toEqual(['soon']);
    expect(siteFetches()).toBeGreaterThan(before);
  });
});
