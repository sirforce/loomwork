/**
 * Commerce (spec 057) on the SvelteKit side: the shop markup inside ContentView, the header cart link (only with
 * the catalog flag, never just because the navigation links /shop), the privacy page with a shop, and the
 * /api/commerce/* routes (body limit, status mapping, no-store) against a mocked API.
 */
import { render as svelteRender } from 'svelte/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BuiltinPage from '../src/lib/components/BuiltinPage.svelte';
import ContentView from '../src/lib/components/ContentView.svelte';
import SiteHeader from '../src/lib/components/SiteHeader.svelte';
import { cartShellHtml, productPageHtml, shopListHtml } from '../src/lib/loomwork/commerce-html';
import { applySiteChrome } from '../src/lib/loomwork/demo';
import { builtinView, publicSiteConfig } from '../src/lib/loomwork/site';
import type { Chrome, View } from '../src/lib/loomwork/types';
import { COMMERCE_BODY_LIMIT, commerceRoute, type CommerceRoute } from '../src/lib/server/loomwork/commerce-http';
import { createLoader } from '../src/lib/server/loomwork/loader';
import { COOKBOOK, GIFT_CARD, withCommerce, type CommerceFakeOptions } from './fixtures/commerce';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';

async function render(component: any, props: Record<string, unknown>) {
  return svelteRender(component, { props }).body.replace(/<!--[\s\S]*?-->/g, '');
}

const nav = [{ href: '/', label: 'Home' }, { href: '/shop', label: 'Shop' }];
const chrome: Chrome = { siteName: 'Harbor Table', locale: 'en', defaultLocale: 'en', nav, footer: [], locales: [], blogHref: '/blog', preview: false, t: { skip: 'Skip', menu: 'Menu' } };
const seo = { title: 'Shop', description: null, canonical: null, robots: null, open_graph: null, twitter: null, json_ld: [], alternates: [] } as any;

describe('shop pages', () => {
  it('renders a product page with JSON-LD and the demo notice', async () => {
    const view: View = { kind: 'shop', shop: 'product', demo: true, seo, html: productPageHtml(GIFT_CARD as any, { url: 'https://harbor.example/shop/gift-card', demo: true }) };
    const html = await render(ContentView, { view, chrome });
    expect(html).toContain('class="container shop-view"');
    expect(html).toContain('data-shop="product"');
    expect(html).toContain('<h1>Gift card</h1>');
    expect(html).toContain('"price":"50.00"');
    expect(html).toContain('application/ld+json');
  });

  it('renders the listing and the cart shell', async () => {
    const list: View = { kind: 'shop', shop: 'list', demo: false, seo, html: shopListHtml({ products: [GIFT_CARD, COOKBOOK] as any, meta: { count: 2, previous_page: null, next_page: null }, page: 1, categories: [], category: null }) };
    expect(await render(ContentView, { view: list, chrome })).toContain('href="/shop/cookbook"');
    const cart: View = { kind: 'shop', shop: 'cart', demo: true, seo, html: cartShellHtml(true) };
    const ch = await render(ContentView, { view: cart, chrome });
    expect(ch).toContain('data-lw-cart');
    expect(ch).toContain('data-demo="true"');
  });
});

describe('header cart link', () => {
  it('shows the cart with a count badge when the CMS has a catalog', async () => {
    const html = await render(SiteHeader, { chrome: applySiteChrome({ ...chrome, commerce: true }, { demo: true }), currentPath: '/shop/cart' });
    expect(html).toContain('href="/shop/cart"');
    expect(html).toContain('data-lw-cart-count');
    expect(html).toContain('aria-current="page"');
  });

  it('has no cart link without the catalog flag, even when the navigation links /shop', async () => {
    const html = await render(SiteHeader, { chrome: applySiteChrome(chrome, { demo: false }), currentPath: '/' });
    expect(html).toContain('href="/shop"');
    expect(html).not.toContain('href="/shop/cart"');
    expect(html).not.toContain('data-lw-cart-count');
  });
});

describe('privacy page with a shop', () => {
  it('mentions the cart in local storage only when the catalog flag is set', async () => {
    const site = publicSiteConfig({});
    const view = builtinView({ page: 'privacy' }, chrome, { path: '/privacy', demo: false });
    const on = await render(BuiltinPage, { view, chrome: { ...chrome, commerce: true }, site, forms: {} });
    expect(on).toContain('local storage (strictly functional');
    expect(on).toContain('payment provider');
    expect(await render(BuiltinPage, { view, chrome, site, forms: {} })).not.toContain('local storage (strictly functional');
  });
});

