import 'server-only';
import { commerceClient, getCollection, getIndex } from './cms';
import { config } from './config';
import { CART_PATH, productPath, RESERVED_SHOP_SLUGS, SHOP_PAGE_SIZE, SHOP_PATH, THANKS_PATH, type ProductCategory } from './loomwork/commerce';
import { cartShellHtml, categoriesFrom, productPageHtml, shopListHtml, thanksShellHtml } from './loomwork/commerce-html';
import { sanitizeCmsHtml } from './loomwork/html';
import { productSeo, siteChrome, siteSeo } from './loomwork/site-pages';
import { shareView, type Chrome, type ShareView } from './loomwork/page-model';
import type { ResolvedSeo } from './loomwork/seo';

export type ShopKind = 'list' | 'product' | 'cart' | 'thanks';

export interface ShopPage {
  kind: ShopKind;
  html: string;
  chrome: Chrome;
  seo: ResolvedSeo;
  demo: boolean;
  /** Product pages: the share bar, when the site shares products (spec 062). */
  share?: ShareView;
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/** Categories from the CMS's `product_categories` collection, or from the products shown. */
async function categories(locale: string): Promise<ProductCategory[]> {
  const items = await getCollection('product_categories', locale).catch(() => []);
  return items
    .map((i) => (i as { fields?: Record<string, unknown> }).fields ?? (i as unknown as Record<string, unknown>))
    .filter((f) => typeof f.slug === 'string' && typeof f.title === 'string')
    .map((f) => ({ slug: String(f.slug), title: String(f.title) }));
}

/**
 * A /shop page (default locale only): the listing, a product, the cart or the thanks page. Null means "not a shop
 * page": the CMS has no catalog (the content at /shop renders instead) or the product doesn't exist (404).
 */
export async function loadShop(lang: string, rest: string[], search: Record<string, string | string[] | undefined>): Promise<ShopPage | null | 'content'> {
  const index = await getIndex();
  if (!index.commerce) return 'content';
  if (lang !== index.defaultLocale || rest.length > 1) return null;
  const demo = config.demo;
  const path = rest.length ? `${SHOP_PATH}/${rest[0]}` : SHOP_PATH;
  const chrome = siteChrome(index, path, demo, config.demoLinks);
  const api = commerceClient();
  const slug = rest[0] ? decodeURIComponent(rest[0]) : null;
  if (!slug) {
    const page = Math.max(1, Math.floor(Number(one(search.page) ?? 1)) || 1);
    const category = one(search.category);
    const list = await api.products({ category, page, pageSize: SHOP_PAGE_SIZE });
    const cats = (await categories(index.defaultLocale)) || [];
    return {
      kind: 'list',
      demo,
      chrome,
      seo: siteSeo(index, { title: 'Shop', path: SHOP_PATH, demo, description: `Products from ${index.name}.`, noindex: !!category || page > 1 }),
      html: shopListHtml({ products: list.data, meta: list.meta, page, categories: cats.length ? cats : categoriesFrom(list.data), category, locale: index.defaultLocale, demo }),
    };
  }
  if (slug === 'cart') {
    return { kind: 'cart', demo, chrome, seo: siteSeo(index, { title: 'Your cart', path: CART_PATH, demo, noindex: true }), html: cartShellHtml(demo) };
  }
  if (slug === 'thanks') {
    return { kind: 'thanks', demo, chrome, seo: siteSeo(index, { title: 'Order status', path: THANKS_PATH, demo, noindex: true }), html: thanksShellHtml() };
  }
  if (RESERVED_SHOP_SLUGS.has(slug)) return null;
  const product = await api.product(slug);
  if (!product) return null;
  const url = `${(index.baseUrl || config.siteUrl).replace(/\/+$/, '')}${productPath(product.slug)}`;
  const seo = productSeo(index, product, { demo });
  const share = shareView(index.site, 'products', seo, productPath(product.slug), product.title);
  return {
    kind: 'product',
    demo,
    chrome,
    seo,
    ...(share && { share }),
    html: productPageHtml(
      { ...product, description: product.description ? sanitizeCmsHtml(product.description) : product.description },
      { url, locale: index.defaultLocale, demo, sku: one(search.sku), brand: index.name }
    ),
  };
}
