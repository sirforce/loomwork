/**
 * Commerce (spec 057): the catalog, the cart, hosted checkout and order status, for every starter.
 *
 * - Types for the public commerce API (`/v2/commerce/...`), money in integer minor units.
 * - Money formatting (Intl.NumberFormat), the variant picker, the cart reducer and quote problems.
 * - The server side of the site's own routes (`/api/commerce/quote`, `checkout`, `paypal-capture`,
 *   `order-status`): a small fetch-based API helper that sends the server-held read key, input validation and
 *   error mapping, so no key ever reaches the browser.
 * - The demo safety rule, provider test instructions, Product/Offer JSON-LD, ecommerce analytics mapping
 *   (GA4, Google Tag Manager, PostHog, Plausible), privacy text and the CSP sources each provider needs.
 *
 * Framework-neutral and free of DOM and Node APIs; identical in all four JavaScript starters.
 */
import { visitorForwardHeaders, visitorIp, type VisitorIpEnv } from './visitor-ip';

// =============================================================================
// Public API types (the fixed contract)
// =============================================================================

export type ProviderId = 'stripe' | 'paypal' | 'shopify' | 'amazon_pay';
export const PROVIDER_IDS: readonly ProviderId[] = ['stripe', 'paypal', 'shopify', 'amazon_pay'];

/**
 * What the media library knows about an image's size, credit and licence (spec 063). Product detail images carry
 * these when known; product list images don't.
 */
export interface ImageCredit {
  width?: number | null;
  height?: number | null;
  /** The credit line, e.g. "Photo: Ana Ruiz". */
  credit?: string | null;
  creator?: string | null;
  creator_url?: string | null;
  /** Licence name, e.g. "CC BY 4.0". */
  license?: string | null;
  license_url?: string | null;
  acquire_license_page?: string | null;
}

export interface CommerceImage extends ImageCredit {
  url: string;
  alt?: string | null;
}

export interface ProductVariant {
  sku: string;
  title: string;
  options: Record<string, string>;
  /** Minor units. */
  price: number;
  compare_at_price: number | null;
  currency: string;
  in_stock: boolean;
  /** Present when stock is tracked. */
  stock?: number | null;
  image?: CommerceImage | string | null;
}

export interface PriceRange {
  min: number;
  max: number;
  currency: string;
}

export interface ProductCategory {
  slug: string;
  title: string;
}

export interface ProductSummary {
  id: number | string;
  slug: string;
  title: string;
  summary?: string | null;
  images: CommerceImage[];
  category: ProductCategory | null;
  price_range: PriceRange | null;
  variants: ProductVariant[];
}

export interface RelatedProduct {
  slug: string;
  title: string;
  images: CommerceImage[];
  price_range: PriceRange | null;
}

export interface ProductDetail extends ProductSummary {
  /** Rich text (HTML) from the CMS. */
  description?: string | null;
  related?: RelatedProduct[];
  seo?: Record<string, unknown> | null;
}

export interface PageMeta {
  count: number;
  previous_page: number | null;
  next_page: number | null;
}

export interface ProductList {
  data: ProductSummary[];
  meta: PageMeta;
}

export interface CartLine {
  sku: string;
  quantity: number;
}

export interface QuoteLine {
  sku: string;
  quantity: number;
  unit_price: number;
  total: number;
  title: string;
  variant_title?: string | null;
  image?: string | null;
  product_slug?: string | null;
}

export type ProblemCode = 'UNKNOWN_SKU' | 'ARCHIVED' | 'OUT_OF_STOCK' | 'QUANTITY' | 'MIXED_CURRENCY';

export interface QuoteProblem {
  sku: string;
  code: ProblemCode | string;
  message?: string;
  available?: number;
}

export interface Quote {
  currency: string | null;
  subtotal: number;
  lines: QuoteLine[];
  problems: QuoteProblem[];
  providers: ProviderId[];
  test_mode: boolean;
}

export interface CheckoutRequest {
  provider: ProviderId;
  lines: CartLine[];
  success_url: string;
  cancel_url: string;
  email?: string;
  locale?: string;
}

export interface AmazonPayButton {
  merchant_id: string;
  public_key_id: string;
  payload: string;
  signature: string;
  sandbox: boolean;
}

export interface CheckoutSession {
  order_id: string;
  token: string;
  provider: ProviderId;
  redirect_url: string | null;
  paypal_order_id?: string;
  client_id?: string;
  amazon_pay?: AmazonPayButton;
}

export type OrderStatusValue = 'pending' | 'paid' | 'failed' | 'canceled' | 'refunded';

export interface OrderStatus {
  status: OrderStatusValue;
  test_mode: boolean;
}

// =============================================================================
// Paths
// =============================================================================

export const SHOP_PATH = '/shop';
export const CART_PATH = '/shop/cart';
export const THANKS_PATH = '/shop/thanks';
/** Base of the site's own commerce routes (they forward to the CMS with the server-held key). */
export const COMMERCE_ENDPOINT = '/api/commerce';
export const SHOP_PAGE_SIZE = 12;

export const productPath = (slug: string) => `${SHOP_PATH}/${encodeURIComponent(slug)}`;

/** Slugs the site serves under /shop/ itself, so a product can't shadow them. */
export const RESERVED_SHOP_SLUGS = new Set(['cart', 'thanks']);

/** The success and cancel URLs sent with a checkout. `{ORDER_ID}` and `{TOKEN}` are filled in by the API. */
export function checkoutUrls(siteUrl: string): { success_url: string; cancel_url: string } {
  const base = siteUrl.replace(/\/+$/, '');
  return { success_url: `${base}${THANKS_PATH}?order={ORDER_ID}&token={TOKEN}`, cancel_url: `${base}${CART_PATH}` };
}

