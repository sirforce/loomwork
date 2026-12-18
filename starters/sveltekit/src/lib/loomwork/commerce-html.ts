/**
 * Commerce markup (spec 057) as HTML strings, so every starter renders the same shop: the product listing, the
 * product page (gallery, variant picker, add to cart, related products, JSON-LD), and the cart and thanks pages
 * that `commerce-dom.ts` drives in the browser. Framework-neutral; identical in all four JavaScript starters.
 */
import { sanitizeCmsHtml } from './sanitize';
import {
  availabilityLabel,
  checkoutView,
  formatMoney,
  formatPriceRange,
  imageUrl,
  initialSelection,
  findVariant,
  jsonLdText,
  maxQuantity,
  optionAxes,
  optionStates,
  problemsBySku,
  productJsonLd,
  productPath,
  PROVIDER_LABELS,
  DEMO_STORE_NOTICE,
  SHOP_PATH,
  CART_PATH,
  thanksText,
  type PageMeta,
  type PollResult,
  type ProductCategory,
  type ProductDetail,
  type ProductSummary,
  type ProviderId,
  type Quote,
} from './commerce';
import { lightboxLinkOpen } from './lightbox';

export const DEMO_PRODUCT_NOTICE = 'Fictitious, for demonstration only';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);

const slugId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';

function img(url: string | null, alt: string, attrs = '') {
  return url ? `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async"${attrs}>` : '';
}

function priceHtml(p: Pick<ProductSummary, 'price_range'>, locale: string) {
  return p.price_range ? `<p class="shop-card__price">${esc(formatPriceRange(p.price_range, locale))}</p>` : '';
}

/** One product in a grid. */
export function productCardHtml(p: Pick<ProductSummary, 'slug' | 'title' | 'images' | 'price_range'> & { summary?: string | null }, opts: { locale?: string; demo?: boolean } = {}) {
  const locale = opts.locale ?? 'en';
  const image = p.images?.[0];
  return `<li class="shop-card"><a href="${esc(productPath(p.slug))}" class="shop-card__link">${image ? `<span class="shop-card__media">${img(image.url, image.alt ?? '')}</span>` : ''}<span class="shop-card__title">${esc(p.title)}</span></a>${priceHtml(p, locale)}${p.summary ? `<p class="shop-card__summary muted">${esc(p.summary)}</p>` : ''}${opts.demo ? `<p class="demo-notice">${DEMO_PRODUCT_NOTICE}</p>` : ''}</li>`;
}

export interface ShopListOptions {
  title?: string;
  products: ProductSummary[];
  meta: PageMeta;
  page: number;
  categories: ProductCategory[];
  category: string | null;
  locale?: string;
  demo?: boolean;
}

const listHref = (category: string | null, page: number) => {
  const q = new URLSearchParams();
  if (category) q.set('category', category);
  if (page > 1) q.set('page', String(page));
  const s = q.toString();
  return s ? `${SHOP_PATH}?${s}` : SHOP_PATH;
};

/** Categories from a page of products (when the CMS has no category list to offer). */
export function categoriesFrom(products: ProductSummary[]): ProductCategory[] {
  const seen = new Map<string, ProductCategory>();
  for (const p of products) if (p.category && !seen.has(p.category.slug)) seen.set(p.category.slug, p.category);
  return [...seen.values()];
}

