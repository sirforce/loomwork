/**
 * Commerce (spec 057) in the site: catalog detection, "Shop" in the navigation and the chrome's commerce flag,
 * the /shop pages from the loader (and the content at /shop when there is no catalog), the privacy text, the
 * analytics sinks' ecommerce mapping, and the server side of the /api/commerce/* routes against a mocked API.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyticsConfig, createTracker, sinksFor } from '../src/lib/loomwork/analytics';
import { handleCheckout, handleOrderStatus, handlePaypalCapture, handleQuote, ecommerceData, CART_PRIVACY, CHECKOUT_PRIVACY } from '../src/lib/loomwork/commerce';
import { createLoader } from '../src/lib/server/loomwork/loader';
import { privacySections, publicSiteConfig, resolvePage } from '../src/lib/loomwork/site';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';
import { withCommerce, type CommerceFakeOptions } from './fixtures/commerce';

function setup(set: string, o: CommerceFakeOptions & { off?: boolean } = {}) {
  const pack = loadPack(set);
  const base = fakeApi(pack).fetch as (input: any, init?: any) => Promise<Response>;
  const fake = withCommerce(base, o.off ? { empty: true } : o);
  vi.stubGlobal('fetch', fake.fetch);
  const loader = createLoader({ apiUrl: API, readToken: TOKEN, siteUrl: 'https://shop.example.com' });
  const resolve = (path: string, demo = true, query: Record<string, string> = {}) =>
    resolvePage(path, {
      load: (p) => loader.load(p),
      shop: (p) => loader.shop(p, { demo, query }),
      getForm: async () => null,
      config: publicSiteConfig(demo ? { LOOMWORK_DEMO: 'true' } : {}),
    });
  return { pack, loader, resolve, requests: fake.requests };
}

afterEach(() => vi.unstubAllGlobals());

describe('catalog detection and navigation', () => {
  it('adds Shop and the commerce flag only when the CMS has a catalog', async () => {
    const on = await setup('harbor-table').loader.load('/');
    expect(on.chrome.commerce).toBe(true);
    expect(on.chrome.nav.filter((l) => l.href === '/shop')).toEqual([{ href: '/shop', label: 'Shop' }]);
    const off = await setup('harbor-table', { off: true }).loader.load('/');
    expect(off.chrome.commerce).toBeUndefined();
    expect(off.chrome.nav.some((l) => l.href === '/shop')).toBe(false);
  });

  it('keeps one /shop link when a landing page already sits there, and no commerce flag without a catalog', async () => {
    const off = await setup('ember-and-oak', { off: true }).loader.load('/');
    expect(off.chrome.nav.some((l) => l.href === '/shop')).toBe(true);
    expect(off.chrome.commerce).toBeUndefined();
    const on = await setup('ember-and-oak').loader.load('/');
    expect(on.chrome.commerce).toBe(true);
    expect(on.chrome.nav.filter((l) => l.href === '/shop').length).toBe(1);
    expect(on.chrome.footer.filter((l) => l.href === '/shop').length).toBe(1);
  });

  it('sends the read key in a header when probing the catalog', async () => {
    const s = setup('harbor-table');
    await s.loader.load('/');
    const probe = s.requests.find((r) => r.url.includes('/v2/commerce/products/'))!;
    expect(probe.url).not.toContain(TOKEN);
    expect(probe.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });
});

describe('/shop pages', () => {
  it('renders the listing, filtered by category, with categories from the products', async () => {
    const { resolve } = setup('harbor-table');
    const list = await resolve('/shop');
    expect(list.view).toMatchObject({ kind: 'shop', shop: 'list', demo: true });
    const html = (list.view as any).html as string;
    expect(html).toContain('href="/shop/gift-card"');
    expect(html).toContain('?category=books');
    expect((list.view as any).seo.title).toMatch(/\(Loomwork demo\)$/);
    const books = await resolve('/shop', true, { category: 'books' });
    expect((books.view as any).html).not.toContain('href="/shop/gift-card"');
    expect((books.view as any).seo.robots).toMatch(/noindex/);
  });

  it('renders a product with Product JSON-LD, and 404s for unknown and nested paths', async () => {
    const { resolve } = setup('harbor-table');
    const p = await resolve('/shop/gift-card', false);
    expect(p.view).toMatchObject({ kind: 'shop', shop: 'product', demo: false });
    const html = (p.view as any).html as string;
    expect(html).toContain('<h1>Gift card</h1>');
    expect(html).toContain('"@type":"Product"');
    expect(html).toContain('https://shop.example.com/shop/gift-card');
    expect((p.view as any).seo.title).not.toMatch(/Loomwork demo/);
    expect((await resolve('/shop/nope')).view.kind).toBe('notfound');
    expect((await resolve('/shop/gift-card/more')).view.kind).toBe('notfound');
  });

  it('serves the cart (demo flag for the controller) and the order status page, both noindex', async () => {
    const { resolve } = setup('harbor-table');
    const cart = await resolve('/shop/cart');
    expect(cart.view).toMatchObject({ kind: 'shop', shop: 'cart' });
    expect((cart.view as any).html).toContain('data-demo="true"');
    expect((cart.view as any).seo.robots).toMatch(/noindex/);
    const thanks = await resolve('/shop/thanks');
    expect(thanks.view).toMatchObject({ kind: 'shop', shop: 'thanks' });
    expect((thanks.view as any).seo.robots).toMatch(/noindex/);
  });

  it('leaves the content at /shop alone when the CMS has no catalog', async () => {
    const { resolve, pack } = setup('ember-and-oak', { off: true });
    const shop = await resolve('/shop');
    expect(shop.view.kind).toBe('page');
    const product = pack.collection_items.find((i: any) => i.collection === 'products' || /product|coffee/.test(i.collection));
    const slug = product?.versions?.[0]?.fields?.slug;
    if (slug) expect((await resolve(`/shop/${slug}`)).view.kind).not.toBe('shop');
    expect((await resolve('/shop/cart')).view.kind).toBe('notfound');
  });

  it('keeps demo buy buttons that link to /shop on the shop instead of /demo', async () => {
    const { resolve } = setup('ember-and-oak');
    const home = await resolve('/');
    const json = JSON.stringify(home.view);
    expect(json).toContain('"href":"/shop"');
    expect(json).not.toMatch(/\/demo\?action=[^"]*shop/i);
  });

  it('is not a shop page outside /shop', async () => {
    const { loader } = setup('harbor-table');
    expect(await loader.shop('/menu')).toBeNull();
    expect(await loader.shop('/shopping')).toBeNull();
  });
});

describe('privacy with a shop', () => {
  const text = (o: { commerce?: boolean; ga4?: boolean }) =>
    JSON.stringify(privacySections({ siteName: 'Harbor Table', demo: true, analytics: analyticsConfig(o.ga4 ? { GA4_MEASUREMENT_ID: 'G-ABC1234' } : {}), turnstile: false, commerce: o.commerce }));

  it('mentions the cart in local storage and payments on the provider page only with commerce', () => {
    expect(text({})).not.toContain('local storage');
    expect(text({})).toContain('stores nothing in your browser');
    const on = text({ commerce: true });
    expect(on).toContain(JSON.stringify(CART_PRIVACY).slice(1, -1));
    expect(on).toContain(JSON.stringify(CHECKOUT_PRIVACY).slice(1, -1));
    expect(on).toContain('strictly functional');
    expect(on).not.toContain('stores nothing in your browser');
    expect(on).toContain('the only thing it keeps in your browser is the shopping cart');
    expect(text({ commerce: true, ga4: true })).toContain('No local storage other than the shopping cart.');
  });
});

describe('analytics sinks map commerce events', () => {
  const item = { sku: 'GC-50', name: 'Gift card', variant: '$50', price: 5000, quantity: 2 };
  const ecommerce = ecommerceData('USD', [item], { transaction_id: 'ord_1', provider: 'stripe' });
  const all = analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123', PLAUSIBLE_DOMAIN: 'a.example.com', GA4_MEASUREMENT_ID: 'G-ABC1234', GTM_CONTAINER_ID: 'GTM-ABC123' });

  it('sends GA4 ecommerce, GTM {ecommerce} after a reset, PostHog names and Plausible revenue', () => {
    const posthog = { capture: vi.fn() };
    const win = { gtag: vi.fn(), plausible: vi.fn(), dataLayer: [] as unknown[] };
    createTracker(sinksFor(all, win, posthog))('purchase', { ecommerce });
    expect(win.gtag).toHaveBeenCalledWith('event', 'purchase', expect.objectContaining({ currency: 'USD', value: 100, transaction_id: 'ord_1', items: [expect.objectContaining({ item_id: 'GC-50', price: 50, quantity: 2 })] }));
    expect(win.dataLayer[0]).toEqual({ ecommerce: null });
    expect(win.dataLayer[1]).toMatchObject({ event: 'purchase', ecommerce: { currency: 'USD', value: 100 } });
    expect(posthog.capture).toHaveBeenCalledWith('Order Completed', expect.objectContaining({ revenue: 100, order_id: 'ord_1', products: [expect.objectContaining({ sku: 'GC-50' })] }));
    expect(win.plausible).toHaveBeenCalledWith('Purchase', expect.objectContaining({ revenue: { currency: 'USD', amount: 100 }, props: expect.objectContaining({ currency: 'USD', sku: 'GC-50' }) }));
  });

  it('passes other events through unchanged', () => {
    const win = { gtag: vi.fn(), dataLayer: [] as unknown[] };
    createTracker(sinksFor(analyticsConfig({ GA4_MEASUREMENT_ID: 'G-ABC1234', GTM_CONTAINER_ID: 'GTM-ABC123' }), win))('form_submit', { form: 'contact' });
    expect(win.gtag).toHaveBeenCalledWith('event', 'form_submit', { form: 'contact' });
    expect(win.dataLayer).toEqual([{ event: 'form_submit', form: 'contact' }]);
  });
});

describe('the /api/commerce/* routes against a mocked API', () => {
  const forward = { 'X-Forwarded-For': '203.0.113.9', 'User-Agent': 'test' };

  it('quotes: 200 with problems, 400 for a bad body', async () => {
    const s = setup('harbor-table');
    const r = await handleQuote(s.loader.commerce(forward), { lines: [{ sku: 'CB-HC', quantity: 3 }] });
    expect(r.status).toBe(200);
    expect((r.body.quote as any).problems).toEqual([expect.objectContaining({ code: 'OUT_OF_STOCK', available: 2 })]);
    const sent = s.requests.find((x) => x.url.endsWith('/v2/commerce/quote/'))!;
    expect(sent.headers['X-Forwarded-For']).toBe('203.0.113.9');
    expect((await handleQuote(s.loader.commerce(), { lines: 'x' })).status).toBe(400);
  });

  it('checks out with this site as success and cancel URL', async () => {
    const s = setup('harbor-table');
    const r = await handleCheckout(s.loader.commerce(), { provider: 'stripe', lines: [{ sku: 'GC-50', quantity: 1 }] }, { siteUrl: 'https://shop.example.com', demo: true });
    expect(r).toMatchObject({ status: 200, body: { ok: true, checkout: { redirect_url: 'https://checkout.stripe.test/c/pay_1' } } });
    const sent = s.requests.find((x) => x.url.endsWith('/v2/commerce/checkout/'))!;
    expect(sent.body.success_url).toMatch(/^https:\/\/shop\.example\.com\/shop\/thanks/);
    expect(sent.body.cancel_url).toMatch(/^https:\/\/shop\.example\.com\/shop\/cart/);
  });

  it('maps 409 QUOTE_CHANGED with problems, 422 and the demo live-mode refusal', async () => {
    const lines = [{ sku: 'GC-50', quantity: 1 }];
    const opts = { siteUrl: 'https://shop.example.com', demo: false };
    const problems = [{ sku: 'GC-50', code: 'OUT_OF_STOCK', message: 'Sold out', available: 0 }];
    const changed = setup('harbor-table', { checkout: { status: 409, body: { code: 'QUOTE_CHANGED', details: { problems } } } });
    expect(await handleCheckout(changed.loader.commerce(), { provider: 'stripe', lines }, opts)).toMatchObject({ status: 409, body: { code: 'QUOTE_CHANGED', problems } });
    const off = setup('harbor-table', { checkout: { status: 422, body: { code: 'PROVIDER_NOT_ENABLED', message: 'x' } } });
    expect(await handleCheckout(off.loader.commerce(), { provider: 'paypal', lines }, opts)).toMatchObject({ status: 422, body: { code: 'PROVIDER_NOT_ENABLED' } });
    const live = setup('harbor-table', { testMode: false });
    expect(await handleCheckout(live.loader.commerce(), { provider: 'stripe', lines }, { ...opts, demo: true })).toMatchObject({ status: 403, body: { code: 'LIVE_MODE_IN_DEMO' } });
    expect(live.requests.some((x) => x.url.endsWith('/checkout/'))).toBe(false);
    expect(await handleCheckout(live.loader.commerce(), { provider: 'bitcoin', lines }, opts)).toMatchObject({ status: 400 });
  });

  it('reports order status and captures PayPal orders', async () => {
    const s = setup('harbor-table');
    expect(await handleOrderStatus(s.loader.commerce(), 'ord_1', 'tok_12345678')).toEqual({ status: 200, body: { ok: true, status: 'paid', test_mode: true } });
    expect((await handleOrderStatus(s.loader.commerce(), 'ord_1', 'tok_wrong_123')).status).toBe(404);
    expect((await handleOrderStatus(s.loader.commerce(), null, null)).status).toBe(400);
    expect(await handlePaypalCapture(s.loader.commerce(), { order_id: 'ord_1', token: 'tok_12345678' })).toEqual({ status: 200, body: { ok: true, status: 'paid' } });
  });
});
