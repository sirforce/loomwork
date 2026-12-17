/**
 * Notification banners (spec 061) in the Nuxt site: the loader puts the page's banners on the chrome (scoped by
 * locale-less path, localized), SiteHeader renders the stack under the demo bar and above the header, the page
 * head loads /lw-banners.js only when the site has banners, the route serves the shared script, and the cached
 * site settings live no longer than their `banners_next_change_at`.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SiteHeader from '../app/components/SiteHeader.vue';
import { bannerHeadInput } from '../app/composables/useSiteBanners';
import { BANNER_SCRIPT, BANNER_SCRIPT_PATH } from '../shared/loomwork/banners';
import { applySiteChrome } from '../shared/loomwork/demo';
import { createLoader } from '../shared/loomwork/loader';
import type { Chrome } from '../shared/loomwork/types';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';

const headers: Record<string, string> = {};
vi.stubGlobal('defineEventHandler', (h: unknown) => h);
vi.stubGlobal('setResponseHeader', (_e: unknown, k: string, v: string) => (headers[k] = v));
const { default: scriptRoute } = await import('../server/routes/lw-banners.js');

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return renderToString(app);
}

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
    const html = await render(SiteHeader, { chrome, currentPath: '/' });
    const demo = html.indexOf('class="demo-bar"');
    const stack = html.indexOf('<div class="lw-banners" data-lw-banners="" tabindex="-1"><section class="lw-banner lw-banner--warning"');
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
    expect(await render(SiteHeader, { chrome, currentPath: '/' })).not.toContain('lw-banners');
  });
});

describe('the head script', () => {
  it('banners.css is a global stylesheet', () => {
    expect(readFileSync(resolve(__dirname, '..', 'nuxt.config.ts'), 'utf8')).toContain("'~~/shared/loomwork/banners.css'");
  });

  it('a plain blocking <script src> only when the site has banners', () => {
    expect(bannerHeadInput({ bannerScript: true } as Chrome)).toEqual({ script: [{ key: 'lw-banners', src: BANNER_SCRIPT_PATH }] });
    expect(bannerHeadInput({} as Chrome)).toEqual({ script: [] });
    expect(bannerHeadInput(undefined)).toEqual({ script: [] });
  });

  it('/lw-banners.js serves the shared script as JavaScript', () => {
    expect(scriptRoute({} as never)).toBe(BANNER_SCRIPT);
    expect(headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(headers['cache-control']).toMatch(/^public/);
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