/** /shop: title, category filter, product grid and pagination. */
export function shopListHtml(o: ShopListOptions): string {
  const locale = o.locale ?? 'en';
  const filter = o.categories.length
    ? `<nav class="shop-filter" aria-label="Categories"><ul role="list"><li><a href="${SHOP_PATH}"${!o.category ? ' aria-current="page"' : ''}>All</a></li>${o.categories
        .map((c) => `<li><a href="${esc(listHref(c.slug, 1))}"${o.category === c.slug ? ' aria-current="page"' : ''}>${esc(c.title)}</a></li>`)
        .join('')}</ul></nav>`
    : '';
  const grid = o.products.length
    ? `<ul class="shop-grid" role="list">${o.products.map((p) => productCardHtml(p, { locale, demo: o.demo })).join('')}</ul>`
    : `<p class="muted">No products in this category yet.</p>`;
  const pager =
    o.meta.previous_page || o.meta.next_page
      ? `<nav class="pagination" aria-label="Pages">${o.meta.previous_page ? `<a rel="prev" href="${esc(listHref(o.category, o.meta.previous_page))}">Previous</a>` : ''}<span>Page ${o.page}</span>${o.meta.next_page ? `<a rel="next" href="${esc(listHref(o.category, o.meta.next_page))}">Next</a>` : ''}</nav>`
      : '';
  return `<div class="shop" data-lw-shop><div class="shop__head"><h1>${esc(o.title ?? 'Shop')}</h1><a class="button button--secondary" href="${CART_PATH}">View cart <span data-lw-cart-count></span></a></div>${o.demo ? `<p class="demo-notice" role="note">${esc(DEMO_STORE_NOTICE)}</p>` : ''}${filter}${grid}${pager}</div>`;
}

/** The variants and product facts the browser controller needs, as JSON in the page. */
export function productData(p: ProductDetail) {
  return { slug: p.slug, title: p.title, category: p.category, variants: p.variants };
}

/** /shop/<slug>: gallery, title, price, variant picker, quantity, add to cart, description, related, JSON-LD. */
export function productPageHtml(p: ProductDetail, opts: { url: string; locale?: string; demo?: boolean; sku?: string | null; brand?: string | null }): string {
  const locale = opts.locale ?? 'en';
  const selection = initialSelection(p.variants, opts.sku);
  const variant = findVariant(p.variants, selection) ?? p.variants[0] ?? null;
  const images = [...(p.images ?? [])];
  const mainUrl = imageUrl(variant?.image) ?? images[0]?.url ?? null;
  // The main image opens the lightbox; hidden links list every image so it browses the whole gallery (lightbox.ts).
  const group = `product-${slugId(p.slug)}`;
  const mainAlt = images[0]?.alt || p.title;
  const zoomList = images
    .map((i) => `<a hidden href="${esc(i.url)}" data-lightbox data-lightbox-group="${group}" data-lightbox-caption="${esc(i.alt || p.title)}"></a>`)
    .join('');
  const gallery = `<div class="product__gallery">${
    mainUrl
      ? `<div class="product__image">${lightboxLinkOpen({ src: mainUrl, alt: mainAlt }, { always: true, group })}${img(mainUrl, mainAlt, ' data-lw-main-image')}</a>${zoomList}</div>`
      : ''
  }${
    images.length > 1
      ? `<ul class="product__thumbs" role="list">${images
          .map((i, n) => `<li><button type="button" class="product__thumb" data-lw-thumb="${esc(i.url)}" aria-label="Show image ${n + 1}">${img(i.url, '')}</button></li>`)
          .join('')}</ul>`
      : ''
  }</div>`;
  const axes = optionAxes(p.variants);
  const picker = axes
    .map((axis) => {
      const states = optionStates(p.variants, selection, axis.name);
      const id = `opt-${slugId(axis.name)}`;
      return `<fieldset class="product__option" data-lw-option="${esc(axis.name)}"><legend>${esc(axis.name.charAt(0).toUpperCase() + axis.name.slice(1))}</legend>${axis.values
        .map((v, n) => {
          const state = states[v];
          return `<label class="product__choice" data-state="${state}"><input type="radio" name="${esc(id)}" value="${esc(v)}" id="${esc(`${id}-${n}`)}"${selection[axis.name] === v ? ' checked' : ''}> <span>${esc(v)}</span>${state === 'sold_out' ? ' <small>(sold out)</small>' : ''}</label>`;
        })
        .join('')}</fieldset>`;
    })
    .join('');
  const max = maxQuantity(variant);
  const price = variant
    ? `<p class="product__price"><span data-lw-price>${esc(formatMoney(variant.price, variant.currency, locale))}</span> <s class="muted" data-lw-compare${variant.compare_at_price && variant.compare_at_price > variant.price ? '' : ' hidden'}>${variant.compare_at_price ? esc(formatMoney(variant.compare_at_price, variant.currency, locale)) : ''}</s></p>`
    : '';
  const buy = variant
    ? `<form class="product__buy" data-lw-add-to-cart><div class="product__options">${picker}</div><p class="product__availability" data-lw-availability>${esc(availabilityLabel(variant))}</p><p><label for="lw-qty">Quantity</label> <input id="lw-qty" name="quantity" type="number" inputmode="numeric" min="1" max="${Math.max(1, max)}" value="1" data-lw-quantity></p><p><button type="submit" class="button button--primary" data-lw-add${max ? '' : ' disabled'}>Add to cart</button></p><p class="product__status" role="status" aria-live="polite" data-lw-status></p><input type="hidden" name="sku" value="${esc(variant.sku)}" data-lw-sku></form>`
    : '<p class="muted">This product is not available.</p>';
  const related = p.related?.length
    ? `<section class="product__related" aria-labelledby="related-heading"><h2 id="related-heading">You might also like</h2><ul class="shop-grid" role="list">${p.related.map((r) => productCardHtml(r, { locale, demo: opts.demo })).join('')}</ul></section>`
    : '';
  const ld = `<script type="application/ld+json">${jsonLdText(productJsonLd(p, { url: opts.url, brand: opts.brand, demo: opts.demo }))}</script>`;
  return `<article class="product" data-lw-product><p class="breadcrumbs"><a href="${SHOP_PATH}">Shop</a>${p.category ? ` / <a href="${esc(listHref(p.category.slug, 1))}">${esc(p.category.title)}</a>` : ''}</p><div class="product__layout">${gallery}<div class="product__info"><h1>${esc(p.title)}</h1>${opts.demo ? `<p class="demo-notice">${DEMO_PRODUCT_NOTICE}</p>` : ''}${price}${p.summary ? `<p class="product__summary">${esc(p.summary)}</p>` : ''}${buy}<p><a href="${CART_PATH}">View cart <span data-lw-cart-count></span></a></p></div></div>${p.description ? `<div class="product__description prose">${sanitizeCmsHtml(p.description)}</div>` : ''}${related}<script type="application/json" data-lw-product-data>${jsonLdText(productData(p))}</script>${ld}</article>`;
}