export const thanksHref = (orderId: string, token: string) =>
  `${THANKS_PATH}?order=${encodeURIComponent(orderId)}&token=${encodeURIComponent(token)}`;

// =============================================================================
// Money
// =============================================================================

const fractionCache = new Map<string, number>();

/** Decimal places of a currency (2 for USD, 0 for JPY, 3 for KWD), from Intl. */
export function currencyDigits(currency: string): number {
  const code = currency.toUpperCase();
  let digits = fractionCache.get(code);
  if (digits === undefined) {
    try {
      digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      digits = 2;
    }
    fractionCache.set(code, digits);
  }
  return digits;
}

/** Minor units as a number in major units: 1850 USD → 18.5. */
export const toMajor = (minor: number, currency: string): number => minor / 10 ** currencyDigits(currency);

/** Minor units as a fixed decimal string in major units (for JSON-LD): 1850 USD → "18.50", 500 JPY → "500". */
export const toMajorString = (minor: number, currency: string): string => toMajor(minor, currency).toFixed(currencyDigits(currency));

/** "$18.50" from 1850 USD, with Intl.NumberFormat in the page's locale. */
export function formatMoney(minor: number, currency: string, locale = 'en'): string {
  const code = (currency || 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(toMajor(minor, code));
  } catch {
    return `${toMajorString(minor, code)} ${code}`;
  }
}

/** "$18.00" or "$18.00 to $52.00". */
export function formatPriceRange(range: PriceRange | null | undefined, locale = 'en'): string {
  if (!range) return '';
  const min = formatMoney(range.min, range.currency, locale);
  return range.max > range.min ? `${min} to ${formatMoney(range.max, range.currency, locale)}` : min;
}

// =============================================================================
// Variant picker
// =============================================================================

export interface OptionAxis {
  name: string;
  values: string[];
}

/** Option names and their values, in the order they first appear in the variants. */
export function optionAxes(variants: ProductVariant[]): OptionAxis[] {
  const axes = new Map<string, string[]>();
  for (const v of variants) {
    for (const [name, value] of Object.entries(v.options ?? {})) {
      const values = axes.get(name) ?? [];
      if (!values.includes(value)) values.push(value);
      axes.set(name, values);
    }
  }
  return [...axes].filter(([, values]) => values.length > 0).map(([name, values]) => ({ name, values }));
}

export type Selection = Record<string, string>;

/** The variant whose options match the selection exactly. */
export function findVariant(variants: ProductVariant[], selection: Selection): ProductVariant | null {
  return (
    variants.find((v) => {
      const opts = v.options ?? {};
      const names = new Set([...Object.keys(opts), ...Object.keys(selection)]);
      return [...names].every((n) => opts[n] === selection[n]);
    }) ?? null
  );
}

/** The selection for a SKU (from `?sku=`), or the first variant in stock, or the first variant. */
export function initialSelection(variants: ProductVariant[], sku?: string | null): Selection {
  const v = (sku && variants.find((x) => x.sku === sku)) || variants.find((x) => x.in_stock) || variants[0];
  return v ? { ...(v.options ?? {}) } : {};
}

/**
 * Choose `value` for option `name`. When the other choices don't exist together with it, switch to the closest
 * variant that has it (most other options kept, in stock first), so the picker never lands on nothing.
 */
export function selectOption(variants: ProductVariant[], selection: Selection, name: string, value: string): Selection {
  const next = { ...selection, [name]: value };
  if (findVariant(variants, next)) return next;
  const candidates = variants.filter((v) => v.options?.[name] === value);
  if (!candidates.length) return next;
  const score = (v: ProductVariant) =>
    Object.entries(selection).filter(([k, val]) => k !== name && v.options?.[k] === val).length * 2 + (v.in_stock ? 1 : 0);
  const best = candidates.reduce((a, b) => (score(b) > score(a) ? b : a));
  return { ...best.options };
}

export type OptionState = 'available' | 'sold_out' | 'unavailable';

/** For each value of an option, given the other choices: a variant in stock, only sold out ones, or none. */
export function optionStates(variants: ProductVariant[], selection: Selection, name: string): Record<string, OptionState> {
  const out: Record<string, OptionState> = {};
  const axis = optionAxes(variants).find((a) => a.name === name);
  for (const value of axis?.values ?? []) {
    const v = findVariant(variants, { ...selection, [name]: value });
    out[value] = !v ? 'unavailable' : v.in_stock ? 'available' : 'sold_out';
  }
  return out;
}

/** "In stock", "Only 3 left", "Sold out". */
export function availabilityLabel(v: ProductVariant | null): string {
  if (!v) return 'Unavailable';
  if (!v.in_stock) return 'Sold out';
  if (typeof v.stock === 'number' && v.stock > 0 && v.stock <= 5) return `Only ${v.stock} left`;
  return 'In stock';
}

/** The most a visitor can add of one variant. */
export function maxQuantity(v: ProductVariant | null): number {
  if (!v || !v.in_stock) return 0;
  return typeof v.stock === 'number' ? Math.max(0, Math.min(MAX_QUANTITY, v.stock)) : MAX_QUANTITY;
}

export const imageUrl = (img: CommerceImage | string | null | undefined): string | null =>
  typeof img === 'string' ? img || null : img?.url || null;

// =============================================================================
// Cart
// =============================================================================

/** localStorage key of the cart (strictly functional; see the privacy page). */
export const CART_STORAGE_KEY = 'loomwork_cart';
/** localStorage key of the checkout in progress (for the purchase event on the thanks page). */
export const CHECKOUT_STORAGE_KEY = 'loomwork_checkout';
export const MAX_QUANTITY = 99;
export const MAX_LINES = 50;
export const SKU = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;