describe('/api/commerce/* routes', () => {
  afterEach(() => vi.unstubAllGlobals());

  function routes(o: CommerceFakeOptions = {}, demo = true) {
    const fake = withCommerce(fakeApi(loadPack('harbor-table')).fetch as any, o);
    vi.stubGlobal('fetch', fake.fetch);
    const loader = createLoader({ apiUrl: API, readToken: TOKEN });
    const call = async (route: CommerceRoute, body?: unknown, init: RequestInit & { url?: string } = {}) => {
      const req = new Request(init.url ?? `https://shop.example.com/api/commerce/${route}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9, 10.0.0.1', ...(init.headers as Record<string, string>) },
        ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      });
      const res = await commerceRoute(route, req, { api: (f) => loader.commerce(f), siteUrl: 'https://shop.example.com', demo });
      return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() };
    };
    return { call, requests: fake.requests };
  }

  it('quotes with the visitor forwarded: 200 with OUT_OF_STOCK, 400 for bad or oversized bodies', async () => {
    const r = routes();
    const ok = await r.call('quote', { lines: [{ sku: 'CB-HC', quantity: 3 }] });
    expect(ok.status).toBe(200);
    expect(ok.cache).toBe('no-store');
    expect(ok.body.quote.problems).toEqual([expect.objectContaining({ code: 'OUT_OF_STOCK', available: 2 })]);
    // Right-most XFF hop (default trusted proxy hops = 1); also send X-Loomwork-Visitor-IP.
    const quoteHeaders = r.requests.find((x) => x.url.endsWith('/quote/'))!.headers;
    expect(quoteHeaders['X-Forwarded-For']).toBe('10.0.0.1');
    expect(quoteHeaders['X-Loomwork-Visitor-IP']).toBe('10.0.0.1');
    expect((await r.call('quote', 'not json')).status).toBe(400);
    expect((await r.call('quote', { lines: [{ sku: 'GC-50', quantity: 1 }], pad: 'x'.repeat(COMMERCE_BODY_LIMIT) })).status).toBe(400);
  });

  it('checks out (200), and maps 409 QUOTE_CHANGED, 422 and the demo live-mode refusal (403)', async () => {
    const lines = [{ sku: 'GC-50', quantity: 1 }];
    const ok = await routes().call('checkout', { provider: 'stripe', lines });
    expect(ok).toMatchObject({ status: 200, body: { ok: true, checkout: { redirect_url: 'https://checkout.stripe.test/c/pay_1' } } });
    const problems = [{ sku: 'GC-50', code: 'OUT_OF_STOCK', message: 'Sold out', available: 0 }];
    const changed = await routes({ checkout: { status: 409, body: { code: 'QUOTE_CHANGED', details: { problems } } } }, false).call('checkout', { provider: 'stripe', lines });
    expect(changed).toMatchObject({ status: 409, body: { code: 'QUOTE_CHANGED', problems } });
    const off = await routes({ checkout: { status: 422, body: { code: 'PROVIDER_NOT_ENABLED' } } }, false).call('checkout', { provider: 'paypal', lines });
    expect(off).toMatchObject({ status: 422, body: { code: 'PROVIDER_NOT_ENABLED' } });
    const live = routes({ testMode: false });
    expect(await live.call('checkout', { provider: 'stripe', lines })).toMatchObject({ status: 403, body: { code: 'LIVE_MODE_IN_DEMO' } });
    expect(live.requests.some((x) => x.url.endsWith('/checkout/'))).toBe(false);
  });

  it('reports order status and captures PayPal orders', async () => {
    const r = routes();
    expect((await r.call('order-status', undefined, { url: 'https://shop.example.com/api/commerce/order-status?order=ord_1&token=tok_12345678' })).body).toEqual({ ok: true, status: 'paid', test_mode: true });
    expect((await r.call('order-status', undefined, { url: 'https://shop.example.com/api/commerce/order-status?order=ord_1' })).status).toBe(400);
    expect((await r.call('paypal-capture', { order_id: 'ord_1', token: 'tok_12345678' })).body).toEqual({ ok: true, status: 'paid' });
  });
});
