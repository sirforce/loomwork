/**
 * The shop in the browser (spec 057): the cart in localStorage, the header cart badge, the product page's variant
 * picker and add to cart, the cart page (quote on every change, problems, checkout with each provider) and the
 * thanks page (order status polling, purchase event). Every call goes to the site's own `/api/commerce/*` routes,
 * which hold the key. PayPal's JS SDK and Amazon Pay's checkout.js are loaded from the providers only after the
 * visitor chooses them. Framework-neutral DOM code; identical in all four JavaScript starters.
 */
import {
  amazonPayButtonOptions,
  amazonPayScriptUrl,
  availabilityLabel,
  CART_STORAGE_KEY,
  cartCount,
  cartReducer,
  CHECKOUT_STORAGE_KEY,
  COMMERCE_ENDPOINT,
  ecommerceData,
  ecommerceFromQuote,
  emptyCart,
  findVariant,
  formatMoney,
  imageUrl,
  initialSelection,
  itemFromQuoteLine,
  itemFromVariant,
  maxQuantity,
  normalizeQuote,
  optionStates,
  parseCart,
  paypalSdkUrl,
  pollOrderStatus,
  selectOption,
  serializeCart,
  thanksHref,
  type Cart,
  type CartAction,
  type CheckoutSession,
  type EcommerceData,
  type ProductDetail,
  type ProviderId,
  type OrderStatusValue,
  type QuoteProblem,
  type Selection,
} from './commerce';
import { cartHtml, thanksHtml, type CartViewState } from './commerce-html';

export type Track = (event: string, props?: Record<string, unknown>) => void;

const CART_EVENT = 'loomwork:cart';

// --- cart store ---------------------------------------------------------------------------------

export interface CartStore {
  get(): Cart;
  dispatch(action: CartAction): Cart;
  subscribe(fn: (cart: Cart) => void): () => void;
}