export interface Cart {
  lines: CartLine[];
}

export type CartAction =
  | { type: 'add'; sku: string; quantity?: number }
  | { type: 'set'; sku: string; quantity: number }
  | { type: 'remove'; sku: string }
  | { type: 'clear' };

export const emptyCart = (): Cart => ({ lines: [] });

const clampQty = (n: number) => Math.max(0, Math.min(MAX_QUANTITY, Math.floor(Number.isFinite(n) ? n : 0)));

/** The cart after an action. Unknown SKUs are allowed (the quote reports them); bad input is ignored. */
export function cartReducer(cart: Cart, action: CartAction): Cart {
  switch (action.type) {
    case 'clear':
      return emptyCart();
    case 'remove':
      return { lines: cart.lines.filter((l) => l.sku !== action.sku) };
    case 'add': {
      if (!SKU.test(action.sku)) return cart;
      const qty = clampQty(action.quantity ?? 1);
      if (!qty) return cart;
      const existing = cart.lines.find((l) => l.sku === action.sku);
      if (existing) return { lines: cart.lines.map((l) => (l.sku === action.sku ? { ...l, quantity: clampQty(l.quantity + qty) } : l)) };
      if (cart.lines.length >= MAX_LINES) return cart;
      return { lines: [...cart.lines, { sku: action.sku, quantity: qty }] };
    }
    case 'set': {
      const qty = clampQty(action.quantity);
      if (!qty) return { lines: cart.lines.filter((l) => l.sku !== action.sku) };
      if (!cart.lines.some((l) => l.sku === action.sku)) return cartReducer(cart, { type: 'add', sku: action.sku, quantity: qty });
      return { lines: cart.lines.map((l) => (l.sku === action.sku ? { ...l, quantity: qty } : l)) };
    }
    default:
      return cart;
  }
}

/** A cart from stored JSON; anything malformed is dropped. */
export function parseCart(raw: string | null | undefined): Cart {
  if (!raw) return emptyCart();
  try {
    const data = JSON.parse(raw) as { lines?: unknown };
    const lines = Array.isArray(data?.lines) ? data.lines : [];
    let cart = emptyCart();
    for (const l of lines as Array<Partial<CartLine>>) {
      if (l && typeof l.sku === 'string' && typeof l.quantity === 'number') cart = cartReducer(cart, { type: 'add', sku: l.sku, quantity: l.quantity });
    }
    return cart;
  } catch {
    return emptyCart();
  }
}

export const serializeCart = (cart: Cart) => JSON.stringify({ v: 1, lines: cart.lines });
export const cartCount = (cart: Cart) => cart.lines.reduce((n, l) => n + l.quantity, 0);

/** Validate lines from a request body: 1 to 50 lines of known-shape SKUs and whole quantities 1 to 99. */
export function validLines(raw: unknown): CartLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LINES) return null;
  const out: CartLine[] = [];
  for (const l of raw as Array<Record<string, unknown>>) {
    if (!l || typeof l !== 'object' || typeof l.sku !== 'string' || !SKU.test(l.sku)) return null;
    if (typeof l.quantity !== 'number' || !Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_QUANTITY) return null;
    out.push({ sku: l.sku, quantity: l.quantity });
  }
  return out;
}

// =============================================================================
// Quote problems
// =============================================================================

/** What to tell the visitor about a problem with a cart line. */
export function problemMessage(p: QuoteProblem): string {
  switch (p.code) {
    case 'UNKNOWN_SKU':
      return 'This item is no longer available. Please remove it.';
    case 'ARCHIVED':
      return 'This product is no longer sold. Please remove it.';
    case 'OUT_OF_STOCK':
      return typeof p.available === 'number' && p.available > 0
        ? `Only ${p.available} left. Lower the quantity to ${p.available} to continue.`
        : 'Out of stock. Please remove it to continue.';
    case 'QUANTITY':
      return typeof p.available === 'number' && p.available > 0
        ? `You can buy up to ${p.available} of this item.`
        : p.message || 'Please change the quantity of this item.';
    case 'MIXED_CURRENCY':
      return 'Your cart has items priced in different currencies. Please check out items in one currency at a time.';
    default:
      return p.message || 'Please check this item.';
  }
}

/** Problems grouped by SKU (cart-wide ones, without a SKU, under ""). */
export function problemsBySku(problems: QuoteProblem[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const p of problems) (out[p.sku || ''] ??= []).push(problemMessage(p));
  return out;
}

export const canCheckout = (q: Quote | null) => !!q && q.lines.length > 0 && q.problems.length === 0;

/** A quote from the API, normalised (defensive against missing arrays). */
export function normalizeQuote(raw: unknown): Quote {
  const q = (raw ?? {}) as Partial<Quote>;
  return {
    currency: typeof q.currency === 'string' ? q.currency : null,
    subtotal: typeof q.subtotal === 'number' ? q.subtotal : 0,
    lines: Array.isArray(q.lines) ? q.lines : [],
    problems: Array.isArray(q.problems) ? q.problems : [],
    providers: Array.isArray(q.providers) ? q.providers.filter((p): p is ProviderId => PROVIDER_IDS.includes(p as ProviderId)) : [],
    test_mode: q.test_mode === true,
  };
}

// =============================================================================
// Providers, test mode and the demo safety rule
// =============================================================================

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  stripe: 'Pay by card (Stripe)',
  paypal: 'PayPal',
  shopify: 'Check out with Shopify',
  amazon_pay: 'Amazon Pay',
};

export const DEMO_STORE_NOTICE =
  'Demo store: nothing here is real or for sale. Checkout runs in the payment providers’ test mode, so no real payment is possible.';