// --- the cart (rendered in the browser from localStorage and the quote) ----------------------------

export interface CartViewState {
  status: 'loading' | 'ready' | 'error';
  quote: Quote | null;
  /** A message for the whole cart (errors from the quote or checkout). */
  message?: string | null;
  /** The provider whose checkout is starting. */
  busy?: ProviderId | null;
  demo: boolean;
  locale?: string;
}

/** The cart page body: lines with quantity and remove, problems, subtotal, demo notice and checkout buttons. */
export function cartHtml(s: CartViewState): string {
  const locale = s.locale ?? 'en';
  const head = '<h1>Your cart</h1>';
  const message = s.message ? `<p class="form-error cart__message" role="alert">${esc(s.message)}</p>` : '';
  if (s.status === 'loading' && !s.quote) return `${head}<p class="muted" role="status">Loading your cart…</p>`;
  const q = s.quote;
  if (!q || q.lines.length === 0) {
    const leftovers = q?.problems.length ? `<ul class="cart__problems">${q.problems.map((p) => `<li>${esc(p.sku)}: ${esc(problemsBySku([p])[p.sku]?.[0])} <button type="button" class="link-button" data-lw-remove="${esc(p.sku)}">Remove</button></li>`).join('')}</ul>` : '';
    return `${head}${message}${leftovers}<p>Your cart is empty.</p><p><a class="button button--primary" href="${SHOP_PATH}">Continue shopping</a></p>`;
  }
  const problems = problemsBySku(q.problems);
  const currency = q.currency ?? 'USD';
  const lines = q.lines
    .map((l) => {
      const issues = problems[l.sku] ?? [];
      const name = l.product_slug ? `<a href="${esc(productPath(l.product_slug))}">${esc(l.title)}</a>` : esc(l.title);
      return `<li class="cart-line" data-sku="${esc(l.sku)}"><span class="cart-line__media">${img(l.image ?? null, '')}</span><div class="cart-line__info"><p class="cart-line__title">${name}</p>${l.variant_title ? `<p class="muted">${esc(l.variant_title)}</p>` : ''}<p class="muted">${esc(formatMoney(l.unit_price, currency, locale))} each</p>${issues.map((m) => `<p class="form-error" role="alert">${esc(m)}</p>`).join('')}</div><div class="cart-line__qty"><button type="button" class="button button--secondary" data-lw-dec="${esc(l.sku)}" aria-label="One fewer ${esc(l.title)}">−</button><label class="visually-hidden" for="qty-${esc(slugId(l.sku))}">Quantity of ${esc(l.title)}</label><input id="qty-${esc(slugId(l.sku))}" type="number" inputmode="numeric" min="0" max="99" value="${l.quantity}" data-lw-qty="${esc(l.sku)}"><button type="button" class="button button--secondary" data-lw-inc="${esc(l.sku)}" aria-label="One more ${esc(l.title)}">+</button></div><p class="cart-line__total">${esc(formatMoney(l.total, currency, locale))}</p><button type="button" class="link-button" data-lw-remove="${esc(l.sku)}">Remove</button></li>`;
    })
    .join('');
  const orphan = q.problems.filter((p) => !q.lines.some((l) => l.sku === p.sku));
  const orphanHtml = orphan.length
    ? `<ul class="cart__problems">${orphan.map((p) => `<li role="alert">${p.sku ? `${esc(p.sku)}: ` : ''}${esc(problemsBySku([p])[p.sku || '']?.[0])}${p.sku ? ` <button type="button" class="link-button" data-lw-remove="${esc(p.sku)}">Remove</button>` : ''}</li>`).join('')}</ul>`
    : '';
  const view = checkoutView(q, s.demo);
  const notice = view.demoNotice
    ? `<div class="demo-notice cart__demo" role="note"><p><strong>${esc(DEMO_STORE_NOTICE)}</strong></p>${view.instructions.length ? `<ul>${view.instructions.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}</div>`
    : view.testMode
      ? `<div class="cart__test" role="note"><p><strong>Test mode:</strong> no real payment is taken.</p><ul>${view.instructions.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`
      : '';
  const buttons = view.providers.length
    ? `<div class="cart__checkout" data-lw-checkout><div class="cart__buttons">${view.providers
        .map((p) => `<button type="button" class="button ${p === view.providers[0] ? 'button--primary' : 'button--secondary'}" data-lw-provider="${p}"${s.busy ? ' disabled' : ''}>${s.busy === p ? 'Starting checkout…' : esc(PROVIDER_LABELS[p])}</button>`)
        .join('')}</div><div class="cart__widget" data-lw-provider-widget></div></div>`
    : view.blocked
      ? `<p class="form-error" role="alert">${esc(view.blocked)}</p>`
      : q.problems.length
        ? '<p class="muted">Fix the items above to check out.</p>'
        : '';
  return `${head}${message}<ul class="cart" role="list">${lines}</ul>${orphanHtml}<p class="cart__subtotal">Subtotal <strong>${esc(formatMoney(q.subtotal, currency, locale))}</strong></p><p class="muted">Taxes and shipping, if any, are added at checkout.</p>${notice}${buttons}<p><a href="${SHOP_PATH}">Continue shopping</a></p>`;
}

/** The thanks page body for a polling state. */
export function thanksHtml(result: PollResult | 'checking'): string {
  const t = thanksText(result);
  const again = result === 'failed' || result === 'canceled' ? `<p><a class="button button--primary" href="${CART_PATH}">Back to your cart</a></p>` : `<p><a class="button button--secondary" href="${SHOP_PATH}">Continue shopping</a></p>`;
  return `<h1>${esc(t.title)}</h1><p role="status" aria-live="polite">${esc(t.message)}</p>${again}`;
}

/** Server markup for the cart and thanks pages, before the browser takes over. */
export const cartShellHtml = (demo: boolean) => `<div class="cart-page" data-lw-cart data-demo="${demo ? 'true' : 'false'}">${cartHtml({ status: 'loading', quote: null, demo })}</div>`;
export const thanksShellHtml = () => `<div class="thanks-page" data-lw-thanks>${thanksHtml('checking')}</div>`;