/** The cart, kept in `storage` (localStorage). Changes notify this tab and, through `storage` events, others. */
export function cartStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = safeStorage(), target: EventTarget | null = typeof window === 'undefined' ? null : window): CartStore {
  let memory = emptyCart();
  const get = () => (storage ? parseCart(storage.getItem(CART_STORAGE_KEY)) : memory);
  return {
    get,
    dispatch(action) {
      const next = cartReducer(get(), action);
      if (storage) {
        try {
          if (next.lines.length) storage.setItem(CART_STORAGE_KEY, serializeCart(next));
          else storage.removeItem(CART_STORAGE_KEY);
        } catch {
          memory = next;
        }
      } else memory = next;
      target?.dispatchEvent(new CustomEvent(CART_EVENT, { detail: next }));
      return next;
    },
    subscribe(fn) {
      if (!target) return () => {};
      const local = () => fn(get());
      const other = (e: Event) => {
        if ((e as StorageEvent).key === CART_STORAGE_KEY || (e as StorageEvent).key === null) fn(get());
      };
      target.addEventListener(CART_EVENT, local);
      target.addEventListener('storage', other);
      return () => {
        target.removeEventListener(CART_EVENT, local);
        target.removeEventListener('storage', other);
      };
    },
  };
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const track = (t: Track | undefined, event: string, ecommerce: EcommerceData) => {
  try {
    (t ?? (window as unknown as { loomwork?: { track?: Track } }).loomwork?.track)?.(event, { ecommerce });
  } catch {
    /* analytics never breaks the shop */
  }
};

// --- the cart badge -----------------------------------------------------------------------------

/** Every `[data-lw-cart-count]` shows the number of items (hidden when the cart is empty). */
export function mountCartBadges(root: ParentNode = document, store = cartStore()): () => void {
  const paint = (cart: Cart) => {
    const n = cartCount(cart);
    for (const el of root.querySelectorAll<HTMLElement>('[data-lw-cart-count]')) {
      el.textContent = n ? String(n) : '';
      el.hidden = !n;
      el.setAttribute('aria-label', `${n} item${n === 1 ? '' : 's'} in cart`);
    }
  };
  paint(store.get());
  return store.subscribe(paint);
}

// --- the product page ---------------------------------------------------------------------------

/** Show an image in the product gallery; its lightbox link follows. */
function showMain(main: HTMLImageElement, url: string) {
  main.src = url;
  main.closest('a[data-lightbox]')?.setAttribute('href', url);
}

/** Wire the variant picker, gallery and add to cart of a page rendered by `productPageHtml`. */
export function mountProduct(root: HTMLElement, opts: { track?: Track; locale?: string; store?: CartStore } = {}): () => void {
  const dataEl = root.querySelector('[data-lw-product-data]');
  if (!dataEl) return () => {};
  const product = JSON.parse(dataEl.textContent || '{}') as Pick<ProductDetail, 'slug' | 'title' | 'category' | 'variants'>;
  const store = opts.store ?? cartStore();
  const locale = opts.locale ?? document.documentElement.lang ?? 'en';
  const sku = new URLSearchParams(location.search).get('sku');
  let selection: Selection = initialSelection(product.variants, sku);
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel);

  const paint = () => {
    const v = findVariant(product.variants, selection);
    for (const fs of root.querySelectorAll<HTMLFieldSetElement>('[data-lw-option]')) {
      const name = fs.dataset.lwOption!;
      const states = optionStates(product.variants, selection, name);
      for (const input of fs.querySelectorAll<HTMLInputElement>('input[type=radio]')) {
        input.checked = selection[name] === input.value;
        input.closest<HTMLElement>('[data-state]')?.setAttribute('data-state', states[input.value] ?? 'unavailable');
      }
    }
    const price = $<HTMLElement>('[data-lw-price]');
    if (price) price.textContent = v ? formatMoney(v.price, v.currency, locale) : '';
    const compare = $<HTMLElement>('[data-lw-compare]');
    if (compare) {
      const show = !!v?.compare_at_price && v.compare_at_price > v.price;
      compare.hidden = !show;
      compare.textContent = show ? formatMoney(v!.compare_at_price!, v!.currency, locale) : '';
    }
    const avail = $<HTMLElement>('[data-lw-availability]');
    if (avail) avail.textContent = availabilityLabel(v);
    const max = maxQuantity(v);
    const qty = $<HTMLInputElement>('[data-lw-quantity]');
    if (qty) {
      qty.max = String(Math.max(1, max));
      if (Number(qty.value) > max && max > 0) qty.value = String(max);
    }
    const add = $<HTMLButtonElement>('[data-lw-add]');
    if (add) add.disabled = !max;
    const skuInput = $<HTMLInputElement>('[data-lw-sku]');
    if (skuInput) skuInput.value = v?.sku ?? '';
    const image = imageUrl(v?.image);
    const main = $<HTMLImageElement>('[data-lw-main-image]');
    if (image && main) showMain(main, image);
    if (v) {
      const url = new URL(location.href);
      url.searchParams.set('sku', v.sku);
      history.replaceState(history.state, '', url);
    }
  };

  const onChange = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const fs = input.closest<HTMLElement>('[data-lw-option]');
    if (!fs || input.type !== 'radio') return;
    selection = selectOption(product.variants, selection, fs.dataset.lwOption!, input.value);
    paint();
  };
  const onClick = (e: Event) => {
    const thumb = (e.target as HTMLElement).closest<HTMLElement>('[data-lw-thumb]');
    const main = $<HTMLImageElement>('[data-lw-main-image]');
    if (thumb && main) showMain(main, thumb.dataset.lwThumb!);
  };
  const onSubmit = (e: Event) => {
    e.preventDefault();
    const v = findVariant(product.variants, selection);
    const status = $<HTMLElement>('[data-lw-status]');
    if (!v || !maxQuantity(v)) return;
    const qty = Math.max(1, Math.min(maxQuantity(v), Math.floor(Number($<HTMLInputElement>('[data-lw-quantity]')?.value ?? 1)) || 1));
    store.dispatch({ type: 'add', sku: v.sku, quantity: qty });
    track(opts.track, 'add_to_cart', ecommerceData(v.currency, [itemFromVariant(product, v, qty)]));
    if (status) status.innerHTML = `Added to your cart. <a href="/shop/cart">View cart</a>`;
  };

  root.addEventListener('change', onChange);
  root.addEventListener('click', onClick);
  const form = $<HTMLFormElement>('[data-lw-add-to-cart]');
  form?.addEventListener('submit', onSubmit);
  paint();
  const first = findVariant(product.variants, selection);
  if (first) track(opts.track, 'view_item', ecommerceData(first.currency, [itemFromVariant(product, first)]));
  const badges = mountCartBadges(root, store);
  return () => {
    root.removeEventListener('change', onChange);
    root.removeEventListener('click', onClick);
    form?.removeEventListener('submit', onSubmit);
    badges();
  };
}

// --- talking to the site's routes ---------------------------------------------------------------

export interface RouteResponse<T = Record<string, unknown>> {
  status: number;
  body: T & { ok?: boolean; code?: string; message?: string; problems?: QuoteProblem[] };
}

