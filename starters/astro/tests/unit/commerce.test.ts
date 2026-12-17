/**
 * Commerce (spec 057), shared core: money, the variant picker, the cart, quote problems, the site's commerce routes
 * (proxying and error mapping), the demo safety rule, JSON-LD, analytics mapping and the cart/product markup.
 * The same file runs in every JavaScript starter.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  availabilityLabel,
  canCheckout,
  cartCount,
  cartReducer,
  checkoutUrls,
  checkoutView,
  commerceApi,
  commerceCspSources,
  commerceEnabled,
  DEMO_STORE_NOTICE,
  ecommerceData,
  emptyCart,
  findVariant,
  formatMoney,
  formatPriceRange,
  handleCheckout,
  handleOrderStatus,
  handlePaypalCapture,
  handleQuote,
  initialSelection,
  itemFromVariant,
  jsonLdText,
  mapCommerceEvent,
  mapCommerceError,
  optionAxes,
  optionStates,
  parseCart,
  pollOrderStatus,
  problemMessage,
  productJsonLd,
  imageObjectLd,
  selectOption,
  serializeCart,
  toMajorString,
  validLines,
  amazonPayButtonOptions,
  amazonPayScriptUrl,
  paypalSdkUrl,
  CommerceApiError,
  type ProductDetail,
  type ProductVariant,
  type Quote,
} from '../../src/lib/loomwork/commerce';
import { cartHtml, productPageHtml, shopListHtml, thanksHtml } from '../../src/lib/loomwork/commerce-html';
import { cartStore } from '../../src/lib/loomwork/commerce-dom';

const v = (sku: string, options: Record<string, string>, extra: Partial<ProductVariant> = {}): ProductVariant => ({
  sku,
  title: Object.values(options).join(' / '),
  options,
  price: 1800,
  compare_at_price: null,
  currency: 'USD',
  in_stock: true,
  stock: 40,
  image: null,
  ...extra,
});

const variants = [
  v('GUJI-340-WB', { size: '340 g', grind: 'Whole bean' }),
  v('GUJI-340-GR', { size: '340 g', grind: 'Ground' }, { in_stock: false, stock: 0 }),
  v('GUJI-1K-WB', { size: '1 kg', grind: 'Whole bean' }, { price: 5200, compare_at_price: 5800, stock: 3 }),
];

const product: ProductDetail = {
  id: 12,
  slug: 'ethiopia-guji',
  title: 'Ethiopia Guji',
  summary: 'Peach and jasmine.',
  images: [{ url: 'https://media.example/guji.jpg', alt: 'A bag of coffee' }, { url: 'https://media.example/guji-2.jpg', alt: '' }],
  category: { slug: 'single-origin', title: 'Single origin' },
  price_range: { min: 1800, max: 5200, currency: 'USD' },
  variants,
  description: '<p>Washed.</p>',
  related: [{ slug: 'kenya-aa', title: 'Kenya AA', images: [], price_range: { min: 2000, max: 2000, currency: 'USD' } }],
};

const quote = (extra: Partial<Quote> = {}): Quote => ({
  currency: 'USD',
  subtotal: 3600,
  lines: [{ sku: 'GUJI-340-WB', quantity: 2, unit_price: 1800, total: 3600, title: 'Ethiopia Guji', variant_title: '340 g / Whole bean', image: null, product_slug: 'ethiopia-guji' }],
  problems: [],
  providers: ['stripe', 'paypal', 'shopify', 'amazon_pay'],
  test_mode: true,
  ...extra,
});

describe('money', () => {
  it('formats minor units with Intl', () => {
    expect(formatMoney(1850, 'USD')).toBe('$18.50');
    expect(formatMoney(500, 'JPY')).toBe('¥500');
    expect(formatMoney(1850, 'EUR', 'de')).toMatch(/18,50\s€/);
    expect(toMajorString(1800, 'USD')).toBe('18.00');
    expect(toMajorString(500, 'JPY')).toBe('500');
  });
  it('formats ranges', () => {
    expect(formatPriceRange({ min: 1800, max: 5200, currency: 'USD' })).toBe('$18.00 to $52.00');
    expect(formatPriceRange({ min: 1800, max: 1800, currency: 'USD' })).toBe('$18.00');
  });
});

describe('variant picker', () => {
  it('lists option axes in order', () => {
    expect(optionAxes(variants)).toEqual([
      { name: 'size', values: ['340 g', '1 kg'] },
      { name: 'grind', values: ['Whole bean', 'Ground'] },
    ]);
  });
  it('maps options to a variant and starts on a SKU or the first in stock', () => {
    expect(findVariant(variants, { size: '1 kg', grind: 'Whole bean' })?.sku).toBe('GUJI-1K-WB');
    expect(findVariant(variants, { size: '1 kg', grind: 'Ground' })).toBeNull();
    expect(initialSelection(variants)).toEqual({ size: '340 g', grind: 'Whole bean' });
    expect(initialSelection(variants, 'GUJI-1K-WB')).toEqual({ size: '1 kg', grind: 'Whole bean' });
    expect(initialSelection([{ ...variants[1]! }])).toEqual({ size: '340 g', grind: 'Ground' });
  });
  it('switches to the closest existing variant', () => {
    const s = selectOption(variants, { size: '340 g', grind: 'Ground' }, 'size', '1 kg');
    expect(s).toEqual({ size: '1 kg', grind: 'Whole bean' });
    expect(selectOption(variants, { size: '340 g', grind: 'Whole bean' }, 'grind', 'Ground')).toEqual({ size: '340 g', grind: 'Ground' });
  });
  it('marks values available, sold out or unavailable', () => {
    expect(optionStates(variants, { size: '340 g', grind: 'Whole bean' }, 'grind')).toEqual({ 'Whole bean': 'available', Ground: 'sold_out' });
    expect(optionStates(variants, { size: '1 kg', grind: 'Whole bean' }, 'grind')).toEqual({ 'Whole bean': 'available', Ground: 'unavailable' });
  });
  it('labels availability', () => {
    expect(availabilityLabel(variants[0]!)).toBe('In stock');
    expect(availabilityLabel(variants[1]!)).toBe('Sold out');
    expect(availabilityLabel(variants[2]!)).toBe('Only 3 left');
  });
});

describe('cart', () => {
  it('adds, merges, sets, removes and clears', () => {
    let c = cartReducer(emptyCart(), { type: 'add', sku: 'A-1', quantity: 2 });
    c = cartReducer(c, { type: 'add', sku: 'A-1' });
    c = cartReducer(c, { type: 'add', sku: 'B-2', quantity: 1 });
    expect(c.lines).toEqual([
      { sku: 'A-1', quantity: 3 },
      { sku: 'B-2', quantity: 1 },
    ]);
    expect(cartCount(c)).toBe(4);
    c = cartReducer(c, { type: 'set', sku: 'A-1', quantity: 150 });
    expect(c.lines[0]!.quantity).toBe(99);
    c = cartReducer(c, { type: 'set', sku: 'B-2', quantity: 0 });
    expect(c.lines.map((l) => l.sku)).toEqual(['A-1']);
    c = cartReducer(c, { type: 'remove', sku: 'A-1' });
    expect(c.lines).toEqual([]);
    expect(cartReducer({ lines: [{ sku: 'A', quantity: 1 }] }, { type: 'clear' }).lines).toEqual([]);
  });
  it('ignores bad input', () => {
    expect(cartReducer(emptyCart(), { type: 'add', sku: '<script>', quantity: 1 }).lines).toEqual([]);
    expect(cartReducer(emptyCart(), { type: 'add', sku: 'A', quantity: -3 }).lines).toEqual([]);
  });
  it('round-trips through storage and survives garbage', () => {
    const c = cartReducer(emptyCart(), { type: 'add', sku: 'A-1', quantity: 2 });
    expect(parseCart(serializeCart(c))).toEqual(c);
    expect(parseCart('{nope')).toEqual(emptyCart());
    expect(parseCart(JSON.stringify({ lines: [{ sku: 'A', quantity: 'x' }, { sku: 'B', quantity: 1 }] })).lines).toEqual([{ sku: 'B', quantity: 1 }]);
  });
  it('validates request lines', () => {
    expect(validLines([{ sku: 'A', quantity: 1 }])).toEqual([{ sku: 'A', quantity: 1 }]);
    expect(validLines([])).toBeNull();
    expect(validLines([{ sku: 'A', quantity: 0 }])).toBeNull();
    expect(validLines([{ sku: 'A', quantity: 1.5 }])).toBeNull();
    expect(validLines('x')).toBeNull();
  });
  it('keeps the cart in storage and notifies subscribers', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, val: string) => void data.set(k, val), removeItem: (k: string) => void data.delete(k) };
    const target = new EventTarget();
    const store = cartStore(storage, target);
    const seen: number[] = [];
    const off = store.subscribe((c) => seen.push(cartCount(c)));
    store.dispatch({ type: 'add', sku: 'A-1', quantity: 2 });
    expect(JSON.parse(data.get('loomwork_cart')!)).toEqual({ v: 1, lines: [{ sku: 'A-1', quantity: 2 }] });
    store.dispatch({ type: 'clear' });
    expect(data.has('loomwork_cart')).toBe(false);
    off();
    store.dispatch({ type: 'add', sku: 'B' });
    expect(seen).toEqual([2, 0]);
  });
});

describe('quote problems', () => {
  it('explains each problem', () => {
    expect(problemMessage({ sku: 'A', code: 'OUT_OF_STOCK', available: 3 })).toBe('Only 3 left. Lower the quantity to 3 to continue.');
    expect(problemMessage({ sku: 'A', code: 'OUT_OF_STOCK', available: 0 })).toMatch(/Out of stock/);
    expect(problemMessage({ sku: 'A', code: 'UNKNOWN_SKU' })).toMatch(/no longer available/);
    expect(problemMessage({ sku: 'A', code: 'ARCHIVED' })).toMatch(/no longer sold/);
    expect(problemMessage({ sku: 'A', code: 'QUANTITY', available: 5 })).toBe('You can buy up to 5 of this item.');
    expect(problemMessage({ sku: 'A', code: 'MIXED_CURRENCY' })).toMatch(/different currencies/);
  });
  it('shows problems in the cart and hides checkout until they are fixed', () => {
    const q = quote({ problems: [{ sku: 'GUJI-340-WB', code: 'OUT_OF_STOCK', available: 1 }, { sku: 'GONE-1', code: 'UNKNOWN_SKU' }] });
    expect(canCheckout(q)).toBe(false);
    const html = cartHtml({ status: 'ready', quote: q, demo: false });
    expect(html).toContain('Only 1 left. Lower the quantity to 1 to continue.');
    expect(html).toContain('GONE-1: This item is no longer available');
    expect(html).toContain('data-lw-remove="GONE-1"');
    expect(html).not.toContain('data-lw-provider=');
    expect(html).toContain('$36.00');
  });
});

describe('demo safety rule', () => {
  it('shows the notice, test instructions and buttons in test mode', () => {
    const view = checkoutView(quote(), true);
    expect(view.demoNotice).toBe(true);
    expect(view.providers).toEqual(['stripe', 'paypal', 'shopify', 'amazon_pay']);
    expect(view.instructions.join(' ')).toContain('4242 4242 4242 4242');
    const html = cartHtml({ status: 'ready', quote: quote(), demo: true });
    expect(html).toContain(DEMO_STORE_NOTICE);
    expect(html).toContain('data-lw-provider="stripe"');
    expect(html).toContain('sandbox buyer account');
  });
  it('renders no checkout buttons on a demo site when the CMS is not in test mode', () => {
    const view = checkoutView(quote({ test_mode: false }), true);
    expect(view.providers).toEqual([]);
    expect(view.blocked).toMatch(/not in test mode/);
    const html = cartHtml({ status: 'ready', quote: quote({ test_mode: false }), demo: true });
    expect(html).toContain(DEMO_STORE_NOTICE);
    expect(html).not.toContain('data-lw-provider=');
  });
  it('shows buttons for live mode on a real site, with no demo notice', () => {
    const html = cartHtml({ status: 'ready', quote: quote({ test_mode: false, providers: ['stripe'] }), demo: false });
    expect(html).toContain('data-lw-provider="stripe"');
    expect(html).not.toContain('data-lw-provider="paypal"');
    expect(html).not.toContain(DEMO_STORE_NOTICE);
  });
});

function fakeFetch(handler: (url: string, init: RequestInit) => { status: number; body: unknown }) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const r = handler(String(url), init ?? {});
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe('commerce API helper', () => {
  it('calls the contract paths with the key in the Authorization header', async () => {
    const f = fakeFetch((url) => {
      if (url.includes('/products/?')) return { status: 200, body: { data: [product], meta: { count: 1, previous_page: null, next_page: null } } };
      if (url.includes('/products/ethiopia-guji/')) return { status: 200, body: { data: product } };
      if (url.endsWith('/quote/')) return { status: 200, body: { data: quote() } };
      if (url.includes('/orders/')) return { status: 200, body: { data: { status: 'paid', test_mode: true } } };
      return { status: 404, body: { code: 'NOT_FOUND' } };
    });
    const api = commerceApi({ apiUrl: 'https://cms.example/', token: 'cms_read_0123456789abcdef0123456789abcdef', fetch: f });
    const list = await api.products({ category: 'single-origin', page: 2, pageSize: 12 });
    expect(list.data[0]!.slug).toBe('ethiopia-guji');
    expect(String(f.mock.calls[0]![0])).toBe('https://cms.example/v2/commerce/products/?category=single-origin&page=2&page_size=12');
    expect((f.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer cms_read_0123456789abcdef0123456789abcdef' });
    expect(await api.product('ethiopia-guji')).toMatchObject({ title: 'Ethiopia Guji' });
    expect(await api.product('nope')).toBeNull();
    expect((await api.quote([{ sku: 'A', quantity: 1 }])).subtotal).toBe(3600);
    expect(String(f.mock.calls[3]![0])).toBe('https://cms.example/v2/commerce/quote/');
    expect(JSON.parse(String((f.mock.calls[3]![1] as RequestInit).body))).toEqual({ lines: [{ sku: 'A', quantity: 1 }] });
    expect(await api.orderStatus('ord_1', 'tok_12345678')).toEqual({ status: 'paid', test_mode: true });
    expect(String(f.mock.calls[4]![0])).toBe('https://cms.example/v2/commerce/orders/ord_1/status/?token=tok_12345678');
    for (const call of f.mock.calls) expect(String(call[0])).not.toContain('cms_read_');
  });
  it('detects whether the CMS has a catalog', async () => {
    expect(await commerceEnabled({ products: async () => ({ data: [product], meta: { count: 1, previous_page: null, next_page: null } }) })).toBe(true);
    expect(await commerceEnabled({ products: async () => ({ data: [], meta: { count: 0, previous_page: null, next_page: null } }) })).toBe(false);
    expect(await commerceEnabled({ products: async () => Promise.reject(new CommerceApiError(404, 'NOT_FOUND', 'x', null)) })).toBe(false);
  });
});

describe('site routes', () => {
  const okApi = () => ({
    quote: vi.fn(async () => quote()),
    checkout: vi.fn(async () => ({ order_id: 'ord_1', token: 'tok_12345678', provider: 'stripe' as const, redirect_url: 'https://checkout.stripe.com/c/pay/cs_test_1' })),
    capturePaypal: vi.fn(async () => ({ status: 'paid' })),
    orderStatus: vi.fn(async () => ({ status: 'pending' as const, test_mode: true })),
  });

  it('quotes valid carts and rejects bad ones', async () => {
    const api = okApi();
    expect(await handleQuote(api, { lines: [{ sku: 'A', quantity: 2 }] })).toMatchObject({ status: 200, body: { ok: true, quote: { subtotal: 3600 } } });
    expect(api.quote).toHaveBeenCalledWith([{ sku: 'A', quantity: 2 }]);
    expect((await handleQuote(api, { lines: [] })).body).toMatchObject({ ok: true, quote: { lines: [], subtotal: 0 } });
    expect((await handleQuote(api, { lines: [{ sku: 'A', quantity: 0 }] })).status).toBe(400);
    expect((await handleQuote(api, null)).status).toBe(400);
  });

  it('starts checkout with the site’s own success and cancel URLs', async () => {
    const api = okApi();
    const r = await handleCheckout(api, { provider: 'stripe', lines: [{ sku: 'A', quantity: 1 }], email: 'a@b.example', success_url: 'https://evil.example' }, { siteUrl: 'https://shop.example/', demo: false });
    expect(r).toMatchObject({ status: 200, body: { ok: true, checkout: { order_id: 'ord_1', redirect_url: 'https://checkout.stripe.com/c/pay/cs_test_1' } } });
    expect(api.checkout).toHaveBeenCalledWith({
      provider: 'stripe',
      lines: [{ sku: 'A', quantity: 1 }],
      success_url: 'https://shop.example/shop/thanks?order={ORDER_ID}&token={TOKEN}',
      cancel_url: 'https://shop.example/shop/cart',
      email: 'a@b.example',
    });
    expect(api.quote).not.toHaveBeenCalled();
    expect(checkoutUrls('https://x.example')).toEqual({ success_url: 'https://x.example/shop/thanks?order={ORDER_ID}&token={TOKEN}', cancel_url: 'https://x.example/shop/cart' });
  });

  it('rejects unknown providers and refuses live mode on demo sites', async () => {
    const api = okApi();
    expect((await handleCheckout(api, { provider: 'bitcoin', lines: [{ sku: 'A', quantity: 1 }] }, { siteUrl: 'https://s.example', demo: false })).status).toBe(400);
    api.quote.mockResolvedValueOnce(quote({ test_mode: false }));
    const r = await handleCheckout(api, { provider: 'stripe', lines: [{ sku: 'A', quantity: 1 }] }, { siteUrl: 'https://s.example', demo: true });
    expect(r).toMatchObject({ status: 403, body: { code: 'LIVE_MODE_IN_DEMO' } });
    expect(api.checkout).not.toHaveBeenCalled();
    expect((await handleCheckout(api, { provider: 'stripe', lines: [{ sku: 'A', quantity: 1 }] }, { siteUrl: 'https://s.example', demo: true })).status).toBe(200);
  });

  it('passes PayPal and Amazon Pay sessions through', async () => {
    const api = okApi();
    api.checkout.mockResolvedValueOnce({ order_id: 'ord_2', token: 'tok_12345678', provider: 'paypal', redirect_url: null, paypal_order_id: 'PP-1', client_id: 'sb-client' } as never);
    expect((await handleCheckout(api, { provider: 'paypal', lines: [{ sku: 'A', quantity: 1 }] }, { siteUrl: 'https://s.example', demo: false })).body).toMatchObject({
      checkout: { paypal_order_id: 'PP-1', client_id: 'sb-client', redirect_url: null },
    });
  });

  it('maps API errors', async () => {
    const fail = (status: number, body: unknown) => {
      const api = okApi();
      api.checkout.mockRejectedValueOnce(new CommerceApiError(status, (body as { code?: string }).code, 'x', body));
      return handleCheckout(api, { provider: 'stripe', lines: [{ sku: 'A', quantity: 1 }] }, { siteUrl: 'https://s.example', demo: false });
    };
    const changed = await fail(409, { code: 'QUOTE_CHANGED', details: { problems: [{ sku: 'A', code: 'OUT_OF_STOCK', available: 0 }] } });
    expect(changed).toMatchObject({ status: 409, body: { code: 'QUOTE_CHANGED', problems: [{ sku: 'A', code: 'OUT_OF_STOCK' }] } });
    expect(await fail(422, { code: 'PROVIDER_NOT_ENABLED' })).toMatchObject({ status: 422, body: { code: 'PROVIDER_NOT_ENABLED' } });
    expect(await fail(502, { code: 'PROVIDER_ERROR', message: 'Stripe is unavailable.' })).toMatchObject({ status: 502, body: { code: 'PROVIDER_ERROR', message: 'Stripe is unavailable.' } });
    expect(await fail(429, { code: 'RATE_LIMITED' })).toMatchObject({ status: 429, body: { code: 'RATE_LIMITED' } });
    expect(await fail(500, {})).toMatchObject({ status: 502, body: { code: 'UNAVAILABLE' } });
    expect(mapCommerceError(new Error('boom')).status).toBe(502);
  });

  it('refuses redirects to non-https URLs', async () => {
    const api = okApi();
    api.checkout.mockResolvedValueOnce({ order_id: 'o', token: 'tok_12345678', provider: 'stripe', redirect_url: 'javascript:alert(1)' } as never);
    expect((await handleCheckout(api, { provider: 'stripe', lines: [{ sku: 'A', quantity: 1 }] }, { siteUrl: 'https://s.example', demo: false })).status).toBe(502);
  });

  it('captures PayPal orders and reads order status', async () => {
    const api = okApi();
    expect(await handlePaypalCapture(api, { order_id: 'ord_2', token: 'tok_12345678' })).toEqual({ status: 200, body: { ok: true, status: 'paid' } });
    expect(api.capturePaypal).toHaveBeenCalledWith({ order_id: 'ord_2', token: 'tok_12345678' });
    expect((await handlePaypalCapture(api, { order_id: '../x', token: 'tok_12345678' })).status).toBe(400);
    expect(await handleOrderStatus(api, 'ord_1', 'tok_12345678')).toEqual({ status: 200, body: { ok: true, status: 'pending', test_mode: true } });
    expect((await handleOrderStatus(api, 'ord_1', null)).status).toBe(400);
    api.orderStatus.mockRejectedValueOnce(new CommerceApiError(404, 'NOT_FOUND', 'x', {}));
    expect((await handleOrderStatus(api, 'ord_1', 'tok_12345678')).status).toBe(404);
  });
});

describe('order status polling', () => {
  it('polls until paid', async () => {
    const statuses = ['pending', 'pending', 'paid'] as const;
    let i = 0;
    const sleep = vi.fn(async () => {});
    expect(await pollOrderStatus(async () => ({ status: statuses[i++]! }), { sleep, intervalMs: 10, timeoutMs: 1000 })).toBe('paid');
    expect(sleep).toHaveBeenCalledTimes(2);
  });
  it('times out and stops on fatal errors', async () => {
    let t = 0;
    expect(await pollOrderStatus(async () => ({ status: 'pending' }), { sleep: async () => void (t += 1000), now: () => t, intervalMs: 1000, timeoutMs: 3000 })).toBe('timeout');
    expect(await pollOrderStatus(async () => ({ fatal: true }), { sleep: async () => {} })).toBe('error');
    expect(thanksHtml('paid')).toContain('your order is confirmed');
    expect(thanksHtml('failed')).toContain('/shop/cart');
  });
});

describe('JSON-LD', () => {
  it('describes a Product with one Offer per variant', () => {
    const ld = productJsonLd(product, { url: 'https://shop.example/shop/ethiopia-guji' });
    expect(ld).toMatchObject({ '@type': 'Product', name: 'Ethiopia Guji', category: 'Single origin', image: ['https://media.example/guji.jpg', 'https://media.example/guji-2.jpg'] });
    expect(ld.offers).toEqual([
      { '@type': 'Offer', sku: 'GUJI-340-WB', name: '340 g / Whole bean', price: '18.00', priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: 'https://shop.example/shop/ethiopia-guji?sku=GUJI-340-WB' },
      { '@type': 'Offer', sku: 'GUJI-340-GR', name: '340 g / Ground', price: '18.00', priceCurrency: 'USD', availability: 'https://schema.org/OutOfStock', url: 'https://shop.example/shop/ethiopia-guji?sku=GUJI-340-GR' },
      { '@type': 'Offer', sku: 'GUJI-1K-WB', name: '1 kg / Whole bean', price: '52.00', priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: 'https://shop.example/shop/ethiopia-guji?sku=GUJI-1K-WB' },
    ]);
    expect(productJsonLd(product, { url: 'https://s.example/p', demo: true }).description).toMatch(/not for sale/);
    expect(jsonLdText({ a: '</script>' })).not.toContain('</script>');
  });

  it('gives credited product images as schema.org ImageObjects (spec 063) and the others as URLs', () => {
    const credited: ProductDetail = {
      ...product,
      images: [
        {
          url: 'https://media.example/guji.jpg',
          alt: 'A bag of coffee',
          width: 1600,
          height: 1067,
          credit: 'Photo: Ana Ruiz',
          creator: 'Ana Ruiz',
          creator_url: 'https://ana.example',
          license: 'CC BY 4.0',
          license_url: 'https://creativecommons.org/licenses/by/4.0/',
          acquire_license_page: 'https://ana.example/licensing',
        },
        { url: 'https://media.example/guji-2.jpg', alt: '', credit: 'Loomwork', creator: 'Loomwork' },
        { url: 'https://media.example/guji-3.jpg', alt: 'Beans' },
      ],
      variants: [v('GUJI-340-WB', { size: '340 g' }, { image: 'https://media.example/guji.jpg' }), v('GUJI-1K-WB', { size: '1 kg' }, { image: 'https://media.example/guji-1k.jpg' })],
    };
    expect(productJsonLd(credited, { url: 'https://shop.example/shop/ethiopia-guji' }).image).toEqual([
      {
        '@type': 'ImageObject',
        contentUrl: 'https://media.example/guji.jpg',
        url: 'https://media.example/guji.jpg',
        width: 1600,
        height: 1067,
        caption: 'A bag of coffee',
        creditText: 'Photo: Ana Ruiz',
        creator: { '@type': 'Person', name: 'Ana Ruiz', url: 'https://ana.example' },
        license: 'https://creativecommons.org/licenses/by/4.0/',
        acquireLicensePage: 'https://ana.example/licensing',
      },
      {
        '@type': 'ImageObject',
        contentUrl: 'https://media.example/guji-2.jpg',
        url: 'https://media.example/guji-2.jpg',
        creditText: 'Loomwork',
        creator: { '@type': 'Organization', name: 'Loomwork' },
      },
      'https://media.example/guji-3.jpg',
      'https://media.example/guji-1k.jpg',
    ]);
    // without credits or size, an image stays a plain URL
    expect(imageObjectLd({ url: 'https://media.example/a.jpg', alt: 'A' })).toBe('https://media.example/a.jpg');
    expect(imageObjectLd({ url: 'https://media.example/a.jpg', alt: 'A', credit: '  ', creator: null })).toBe('https://media.example/a.jpg');
    expect(imageObjectLd({ url: 'https://media.example/a.jpg', width: 800 })).toEqual({ '@type': 'ImageObject', contentUrl: 'https://media.example/a.jpg', url: 'https://media.example/a.jpg', width: 800 });
    expect(productJsonLd(product, { url: 'https://s.example/p' }).image).toEqual(['https://media.example/guji.jpg', 'https://media.example/guji-2.jpg']);
  });
});

describe('analytics mapping', () => {
  const data = ecommerceData('USD', [itemFromVariant(product, variants[2]!, 2)], { transaction_id: 'ord_1' });
  it('maps to GA4 ecommerce events', () => {
    expect(mapCommerceEvent('ga4', 'purchase', { ecommerce: data })).toEqual({
      name: 'purchase',
      props: { currency: 'USD', value: 104, transaction_id: 'ord_1', items: [{ item_id: 'GUJI-1K-WB', item_name: 'Ethiopia Guji', item_variant: '1 kg / Whole bean', item_category: 'Single origin', price: 52, quantity: 2 }] },
    });
    expect(mapCommerceEvent('gtm', 'add_to_cart', { ecommerce: data })?.props).toMatchObject({ ecommerce: { currency: 'USD', value: 104 } });
  });
  it('maps to PostHog and Plausible equivalents', () => {
    expect(mapCommerceEvent('posthog', 'add_to_cart', { ecommerce: data })).toMatchObject({ name: 'Product Added', props: { currency: 'USD', value: 104, products: [{ sku: 'GUJI-1K-WB', price: 52, quantity: 2 }] } });
    expect(mapCommerceEvent('posthog', 'purchase', { ecommerce: data })?.props).toMatchObject({ revenue: 104, order_id: 'ord_1' });
    expect(mapCommerceEvent('plausible', 'purchase', { ecommerce: data })).toEqual({ name: 'Purchase', props: { currency: 'USD', items: 2, sku: 'GUJI-1K-WB', product: 'Ethiopia Guji' }, revenue: { currency: 'USD', amount: 104 } });
    expect(mapCommerceEvent('plausible', 'view_cart', { ecommerce: data })?.name).toBe('View Cart');
  });
  it('leaves other events alone', () => {
    expect(mapCommerceEvent('ga4', 'form_submitted', { form: 'contact' })).toBeNull();
    expect(mapCommerceEvent('ga4', 'purchase', {})).toBeNull();
  });
});

describe('markup', () => {
  it('renders the product page with the picker, prices, add to cart and JSON-LD', () => {
    const html = productPageHtml(product, { url: 'https://shop.example/shop/ethiopia-guji', demo: true });
    expect(html).toContain('<h1>Ethiopia Guji</h1>');
    expect(html).toContain('data-lw-option="size"');
    expect(html).toContain('value="1 kg"');
    expect(html).toContain('data-state="sold_out"');
    expect(html).toContain('$18.00');
    expect(html).toContain('Add to cart');
    expect(html).toContain('Fictitious, for demonstration only');
    expect(html).toContain('application/ld+json');
    expect(html).toContain('"@type":"Offer"');
    expect(html).toContain('href="/shop/kenya-aa"');
    expect(productPageHtml(product, { url: 'x', sku: 'GUJI-1K-WB' })).toContain('$58.00');
  });
  it('opens the product images in the lightbox, browsing all of them', () => {
    const html = productPageHtml(product, { url: 'x' });
    expect(html).toContain(
      '<a class="lw-lightbox-link" href="https://media.example/guji.jpg" data-lightbox aria-label="Enlarge image: A bag of coffee" data-lightbox-group="product-ethiopia-guji"><img src="https://media.example/guji.jpg" alt="A bag of coffee"'
    );
    expect(html).toContain('<a hidden href="https://media.example/guji.jpg" data-lightbox data-lightbox-group="product-ethiopia-guji" data-lightbox-caption="A bag of coffee"></a>');
    expect(html).toContain('<a hidden href="https://media.example/guji-2.jpg" data-lightbox data-lightbox-group="product-ethiopia-guji" data-lightbox-caption="Ethiopia Guji"></a>');
    // the thumbnails stay buttons that switch the main image
    expect(html).toContain('data-lw-thumb="https://media.example/guji-2.jpg"');
  });
  it('renders the listing with a category filter and pagination', () => {
    const html = shopListHtml({ products: [product], meta: { count: 30, previous_page: 1, next_page: 3 }, page: 2, categories: [product.category!], category: 'single-origin' });
    expect(html).toContain('href="/shop/ethiopia-guji"');
    expect(html).toContain('$18.00 to $52.00');
    expect(html).toContain('href="/shop?category=single-origin" aria-current="page"');
    expect(html).toContain('href="/shop?category=single-origin&amp;page=3"');
    expect(html).toContain('href="/shop?category=single-origin"');
    expect(html).not.toContain('Demo store');
  });
  it('escapes content', () => {
    const html = shopListHtml({ products: [{ ...product, title: '<b>x</b>' }], meta: { count: 1, previous_page: null, next_page: null }, page: 1, categories: [], category: null });
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('provider front ends', () => {
  it('builds SDK URLs and button options', () => {
    expect(paypalSdkUrl('sb-client', 'usd')).toBe('https://www.paypal.com/sdk/js?client-id=sb-client&currency=USD&intent=capture&components=buttons');
    expect(amazonPayScriptUrl('USD')).toBe('https://static-na.payments-amazon.com/checkout.js');
    expect(amazonPayScriptUrl('EUR')).toBe('https://static-eu.payments-amazon.com/checkout.js');
    const o = amazonPayButtonOptions({ merchant_id: 'M', public_key_id: 'SANDBOX-K', payload: '{}', signature: 'sig', sandbox: true }, { currency: 'USD', subtotal: 3600 });
    expect(o).toMatchObject({ merchantId: 'M', sandbox: true, estimatedOrderAmount: { amount: '36.00', currencyCode: 'USD' }, createCheckoutSessionConfig: { payloadJSON: '{}', signature: 'sig', publicKeyId: 'SANDBOX-K' } });
  });
  it('lists CSP sources only for providers that need them', () => {
    expect(commerceCspSources(['stripe', 'shopify'])).toEqual({ script: [], frame: [], connect: [], img: [] });
    const csp = commerceCspSources(['paypal', 'amazon_pay']);
    expect(csp.script).toContain('https://www.sandbox.paypal.com');
    expect(csp.frame).toContain('https://www.paypal.com');
    expect(csp.script).toContain('https://static-na.payments-amazon.com');
  });
});