/** How to complete a test payment with each provider. */
export const PROVIDER_TEST_INSTRUCTIONS: Record<ProviderId, string> = {
  stripe: 'Stripe: use the test card 4242 4242 4242 4242, any future expiry date and any CVC.',
  paypal: 'PayPal: sign in with a PayPal sandbox buyer account (from the PayPal developer dashboard).',
  shopify: 'Shopify: the store is a development store with test payments; use Shopify’s test card (Bogus Gateway: card number 1).',
  amazon_pay: 'Amazon Pay: sign in with an Amazon Pay sandbox buyer account (from Seller Central’s Integration Central).',
};

export const LIVE_IN_DEMO_NOTICE =
  'Checkout is switched off: this demo store’s payment providers are not in test mode, and a demo must never take real payments.';

export interface CheckoutView {
  /** Show the demo store notice. */
  demoNotice: boolean;
  /** Per-provider test instructions (test mode only). */
  instructions: string[];
  /** Provider buttons to render (empty when checkout is blocked). */
  providers: ProviderId[];
  /** Why there are no buttons, if checkout is blocked. */
  blocked: string | null;
  testMode: boolean;
}

/**
 * Which checkout buttons to show. On a demo site (LOOMWORK_DEMO=true) buttons appear only when the CMS says the
 * environment is in test mode; otherwise none are rendered and the demo notice explains why. Cart problems also
 * hide the buttons until they're fixed.
 */
export function checkoutView(quote: Quote | null, demo: boolean): CheckoutView {
  const testMode = !!quote?.test_mode;
  const providers = quote?.providers ?? [];
  const instructions = testMode ? providers.map((p) => PROVIDER_TEST_INSTRUCTIONS[p]) : [];
  if (demo && !testMode) return { demoNotice: true, instructions: [], providers: [], blocked: LIVE_IN_DEMO_NOTICE, testMode };
  if (!quote || !canCheckout(quote)) return { demoNotice: demo, instructions, providers: [], blocked: null, testMode };
  if (!providers.length) return { demoNotice: demo, instructions, providers: [], blocked: 'Checkout is not available right now.', testMode };
  return { demoNotice: demo, instructions, providers, blocked: null, testMode };
}

// =============================================================================
// Server side: the commerce API with the server-held key, and the site's routes
// =============================================================================

export interface CommerceApiOptions {
  apiUrl: string;
  /** The read key. Server only. */
  token: string;
  fetch?: typeof fetch;
  /** Extra headers (the visitor's forwarded address and user agent). */
  headers?: Record<string, string>;
  /** Extra RequestInit (for example Next.js caching options for product reads). */
  init?: RequestInit & Record<string, unknown>;
}

export class CommerceApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
    readonly body: unknown
  ) {
    super(message);
    this.name = 'CommerceApiError';
  }
}

export interface ProductQuery {
  category?: string | null;
  page?: number;
  pageSize?: number;
}