async function post(endpoint: string, path: string, body: unknown, f: typeof fetch = fetch): Promise<RouteResponse> {
  try {
    const res = await f(`${endpoint}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: ((await res.json().catch(() => ({}))) ?? {}) as RouteResponse['body'] };
  } catch {
    return { status: 0, body: { ok: false, code: 'NETWORK', message: 'You appear to be offline. Please check your connection and try again.' } };
  }
}

function loadScript(src: string, attrs: Record<string, string> = {}): Promise<void> {
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${CSS.escape(src)}"]`);
  if (existing?.dataset.loaded === 'true') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = existing ?? document.createElement('script');
    s.addEventListener('load', () => {
      s.dataset.loaded = 'true';
      resolve();
    });
    s.addEventListener('error', () => reject(new Error(`Could not load ${src}`)));
    if (!existing) {
      s.src = src;
      s.async = true;
      for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
      document.head.appendChild(s);
    }
  });
}

declare global {
  interface Window {
    paypal?: { Buttons: (o: Record<string, unknown>) => { render: (el: HTMLElement) => Promise<void> } };
    amazon?: { Pay: { renderButton: (selector: string, o: Record<string, unknown>) => unknown } };
  }
}

// --- the cart page ------------------------------------------------------------------------------

export interface CartPageOptions {
  demo: boolean;
  endpoint?: string;
  track?: Track;
  locale?: string;
  store?: CartStore;
  fetch?: typeof fetch;
  navigate?: (url: string) => void;
}

/**
 * The cart page: quotes the cart through `/api/commerce/quote` on every change, renders lines, problems and the
 * subtotal, and starts checkout through `/api/commerce/checkout`. Stripe and Shopify redirect; PayPal renders its
 * buttons and captures through `/api/commerce/paypal-capture`; Amazon Pay renders its button from the signed payload.
 */
export function mountCart(root: HTMLElement, opts: CartPageOptions): () => void {
  const endpoint = opts.endpoint ?? COMMERCE_ENDPOINT;
  const store = opts.store ?? cartStore();
  const f = opts.fetch ?? fetch.bind(globalThis);
  const navigate = opts.navigate ?? ((url: string) => location.assign(url));
  const state: CartViewState = { status: 'loading', quote: null, demo: opts.demo, locale: opts.locale ?? document.documentElement.lang ?? 'en' };
  let seq = 0;
  let viewed = false;
  let widget: { provider: ProviderId; session: CheckoutSession } | null = null;

  const render = () => {
    root.innerHTML = cartHtml(state);
    if (widget) void renderWidget(widget.provider, widget.session);
  };

  const quote = async (message: string | null = null) => {
    const id = ++seq;
    const cart = store.get();
    state.status = 'loading';
    const r = await post(endpoint, 'quote', { lines: cart.lines }, f);
    if (id !== seq) return;
    if (r.status === 200 && r.body.ok) {
      state.quote = normalizeQuote(r.body.quote);
      state.status = 'ready';
      state.message = message;
      if (!viewed && state.quote.lines.length) {
        viewed = true;
        track(opts.track, 'view_cart', ecommerceFromQuote(state.quote));
      }
    } else {
      state.status = 'error';
      state.message = r.body.message ?? 'Your cart could not be loaded. Please try again.';
    }
    render();
  };

  const change = (action: CartAction) => {
    const before = state.quote?.lines.find((l) => 'sku' in action && l.sku === action.sku);
    const after = cartReducer(store.get(), action);
    const newQty = 'sku' in action ? (after.lines.find((l) => l.sku === action.sku)?.quantity ?? 0) : 0;
    if (before && newQty < before.quantity) {
      track(opts.track, 'remove_from_cart', ecommerceData(state.quote?.currency ?? 'USD', [itemFromQuoteLine(before, before.quantity - newQty)]));
    }
    widget = null;
    store.dispatch(action);
  };

  async function renderWidget(provider: ProviderId, session: CheckoutSession) {
    const el = root.querySelector<HTMLElement>('[data-lw-provider-widget]');
    if (!el || el.dataset.provider === provider) return;
    el.dataset.provider = provider;
    el.innerHTML = '<p class="muted" role="status">Loading the payment button…</p>';
    const q = state.quote!;
    try {
      if (provider === 'paypal' && session.client_id && session.paypal_order_id) {
        await loadScript(paypalSdkUrl(session.client_id, q.currency ?? 'USD'));
        el.innerHTML = '';
        await window.paypal!.Buttons({
          createOrder: () => session.paypal_order_id,
          onApprove: async () => {
            const r = await post(endpoint, 'paypal-capture', { order_id: session.order_id, token: session.token }, f);
            if (r.status === 200 && r.body.ok) navigate(thanksHref(session.order_id, session.token));
            else {
              state.message = r.body.message ?? 'PayPal could not complete the payment.';
              widget = null;
              render();
            }
          },
          onCancel: () => {
            widget = null;
            render();
          },
          onError: () => {
            state.message = 'PayPal could not complete the payment. Please try again.';
            widget = null;
            render();
          },
        }).render(el);
      } else if (provider === 'amazon_pay' && session.amazon_pay) {
        await loadScript(amazonPayScriptUrl(q.currency ?? 'USD'));
        el.innerHTML = '<div id="lw-amazon-pay-button"></div>';
        window.amazon!.Pay.renderButton('#lw-amazon-pay-button', amazonPayButtonOptions(session.amazon_pay, q));
      } else {
        el.innerHTML = '';
      }
    } catch {
      el.innerHTML = '<p class="form-error" role="alert">The payment button could not be loaded. Please try another payment option.</p>';
    }
  }

  const checkout = async (provider: ProviderId) => {
    const q = state.quote;
    if (!q) return;
    state.busy = provider;
    state.message = null;
    widget = null;
    render();
    track(opts.track, 'begin_checkout', ecommerceFromQuote(q, { provider }));
    const r = await post(endpoint, 'checkout', { provider, lines: store.get().lines, locale: state.locale }, f);
    state.busy = null;
    if (r.status === 200 && r.body.ok) {
      const session = r.body.checkout as CheckoutSession;
      try {
        localStorage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify({ order_id: session.order_id, ecommerce: ecommerceFromQuote(q, { provider }) }));
      } catch {
        /* the purchase event just won't have item details */
      }
      if (session.redirect_url) {
        navigate(session.redirect_url);
        return;
      }
      widget = { provider, session };
      render();
      return;
    }
    if (r.status === 409) {
      await quote(r.body.message ?? 'Your cart changed. Please check it and try again.');
      if (state.quote && r.body.problems?.length && !state.quote.problems.length) state.quote.problems = r.body.problems;
      render();
      return;
    }
    state.message = r.body.message ?? 'Checkout could not start. Please try again.';
    if (r.status === 422) await quote(state.message);
    else render();
  };

  const onClick = (e: Event) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-lw-remove],[data-lw-inc],[data-lw-dec],[data-lw-provider]');
    if (!t) return;
    const qty = (sku: string) => store.get().lines.find((l) => l.sku === sku)?.quantity ?? 0;
    if (t.dataset.lwRemove) change({ type: 'remove', sku: t.dataset.lwRemove });
    else if (t.dataset.lwInc) change({ type: 'set', sku: t.dataset.lwInc, quantity: qty(t.dataset.lwInc) + 1 });
    else if (t.dataset.lwDec) change({ type: 'set', sku: t.dataset.lwDec, quantity: qty(t.dataset.lwDec) - 1 });
    else if (t.dataset.lwProvider) void checkout(t.dataset.lwProvider as ProviderId);
  };
  const onChange = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.dataset.lwQty) change({ type: 'set', sku: input.dataset.lwQty, quantity: Number(input.value) });
  };

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  const unsubscribe = store.subscribe(() => void quote());
  void quote();
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    unsubscribe();
  };
}

