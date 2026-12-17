/**
 * A fake commerce API (spec 057, the fixed `/v2/commerce/...` contract) in front of the fake delivery API:
 * a two-product catalog, quote problems, checkout errors and order status. Framework-neutral.
 */
export const GIFT_CARD = {
  id: 1,
  slug: 'gift-card',
  title: 'Gift card',
  summary: 'For a dinner.',
  description: '<p>Any amount.</p>',
  images: [],
  category: { slug: 'gifts', title: 'Gifts' },
  price_range: { min: 5000, max: 10000, currency: 'USD' },
  related: [],
  variants: [
    { sku: 'GC-50', title: '$50', options: { amount: '$50' }, price: 5000, compare_at_price: null, currency: 'USD', in_stock: true, image: null },
    { sku: 'GC-100', title: '$100', options: { amount: '$100' }, price: 10000, compare_at_price: null, currency: 'USD', in_stock: true, image: null },
  ],
};

export const COOKBOOK = {
  id: 2,
  slug: 'cookbook',
  title: 'The Harbor Table cookbook',
  summary: 'Recipes.',
  images: [],
  category: { slug: 'books', title: 'Books' },
  price_range: { min: 3200, max: 3200, currency: 'USD' },
  variants: [{ sku: 'CB-HC', title: 'Hardcover', options: { binding: 'Hardcover' }, price: 3200, compare_at_price: null, currency: 'USD', in_stock: true, stock: 2, image: null }],
};

export interface CommerceFakeOptions {
  /** No catalog: the products list is empty. */
  empty?: boolean;
  /** What quote reports as test_mode (default true). */
  testMode?: boolean;
  /** Status and body checkout answers with (default 201 with a Stripe session). */
  checkout?: { status: number; body: unknown };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Wrap a fetch so `/v2/commerce/*` is answered here; everything else goes to `next`. Requests are recorded. */
export function withCommerce(next: (input: any, init?: any) => Promise<Response>, o: CommerceFakeOptions = {}) {
  const requests: Array<{ method: string; url: string; headers: Record<string, string>; body: any }> = [];
  const fetchImpl = async (input: any, init: any = {}): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const m = /\/v2\/commerce(\/.*)$/.exec(url.pathname);
    if (!m) return next(input, init);
    const p = m[1]!;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ method: init.method ?? 'GET', url: url.toString(), headers: { ...(init.headers ?? {}) }, body });
    const products = o.empty ? [] : [GIFT_CARD, COOKBOOK];
    if (p === '/products/') {
      const cat = url.searchParams.get('category');
      const data = products.filter((x) => !cat || x.category.slug === cat);
      return json({ data, meta: { count: data.length, previous_page: null, next_page: null } });
    }
    let r: RegExpExecArray | null;
    if ((r = /^\/products\/([^/]+)\/$/.exec(p))) {
      const x = products.find((y) => y.slug === decodeURIComponent(r![1]!));
      return x ? json({ data: { related: [], description: null, seo: null, ...x } }) : json({ code: 'NOT_FOUND', message: 'Not found' }, 404);
    }
    if (p === '/quote/') {
      const all: any[] = [GIFT_CARD, COOKBOOK].flatMap((x) => x.variants.map((v) => ({ ...v, product: x })));
      const lines: any[] = [];
      const problems: any[] = [];
      for (const l of body.lines) {
        const v = all.find((y) => y.sku === l.sku);
        if (!v) {
          problems.push({ sku: l.sku, code: 'UNKNOWN_SKU', message: 'Unknown' });
          continue;
        }
        if (typeof v.stock === 'number' && l.quantity > v.stock) problems.push({ sku: l.sku, code: 'OUT_OF_STOCK', message: 'Only 2 left', available: v.stock });
        lines.push({ sku: v.sku, quantity: l.quantity, unit_price: v.price, total: v.price * l.quantity, title: v.product.title, variant_title: v.title, image: null, product_slug: v.product.slug });
      }
      return json({
        data: { currency: 'USD', subtotal: lines.reduce((n, l) => n + l.total, 0), lines, problems, providers: ['stripe', 'paypal'], test_mode: o.testMode ?? true },
      });
    }
    if (p === '/checkout/') {
      if (o.checkout) return json(o.checkout.body, o.checkout.status);
      return json({ data: { order_id: 'ord_1', token: 'tok_12345678', provider: body.provider, redirect_url: 'https://checkout.stripe.test/c/pay_1' } }, 201);
    }
    if ((r = /^\/orders\/([^/]+)\/status\/$/.exec(p))) {
      return url.searchParams.get('token') === 'tok_12345678' ? json({ data: { status: 'paid', test_mode: true } }) : json({ code: 'NOT_FOUND', message: 'Not found' }, 404);
    }
    if (p === '/checkout/paypal/capture/') return json({ data: { status: 'paid' } });
    return json({ message: `No fake commerce route for ${p}` }, 404);
  };
  return { fetch: fetchImpl, requests };
}