/** A small typed client for `/v2/commerce/...`. The key goes in the Authorization header, never in URLs. */
export function commerceApi(o: CommerceApiOptions) {
  const base = o.apiUrl.replace(/\/+$/, '');
  const doFetch = o.fetch ?? globalThis.fetch.bind(globalThis);

  async function call<T>(method: 'GET' | 'POST', path: string, query: Record<string, string | number | undefined> = {}, body?: unknown, init?: RequestInit): Promise<T> {
    const url = new URL(`${base}/v2/commerce${path}`);
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    const headers: Record<string, string> = { Accept: 'application/json', ...(o.headers ?? {}), Authorization: `Bearer ${o.token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await doFetch(url.toString(), {
      ...(init ?? { cache: 'no-store' }),
      method,
      headers,
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => null)) as { data?: T; code?: string; message?: string } | null;
    if (!res.ok) throw new CommerceApiError(res.status, json?.code, json?.message ?? `Request failed (${res.status})`, json);
    return (json && 'data' in json ? json.data : json) as T;
  }

  return {
    /** Published, active products. */
    async products(q: ProductQuery = {}): Promise<ProductList> {
      const url = new URL(`${base}/v2/commerce/products/`);
      if (q.category) url.searchParams.set('category', q.category);
      if (q.page) url.searchParams.set('page', String(q.page));
      if (q.pageSize) url.searchParams.set('page_size', String(q.pageSize));
      const res = await doFetch(url.toString(), { ...(o.init ?? {}), headers: { Accept: 'application/json', ...(o.headers ?? {}), Authorization: `Bearer ${o.token}` } });
      const json = (await res.json().catch(() => null)) as (ProductList & { code?: string; message?: string }) | null;
      if (!res.ok) throw new CommerceApiError(res.status, json?.code, json?.message ?? `Request failed (${res.status})`, json);
      return { data: Array.isArray(json?.data) ? json!.data : [], meta: json?.meta ?? { count: 0, previous_page: null, next_page: null } };
    },
    /** One product, or null when there is none (404). */
    async product(slug: string): Promise<ProductDetail | null> {
      try {
        return await call<ProductDetail>('GET', `/products/${encodeURIComponent(slug)}/`, {}, undefined, o.init);
      } catch (e) {
        if (e instanceof CommerceApiError && e.status === 404) return null;
        throw e;
      }
    },
    quote: async (lines: CartLine[]) => normalizeQuote(await call<Quote>('POST', '/quote/', {}, { lines })),
    checkout: (req: CheckoutRequest) => call<CheckoutSession>('POST', '/checkout/', {}, req),
    capturePaypal: (b: { order_id: string; token: string }) => call<Record<string, unknown>>('POST', '/checkout/paypal/capture/', {}, b),
    orderStatus: (id: string, token: string) => call<OrderStatus>('GET', `/orders/${encodeURIComponent(id)}/status/`, { token }),
  };
}

export type CommerceApi = ReturnType<typeof commerceApi>;

/** Does the CMS have a catalog? (The products endpoint answers with at least one product.) */
export async function commerceEnabled(api: Pick<CommerceApi, 'products'>): Promise<boolean> {
  try {
    return (await api.products({ pageSize: 1 })).data.length > 0;
  } catch {
    return false;
  }
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

const MESSAGES = {
  badRequest: 'Your cart could not be read. Please refresh the page and try again.',
  quoteChanged: 'Your cart changed since you opened it. Please check it and try again.',
  notEnabled: 'This payment option is not available right now. Please choose another.',
  providerError: 'The payment provider could not start checkout. Please try again in a moment.',
  rateLimited: 'Too many attempts from your network. Please wait a few minutes and try again.',
  unavailable: 'The shop is not available right now. Please try again in a few minutes.',
  notFound: 'This order could not be found.',
  liveInDemo: LIVE_IN_DEMO_NOTICE,
} as const;

/** Map an error from the commerce API to a response for the browser, without echoing keys or internals. */
export function mapCommerceError(e: unknown): HandlerResult {
  const err = (e ?? {}) as { status?: number; code?: string; body?: unknown; message?: string };
  const status = typeof err.status === 'number' ? err.status : 0;
  const body = (err.body ?? {}) as { code?: string; message?: string; details?: { problems?: QuoteProblem[] } };
  const code = err.code ?? body.code;
  if (status === 409 || code === 'QUOTE_CHANGED') {
    return { status: 409, body: { ok: false, code: 'QUOTE_CHANGED', message: MESSAGES.quoteChanged, problems: Array.isArray(body.details?.problems) ? body.details!.problems : [] } };
  }
  if (code === 'PROVIDER_NOT_ENABLED' || (status === 422 && !code)) return { status: 422, body: { ok: false, code: 'PROVIDER_NOT_ENABLED', message: MESSAGES.notEnabled } };
  if (code === 'PROVIDER_ERROR' || status === 502) {
    const safe = typeof body.message === 'string' && body.message.length <= 300 ? body.message : MESSAGES.providerError;
    return { status: 502, body: { ok: false, code: 'PROVIDER_ERROR', message: safe } };
  }
  if (status === 429) return { status: 429, body: { ok: false, code: 'RATE_LIMITED', message: MESSAGES.rateLimited } };
  if (status === 404) return { status: 404, body: { ok: false, code: 'NOT_FOUND', message: MESSAGES.notFound } };
  if (status === 400 || status === 422) return { status: 400, body: { ok: false, code: code ?? 'BAD_REQUEST', message: MESSAGES.badRequest } };
  return { status: 502, body: { ok: false, code: 'UNAVAILABLE', message: MESSAGES.unavailable } };
}

const bad = (): HandlerResult => ({ status: 400, body: { ok: false, code: 'BAD_REQUEST', message: MESSAGES.badRequest } });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** POST /api/commerce/quote `{ lines }` → `{ ok, quote }`. An empty cart is quoted locally. */
export async function handleQuote(api: Pick<CommerceApi, 'quote'>, raw: unknown): Promise<HandlerResult> {
  if (!isObject(raw) || !Array.isArray(raw.lines)) return bad();
  if (raw.lines.length === 0) return { status: 200, body: { ok: true, quote: normalizeQuote({ lines: [], problems: [], subtotal: 0 }) } };
  const lines = validLines(raw.lines);
  if (!lines) return bad();
  try {
    return { status: 200, body: { ok: true, quote: await api.quote(lines) } };
  } catch (e) {
    return mapCommerceError(e);
  }
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

const safeRedirect = (url: unknown) => {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.hostname === 'localhost' || u.hostname === '127.0.0.1' ? u.toString() : null;
  } catch {
    return null;
  }
};

/**
 * POST /api/commerce/checkout `{ provider, lines, email?, locale? }` → `{ ok, checkout }`. The success and cancel
 * URLs always point back at this site. On a demo site the cart is re-quoted first and checkout is refused unless
 * the environment is in test mode, so a demo can never start a real payment.
 */
export async function handleCheckout(
  api: Pick<CommerceApi, 'quote' | 'checkout'>,
  raw: unknown,
  opts: { siteUrl: string; demo: boolean }
): Promise<HandlerResult> {
  if (!isObject(raw)) return bad();
  const provider = raw.provider as ProviderId;
  if (!PROVIDER_IDS.includes(provider)) return bad();
  const lines = validLines(raw.lines);
  if (!lines) return bad();
  const email = typeof raw.email === 'string' && EMAIL.test(raw.email) ? raw.email : undefined;
  const locale = typeof raw.locale === 'string' && LOCALE.test(raw.locale) ? raw.locale : undefined;
  try {
    if (opts.demo) {
      const quote = await api.quote(lines);
      if (!quote.test_mode) return { status: 403, body: { ok: false, code: 'LIVE_MODE_IN_DEMO', message: MESSAGES.liveInDemo } };
    }
    const session = await api.checkout({ provider, lines, ...checkoutUrls(opts.siteUrl), ...(email && { email }), ...(locale && { locale }) });
    const redirect = session.redirect_url ? safeRedirect(session.redirect_url) : null;
    if (session.redirect_url && !redirect) return { status: 502, body: { ok: false, code: 'PROVIDER_ERROR', message: MESSAGES.providerError } };
    return { status: 200, body: { ok: true, checkout: { ...session, redirect_url: redirect } } };
  } catch (e) {
    return mapCommerceError(e);
  }
}

const ORDER_ID = /^[A-Za-z0-9_-]{1,100}$/;
const ORDER_TOKEN = /^[A-Za-z0-9_.-]{8,200}$/;

/** POST /api/commerce/paypal-capture `{ order_id, token }` → `{ ok, status }`. */
export async function handlePaypalCapture(api: Pick<CommerceApi, 'capturePaypal'>, raw: unknown): Promise<HandlerResult> {
  if (!isObject(raw) || typeof raw.order_id !== 'string' || !ORDER_ID.test(raw.order_id) || typeof raw.token !== 'string' || !ORDER_TOKEN.test(raw.token)) return bad();
  try {
    const res = await api.capturePaypal({ order_id: raw.order_id, token: raw.token });
    const status = typeof res?.status === 'string' ? res.status : 'pending';
    return { status: 200, body: { ok: true, status } };
  } catch (e) {
    return mapCommerceError(e);
  }
}

/** GET /api/commerce/order-status?order=&token= → `{ ok, status, test_mode }` (no personal data). */
export async function handleOrderStatus(api: Pick<CommerceApi, 'orderStatus'>, order: string | null | undefined, token: string | null | undefined): Promise<HandlerResult> {
  if (!order || !ORDER_ID.test(order) || !token || !ORDER_TOKEN.test(token)) return bad();
  try {
    const s = await api.orderStatus(order, token);
    return { status: 200, body: { ok: true, status: s.status, test_mode: s.test_mode === true } };
  } catch (e) {
    return mapCommerceError(e);
  }
}

/**
 * Headers that let the API see the visitor (rate limits). The IP comes from a platform-controlled source
 * (`connection` / trusted proxy hops), never from a client-set header. Sends `X-Loomwork-Visitor-IP` and
 * keeps `X-Forwarded-For` for older API versions.
 */
export function commerceForwardHeaders(
  get: (name: string) => string | null | undefined,
  opts: { connection?: string | null; env?: VisitorIpEnv } = {}
): Record<string, string> {
  const ip = visitorIp({
    connection: opts.connection,
    xForwardedFor: get('x-forwarded-for'),
    cfConnectingIp: get('cf-connecting-ip'),
    env: opts.env,
  });
  return visitorForwardHeaders(ip, get('user-agent'));
}

// =============================================================================
// Order status polling (the thanks page)
// =============================================================================

export type PollResult = OrderStatusValue | 'timeout' | 'error';

/**
 * Poll the order status until it is settled (paid, failed, canceled or refunded) or `timeoutMs` passes.
 * `getStatus` returns null on a transient error; 404 and bad requests stop with 'error'.
 */
export async function pollOrderStatus(
  getStatus: () => Promise<{ status?: OrderStatusValue; error?: boolean; fatal?: boolean } | null>,
  opts: { intervalMs?: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void>; now?: () => number; onPending?: () => void } = {}
): Promise<PollResult> {
  const interval = opts.intervalMs ?? 2000;
  const timeout = opts.timeoutMs ?? 90_000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? (() => Date.now());
  const start = now();
  for (;;) {
    const r = await getStatus().catch(() => null);
    if (r?.fatal) return 'error';
    if (r?.status && r.status !== 'pending') return r.status;
    opts.onPending?.();
    if (now() - start + interval > timeout) return 'timeout';
    await sleep(interval);
  }
}

export interface ThanksText {
  title: string;
  message: string;
}

export function thanksText(result: PollResult | 'checking'): ThanksText {
  switch (result) {
    case 'checking':
    case 'pending':
      return { title: 'Confirming your payment…', message: 'This usually takes a few seconds. Please keep this page open.' };
    case 'paid':
      return { title: 'Thank you, your order is confirmed', message: 'Your payment went through. The payment provider will email you a receipt.' };
    case 'refunded':
      return { title: 'This order was refunded', message: 'The payment for this order has been refunded.' };
    case 'failed':
      return { title: 'The payment did not go through', message: 'Nothing was charged. Your cart is still here if you want to try again.' };
    case 'canceled':
      return { title: 'Checkout was canceled', message: 'Nothing was charged. Your cart is still here if you want to try again.' };
    case 'timeout':
      return { title: 'Your payment is still being confirmed', message: 'This is taking longer than usual. The payment provider will email you once it is done; you can also refresh this page.' };
    default:
      return { title: 'We could not find this order', message: 'Please check the link, or contact us if you were charged.' };
  }
}

// =============================================================================
// JSON-LD
// =============================================================================

const AVAILABILITY = { in: 'https://schema.org/InStock', out: 'https://schema.org/OutOfStock' } as const;

const ldText = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const ldSize = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** Whether an image carries a credit or licence (not just its size). */
export const hasImageCredit = (img: ImageCredit | null | undefined): boolean =>
  !!img && [img.credit, img.creator, img.license_url, img.acquire_license_page].some((v) => ldText(v) !== null);

/**
 * An image for JSON-LD (spec 063), the same object the API emits: a schema.org `ImageObject` (contentUrl, size,
 * caption from the alt text, creditText, creator (Loomwork as an Organization, anyone else as a Person), license and
 * acquireLicensePage, each only when known) when the image has a size, credit or licence; otherwise its URL.
 */
export function imageObjectLd(img: CommerceImage): Record<string, unknown> | string {
  const width = ldSize(img.width);
  const height = ldSize(img.height);
  if (width === null && height === null && !hasImageCredit(img)) return img.url;
  const node: Record<string, unknown> = { '@type': 'ImageObject', contentUrl: img.url, url: img.url };
  if (width !== null) node.width = width;
  if (height !== null) node.height = height;
  const caption = ldText(img.alt);
  if (caption) node.caption = caption;
  const credit = ldText(img.credit);
  if (credit) node.creditText = credit;
  const creator = ldText(img.creator);
  if (creator) {
    const creatorUrl = ldText(img.creator_url);
    node.creator = { '@type': /^loomwork$/i.test(creator) ? 'Organization' : 'Person', name: creator, ...(creatorUrl && { url: creatorUrl }) };
  }
  const license = ldText(img.license_url);
  if (license) node.license = license;
  const acquire = ldText(img.acquire_license_page);
  if (acquire) node.acquireLicensePage = acquire;
  return node;
}

/** `Product` with one `Offer` per variant (price in major units, ISO currency, availability). */
export function productJsonLd(p: ProductDetail | ProductSummary, opts: { url: string; brand?: string | null; demo?: boolean }): Record<string, unknown> {
  const seen = new Set<string>();
  const images = [...(p.images ?? []), ...p.variants.map((v) => v.image)]
    .map((i) => (typeof i === 'string' ? (i ? { url: i } : null) : i?.url ? i : null))
    .filter((i): i is CommerceImage => !!i && !seen.has(i.url) && !!seen.add(i.url))
    .map(imageObjectLd);
  const description = [p.summary, opts.demo ? 'Fictitious product, shown for demonstration only; not for sale.' : null].filter(Boolean).join(' ');
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${opts.url}#product`,
    name: p.title,
    url: opts.url,
    ...(description && { description }),
    ...(images.length && { image: images }),
    ...(p.category && { category: p.category.title }),
    ...(opts.brand && { brand: { '@type': 'Brand', name: opts.brand } }),
    ...(p.variants.length === 1 && { sku: p.variants[0]!.sku }),
    offers: p.variants.map((v) => ({
      '@type': 'Offer',
      sku: v.sku,
      name: v.title,
      price: toMajorString(v.price, v.currency),
      priceCurrency: v.currency.toUpperCase(),
      availability: v.in_stock ? AVAILABILITY.in : AVAILABILITY.out,
      url: `${opts.url}?sku=${encodeURIComponent(v.sku)}`,
    })),
  };
}

/** JSON for a `<script type="application/ld+json">`, safe inside HTML. */
export const jsonLdText = (data: unknown) =>
  JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// =============================================================================
// Analytics
// =============================================================================

export type CommerceEvent = 'view_item' | 'add_to_cart' | 'remove_from_cart' | 'view_cart' | 'begin_checkout' | 'purchase';
export const COMMERCE_EVENTS: readonly CommerceEvent[] = ['view_item', 'add_to_cart', 'remove_from_cart', 'view_cart', 'begin_checkout', 'purchase'];

export interface EcommerceItem {
  sku: string;
  name: string;
  variant?: string | null;
  category?: string | null;
  /** Unit price, minor units. */
  price: number;
  quantity: number;
}

/** What `track(event, { ecommerce })` carries for the commerce events; each provider gets its own mapping. */
export interface EcommerceData {
  currency: string;
  /** Minor units. */
  value: number;
  items: EcommerceItem[];
  transaction_id?: string;
  provider?: ProviderId;
}

export const itemFromVariant = (p: Pick<ProductSummary, 'title' | 'category'>, v: ProductVariant, quantity = 1): EcommerceItem => ({
  sku: v.sku,
  name: p.title,
  variant: v.title,
  category: p.category?.title ?? null,
  price: v.price,
  quantity,
});

export const itemFromQuoteLine = (l: QuoteLine, quantity = l.quantity): EcommerceItem => ({
  sku: l.sku,
  name: l.title,
  variant: l.variant_title ?? null,
  price: l.unit_price,
  quantity,
});

export function ecommerceData(currency: string, items: EcommerceItem[], extra: Partial<EcommerceData> = {}): EcommerceData {
  return { currency: currency.toUpperCase(), value: items.reduce((n, i) => n + i.price * i.quantity, 0), items, ...extra };
}

export const ecommerceFromQuote = (q: Quote, extra: Partial<EcommerceData> = {}): EcommerceData =>
  ecommerceData(q.currency ?? 'USD', q.lines.map((l) => itemFromQuoteLine(l)), extra);

const POSTHOG_NAMES: Record<CommerceEvent, string> = {
  view_item: 'Product Viewed',
  add_to_cart: 'Product Added',
  remove_from_cart: 'Product Removed',
  view_cart: 'Cart Viewed',
  begin_checkout: 'Checkout Started',
  purchase: 'Order Completed',
};

const PLAUSIBLE_NAMES: Record<CommerceEvent, string> = {
  view_item: 'View Item',
  add_to_cart: 'Add to Cart',
  remove_from_cart: 'Remove from Cart',
  view_cart: 'View Cart',
  begin_checkout: 'Begin Checkout',
  purchase: 'Purchase',
};

export type AnalyticsProviderId = 'ga4' | 'gtm' | 'posthog' | 'plausible';

export interface MappedEvent {
  name: string;
  props: Record<string, unknown>;
  /** Plausible revenue goal (purchase only). */
  revenue?: { currency: string; amount: number };
}

export const isCommerceEvent = (event: string): event is CommerceEvent => (COMMERCE_EVENTS as readonly string[]).includes(event);

/** GA4 ecommerce parameters: value and prices in major units, `items` with item_id, item_name, item_variant. */
export function ga4Ecommerce(d: EcommerceData): Record<string, unknown> {
  return {
    currency: d.currency,
    value: toMajor(d.value, d.currency),
    ...(d.transaction_id && { transaction_id: d.transaction_id }),
    ...(d.provider && { payment_type: d.provider }),
    items: d.items.map((i) => ({
      item_id: i.sku,
      item_name: i.name,
      ...(i.variant && { item_variant: i.variant }),
      ...(i.category && { item_category: i.category }),
      price: toMajor(i.price, d.currency),
      quantity: i.quantity,
    })),
  };
}

/**
 * The event a provider receives for a commerce event tracked as `track(event, { ecommerce: EcommerceData })`:
 * GA4 gets the GA4 ecommerce event and parameters, Google Tag Manager the same under `ecommerce`, PostHog its
 * ecommerce spec names ("Product Added") with a `products` list, and Plausible flat props and, for purchases, revenue.
 * Returns null for other events (they pass through unchanged).
 */
export function mapCommerceEvent(provider: AnalyticsProviderId, event: string, props: Record<string, unknown>): MappedEvent | null {
  if (!isCommerceEvent(event)) return null;
  const d = props.ecommerce as EcommerceData | undefined;
  if (!d || typeof d !== 'object' || !Array.isArray(d.items)) return null;
  const rest = Object.fromEntries(Object.entries(props).filter(([k]) => k !== 'ecommerce'));
  const value = toMajor(d.value, d.currency);
  switch (provider) {
    case 'ga4':
      return { name: event, props: { ...rest, ...ga4Ecommerce(d) } };
    case 'gtm':
      return { name: event, props: { ...rest, ecommerce: ga4Ecommerce(d) } };
    case 'posthog':
      return {
        name: POSTHOG_NAMES[event],
        props: {
          ...rest,
          currency: d.currency,
          value,
          ...(event === 'purchase' && { revenue: value, ...(d.transaction_id && { order_id: d.transaction_id }) }),
          ...(d.provider && { payment_provider: d.provider }),
          products: d.items.map((i) => ({ sku: i.sku, name: i.name, variant: i.variant ?? undefined, category: i.category ?? undefined, price: toMajor(i.price, d.currency), quantity: i.quantity })),
        },
      };
    case 'plausible': {
      const first = d.items[0];
      return {
        name: PLAUSIBLE_NAMES[event],
        props: {
          ...rest,
          currency: d.currency,
          items: d.items.reduce((n, i) => n + i.quantity, 0),
          ...(first && d.items.length === 1 && { sku: first.sku, product: first.name }),
          ...(d.provider && { provider: d.provider }),
        },
        ...(event === 'purchase' && { revenue: { currency: d.currency, amount: value } }),
      };
    }
    default:
      return null;
  }
}

// =============================================================================
// Privacy and content security policy
// =============================================================================

export const CART_PRIVACY =
  'Your shopping cart: the products and quantities you add are kept in your browser’s local storage (strictly functional, needed for the cart to work). They stay on your device until checkout or until you empty the cart, and are sent to the site only to price the cart.';

export const PROVIDER_NAMES: Record<ProviderId, string> = { stripe: 'Stripe', paypal: 'PayPal', shopify: 'Shopify', amazon_pay: 'Amazon Pay' };

export const CHECKOUT_PRIVACY =
  'Payments: checkout happens on the payment provider’s own page (or its payment window), so your card and payment details go to the provider, never to this site. The order (what you bought, the amount and the email and address you give the provider) is stored in the Loomwork CMS to fulfil it.';

/**
 * Sources each provider's front end needs in a Content-Security-Policy. Stripe and Shopify redirect to their hosted
 * checkout (a navigation), so they need none; PayPal loads its JS SDK and buttons; Amazon Pay loads checkout.js.
 */
export function commerceCspSources(providers: ProviderId[]): { script: string[]; frame: string[]; connect: string[]; img: string[] } {
  const out = { script: new Set<string>(), frame: new Set<string>(), connect: new Set<string>(), img: new Set<string>() };
  if (providers.includes('paypal')) {
    for (const h of ['https://www.paypal.com', 'https://www.sandbox.paypal.com']) {
      out.script.add(h);
      out.frame.add(h);
      out.connect.add(h);
    }
    out.img.add('https://www.paypalobjects.com');
    out.script.add('https://www.paypalobjects.com');
  }
  if (providers.includes('amazon_pay')) {
    for (const h of ['https://static-na.payments-amazon.com', 'https://static-eu.payments-amazon.com', 'https://static-fe.payments-amazon.com']) {
      out.script.add(h);
      out.connect.add(h);
      out.img.add(h);
    }
  }
  return { script: [...out.script], frame: [...out.frame], connect: [...out.connect], img: [...out.img] };
}

// =============================================================================
// Provider front-end pieces (loaded only after the visitor chooses them)
// =============================================================================

/** The PayPal JS SDK URL for a checkout (sandbox and live client ids use the same host). */
export function paypalSdkUrl(clientId: string, currency: string): string {
  const q = new URLSearchParams({ 'client-id': clientId, currency: currency.toUpperCase(), intent: 'capture', components: 'buttons' });
  return `https://www.paypal.com/sdk/js?${q}`;
}

/** Amazon Pay's checkout.js for the region of the ledger currency. */
export function amazonPayScriptUrl(currency: string): string {
  const c = currency.toUpperCase();
  const region = c === 'JPY' ? 'fe' : ['EUR', 'GBP', 'DKK', 'SEK', 'NOK', 'CHF'].includes(c) ? 'eu' : 'na';
  return `https://static-${region}.payments-amazon.com/checkout.js`;
}

/** Options for `amazon.Pay.renderButton` from the signed payload the API returned. */
export function amazonPayButtonOptions(a: AmazonPayButton, quote: Pick<Quote, 'currency' | 'subtotal'>, locale = 'en_US') {
  const currency = (quote.currency ?? 'USD').toUpperCase();
  return {
    merchantId: a.merchant_id,
    publicKeyId: a.public_key_id,
    ledgerCurrency: currency,
    checkoutLanguage: locale,
    productType: 'PayAndShip',
    placement: 'Cart',
    buttonColor: 'Gold',
    sandbox: a.sandbox,
    estimatedOrderAmount: { amount: toMajorString(quote.subtotal, currency), currencyCode: currency },
    createCheckoutSessionConfig: { payloadJSON: a.payload, signature: a.signature, publicKeyId: a.public_key_id },
  };
}