// --- the thanks page ----------------------------------------------------------------------------

/** Poll `/api/commerce/order-status` until the order is settled; on paid, empty the cart and track the purchase. */
export function mountThanks(root: HTMLElement, opts: { endpoint?: string; track?: Track; store?: CartStore; fetch?: typeof fetch; intervalMs?: number; timeoutMs?: number } = {}): () => void {
  const endpoint = opts.endpoint ?? COMMERCE_ENDPOINT;
  const f = opts.fetch ?? fetch.bind(globalThis);
  const store = opts.store ?? cartStore();
  const params = new URLSearchParams(location.search);
  const order = params.get('order') ?? '';
  const token = params.get('token') ?? '';
  let stopped = false;
  root.innerHTML = thanksHtml('checking');
  void pollOrderStatus(
    async () => {
      if (stopped) return { fatal: true };
      const res = await f(`${endpoint}/order-status?order=${encodeURIComponent(order)}&token=${encodeURIComponent(token)}`, { headers: { Accept: 'application/json' } });
      if (res.status === 400 || res.status === 404) return { fatal: true };
      if (!res.ok) return null;
      const body = (await res.json()) as { status?: OrderStatusValue };
      return { status: body.status };
    },
    { intervalMs: opts.intervalMs, timeoutMs: opts.timeoutMs }
  ).then((result) => {
    if (stopped) return;
    root.innerHTML = thanksHtml(result);
    if (result === 'paid') {
      let pending: { order_id?: string; ecommerce?: EcommerceData } | null = null;
      try {
        pending = JSON.parse(localStorage.getItem(CHECKOUT_STORAGE_KEY) ?? 'null');
        localStorage.removeItem(CHECKOUT_STORAGE_KEY);
      } catch {
        pending = null;
      }
      store.dispatch({ type: 'clear' });
      if (pending?.ecommerce && pending.order_id === order) track(opts.track, 'purchase', { ...pending.ecommerce, transaction_id: order });
    }
  });
  return () => {
    stopped = true;
  };
}
