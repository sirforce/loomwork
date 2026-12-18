/**
 * Commerce in the Astro starter (spec 057): the header cart link, the shop pages inside the site layout, the /shop
 * fallback to CMS content without a catalog, and the /api/commerce/* routes. Uses Astro's container API; the CMS
 * client module is mocked so no API (and no key) is needed.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ demo: false, api: {} as Record<string, ReturnType<typeof vi.fn>>, forward: [] as Array<Record<string, string>> }));
vi.mock('@/lib/cms', () => ({
  get demo() {
    return state.demo;
  },
  siteUrl: 'https://shop.example',
  commerceClient: (forward: Record<string, string> = {}) => {
    state.forward.push(forward);
    return state.api;
  },
}));

import Base from '../../src/layouts/Base.astro';
import SiteHeader from '../../src/components/SiteHeader.astro';
import Shop from '../../src/components/Shop.astro';
import { buildShopPage, type ShopDeps } from '@/lib/shop-route';
import { isShopPath } from '@/lib/content-route';
import { cartShellHtml } from '@/lib/loomwork/commerce-html';
import { CommerceApiError, type ProductDetail, type Quote } from '@/lib/loomwork/commerce';
import { siteChrome } from '@/lib/loomwork/site-pages';
import { POST as quotePost } from '../../src/pages/api/commerce/quote';
import { POST as checkoutPost } from '../../src/pages/api/commerce/checkout';
import { POST as capturePost } from '../../src/pages/api/commerce/paypal-capture';
import { GET as statusGet } from '../../src/pages/api/commerce/order-status';
import { fixture } from '../fixtures';

const product: ProductDetail = {
  id: 1,
  slug: 'gift-card',
  title: 'Gift card',
  summary: 'For a dinner.',
  images: [],
  category: null,
  price_range: { min: 5000, max: 10000, currency: 'USD' },
  variants: [
    { sku: 'GC-50', title: '$50', options: { amount: '$50' }, price: 5000, compare_at_price: null, currency: 'USD', in_stock: true, image: null },
    { sku: 'GC-100', title: '$100', options: { amount: '$100' }, price: 10000, compare_at_price: null, currency: 'USD', in_stock: true, image: null },
  ],
} as unknown as ProductDetail;

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const plain = fixture('ember-and-oak').index;
const index = { ...plain, commerce: true };

describe('header cart link', () => {
  it('shows Shop and the cart with its count when the CMS has a catalog', async () => {
    const chrome = siteChrome(index, '/', false);
    expect(chrome.commerce).toBe(true);
    const html = await container.renderToString(SiteHeader, { props: { chrome } });
    expect(html).toContain('href="/shop"');
    expect(html).toContain('href="/shop/cart"');
    expect(html).toContain('data-lw-cart-count');
  });

  it('has no cart link without a catalog', async () => {
    // Ember & Oak has a CMS landing page at /shop: a /shop nav link without the flag shows no cart.
    const chrome = siteChrome(plain, '/', false);
    expect(chrome.nav.some((l) => l.href === '/shop')).toBe(true);
    expect(chrome.commerce).toBeUndefined();
    const html = await container.renderToString(SiteHeader, { props: { chrome } });
    expect(html).not.toContain('href="/shop/cart"');
    expect(html).not.toContain('data-lw-cart-count');
  });
});

const deps = (over: Partial<ShopDeps> = {}): ShopDeps => ({
  index,
  demo: true,
  siteUrl: 'https://shop.example',
  collection: async () => [],
  api: {
    products: vi.fn(async () => ({ data: [product], meta: { count: 1, previous_page: null, next_page: null } })),
    product: vi.fn(async (slug: string) => (slug === 'gift-card' ? product : null)),
  },
  ...over,
});

const renderShop = async (page: Awaited<ReturnType<typeof buildShopPage>>) => {
  if (!page || page === 'content') throw new Error('not a shop page');
  const body = await container.renderToString(Shop, { props: { html: page.html, kind: page.kind, demo: page.demo } });
  return container.renderToString(Base, { props: { seo: page.seo, chrome: page.chrome }, slots: { default: body } });
};

describe('shop pages', () => {
  it('renders a product inside the layout with JSON-LD and the demo banner', async () => {
    const html = await renderShop(await buildShopPage(['gift-card'], new URLSearchParams(), deps()));
    expect(html).toContain('<lw-shop');
    expect(html).toContain('data-kind="product"');
    expect(html).toContain('<h1>Gift card</h1>');
    expect(html).toContain('"price":"50.00"');
    expect(html).toContain('class="cart-link"');
    expect(html).toContain('is a fictional business. Nothing here is real or for sale.');
    expect(html).toMatch(/<title>[^<]*Gift card/);
  });

  it('renders the listing with the query string category and page (noindex when filtered)', async () => {
    const d = deps();
    const page = await buildShopPage([], new URLSearchParams('category=gifts&page=2'), d);
    expect(d.api.products).toHaveBeenCalledWith({ category: 'gifts', page: 2, pageSize: 12 });
    const html = await renderShop(page);
    expect(html).toContain('data-kind="list"');
    expect(html).toContain('href="/shop/gift-card"');
    expect(html).toMatch(/<meta name="robots" content="noindex/);
  });

  it('uses the product_categories collection when the CMS has one', async () => {
    const page = await buildShopPage([], new URLSearchParams(), deps({ collection: async () => [{ fields: { slug: 'cookware', title: 'Cookware' } }] as never }));
    expect(page && page !== 'content' && page.html).toContain('Cookware');
  });

  it('renders the cart and thanks shells, noindex, with the demo flag for the controller', async () => {
    const cart = await renderShop(await buildShopPage(['cart'], new URLSearchParams(), deps()));
    expect(cart).toContain('data-lw-cart');
    expect(cart).toContain('data-demo="true"');
    expect(cart).toMatch(/<meta name="robots" content="noindex/);
    const thanks = await renderShop(await buildShopPage(['thanks'], new URLSearchParams(), deps({ demo: false })));
    expect(thanks).toContain('data-lw-thanks');
    expect(thanks).toMatch(/<meta name="robots" content="noindex/);
    expect(cartShellHtml(false)).toContain('data-demo="false"');
  });

  it('404s unknown products and deeper paths', async () => {
    expect(await buildShopPage(['nope'], new URLSearchParams(), deps())).toBeNull();
    expect(await buildShopPage(['gift-card', 'x'], new URLSearchParams(), deps())).toBeNull();
  });

  it('falls back to the CMS content at /shop without a catalog', async () => {
    const d = deps({ index: plain });
    expect(await buildShopPage([], new URLSearchParams(), d)).toBe('content');
    expect(await buildShopPage(['cast-iron'], new URLSearchParams(), d)).toBe('content');
    expect(d.api.products).not.toHaveBeenCalled();
  });

  it('keeps /shop out of the catch-all prerender list', () => {
    expect(isShopPath('/shop')).toBe(true);
    expect(isShopPath('/shop/cast-iron')).toBe(true);
    expect(isShopPath('/shopping')).toBe(false);
    expect(isShopPath('/fr/shop')).toBe(false);
  });
});

// =============================================================================
// /api/commerce/* routes
// =============================================================================

const quote = (over: Partial<Quote> = {}): Quote =>
  ({ currency: 'USD', lines: [{ sku: 'GC-50', quantity: 1, unit_price: 5000, line_total: 5000, title: 'Gift card', variant_title: '$50' }], problems: [], subtotal: 5000, test_mode: true, providers: ['stripe'], ...over }) as unknown as Quote;

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://shop.example/api/commerce/x', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

// The route handlers only read `request` and `url` from the context.
const ctx = (request: Request) => ({ request, url: new URL(request.url) }) as never;

describe('commerce routes', () => {
  beforeEach(() => {
    state.demo = false;
    state.forward = [];
    state.api = { quote: vi.fn(), checkout: vi.fn(), capturePaypal: vi.fn(), orderStatus: vi.fn() };
  });

  it('quote: 200 with the quote, never cached, forwarding the visitor', async () => {
    state.api.quote!.mockResolvedValueOnce(quote());
    const res = await quotePost(ctx(post({ lines: [{ sku: 'GC-50', quantity: 1 }] }, { 'x-forwarded-for': '203.0.113.9', 'user-agent': 'test' })));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ ok: true, quote: { subtotal: 5000 } });
    expect(state.api.quote).toHaveBeenCalledWith([{ sku: 'GC-50', quantity: 1 }]);
    expect(state.forward[0]).toEqual({
      'X-Loomwork-Visitor-IP': '203.0.113.9',
      'X-Forwarded-For': '203.0.113.9',
      'User-Agent': 'test',
      'X-Loomwork-Visitor-User-Agent': 'test',
    });
  });

  it('quote: 400 for a bad or oversized body', async () => {
    expect((await quotePost(ctx(post('not json')))).status).toBe(400);
    expect((await quotePost(ctx(post({ lines: [{ sku: 'GC-50', quantity: 1 }] }, { 'content-length': '50000' })))).status).toBe(400);
    expect(state.api.quote).not.toHaveBeenCalled();
  });

  it('checkout: 200 with the session, success and cancel URLs on this site', async () => {
    state.api.checkout!.mockResolvedValueOnce({ order_id: 'ord_1', token: 'tok_12345678', provider: 'stripe', redirect_url: 'https://checkout.stripe.com/c/pay/x' });
    const res = await checkoutPost(ctx(post({ provider: 'stripe', lines: [{ sku: 'GC-50', quantity: 1 }] })));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, checkout: { redirect_url: 'https://checkout.stripe.com/c/pay/x' } });
    const req = state.api.checkout!.mock.calls[0]![0] as Record<string, string>;
    expect(req.success_url.startsWith('https://shop.example/shop/thanks')).toBe(true);
    expect(req.cancel_url.startsWith('https://shop.example/shop/cart')).toBe(true);
  });

  it('checkout: 409 QUOTE_CHANGED with the problems', async () => {
    const problems = [{ sku: 'CB-HC', code: 'OUT_OF_STOCK', available: 2 }];
    state.api.checkout!.mockRejectedValueOnce(new CommerceApiError(409, 'QUOTE_CHANGED', 'changed', { code: 'QUOTE_CHANGED', details: { problems } }));
    const res = await checkoutPost(ctx(post({ provider: 'stripe', lines: [{ sku: 'CB-HC', quantity: 3 }] })));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, code: 'QUOTE_CHANGED', problems });
  });

  it('checkout: 403 LIVE_MODE_IN_DEMO on a demo site when the CMS is not in test mode', async () => {
    state.demo = true;
    state.api.quote!.mockResolvedValueOnce(quote({ test_mode: false }));
    const res = await checkoutPost(ctx(post({ provider: 'stripe', lines: [{ sku: 'GC-50', quantity: 1 }] })));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false, code: 'LIVE_MODE_IN_DEMO' });
    expect(state.api.checkout).not.toHaveBeenCalled();
  });

  it('checkout: 400 for an unknown provider', async () => {
    expect((await checkoutPost(ctx(post({ provider: 'bitcoin', lines: [{ sku: 'GC-50', quantity: 1 }] })))).status).toBe(400);
  });

  it('paypal capture and order status', async () => {
    state.api.capturePaypal!.mockResolvedValueOnce({ status: 'paid' });
    const cap = await capturePost(ctx(post({ order_id: 'ord_1', token: 'tok_12345678' })));
    expect(await cap.json()).toEqual({ ok: true, status: 'paid' });
    state.api.orderStatus!.mockResolvedValueOnce({ status: 'paid', test_mode: true });
    const res = await statusGet(ctx(new Request('https://shop.example/api/commerce/order-status?order=ord_1&token=tok_12345678')));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, status: 'paid', test_mode: true });
    expect(state.api.orderStatus).toHaveBeenCalledWith('ord_1', 'tok_12345678');
    expect((await statusGet(ctx(new Request('https://shop.example/api/commerce/order-status?order=ord_1')))).status).toBe(400);
  });
});
