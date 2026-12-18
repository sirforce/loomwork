/**
 * The /shop pages (spec 057): the listing, a product, the cart and the thanks page. The markup comes from the shared
 * core (`commerce-html.ts`); the browser controller (`commerce-dom.ts`) takes over in `Shop.astro`.
 */
import { commerceClient, dataSource, demo, demoLinks, getIndex, siteUrl } from './cms';
import type { Link } from './loomwork/content';
import { CART_PATH, productPath, RESERVED_SHOP_SLUGS, SHOP_PAGE_SIZE, SHOP_PATH, THANKS_PATH, type CommerceApi, type ProductCategory } from './loomwork/commerce';
import { cartShellHtml, categoriesFrom, productPageHtml, shopListHtml, thanksShellHtml } from './loomwork/commerce-html';
import { sanitizeCmsHtml } from './loomwork/html';
import { shareView, type Chrome, type DataSource, type ShareView } from './loomwork/page-model';
import type { ResolvedSeo } from './loomwork/seo';
import type { SiteIndex } from './loomwork/site-index';
import { productSeo, siteChrome, siteSeo } from './loomwork/site-pages';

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

export interface ShopDeps {
  index: SiteIndex;
  api: Pick<CommerceApi, 'products' | 'product'>;
  collection: DataSource['collection'];
  demo: boolean;
  siteUrl: string;
  /** Demo sites: the footer's "More demos". */
  demoLinks?: Link[];
}

/** Categories from the CMS's `product_categories` collection, if it has one. */
async function categories(collection: DataSource['collection'], locale: string): Promise<ProductCategory[]> {
  const items = await collection('product_categories', locale).catch(() => []);
  return items
    .map((i) => (i as { fields?: Record<string, unknown> }).fields ?? (i as unknown as Record<string, unknown>))
    .filter((f) => typeof f.slug === 'string' && typeof f.title === 'string')
    .map((f) => ({ slug: String(f.slug), title: String(f.title) }));
}

/**
 * A /shop page. `'content'` means the CMS has no catalog (the content at that URL renders instead); null means a 404.
 * `rest` is the path below /shop.
 */
export async function buildShopPage(rest: string[], search: URLSearchParams, d: ShopDeps): Promise<ShopPage | null | 'content'> {
  const { index, api, demo, demoLinks } = d;
  if (!index.commerce) return 'content';
  if (rest.length > 1) return null;
  const path = rest.length ? `${SHOP_PATH}/${rest[0]}` : SHOP_PATH;
  const chrome = siteChrome(index, path, demo, demoLinks);
  const slug = rest[0] ? decodeURIComponent(rest[0]) : null;
  if (!slug) {
    const page = Math.max(1, Math.floor(Number(search.get('page') ?? 1)) || 1);
    const category = search.get('category');
    const list = await api.products({ category, page, pageSize: SHOP_PAGE_SIZE });
    const cats = await categories(d.collection, index.defaultLocale);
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
  const url = `${(index.baseUrl || d.siteUrl).replace(/\/+$/, '')}${productPath(product.slug)}`;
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
      { url, locale: index.defaultLocale, demo, sku: search.get('sku'), brand: index.name }
    ),
  };
}

/** The shop page for a request, with this site's index, read key and settings. */
export async function loadShop(rest: string[], search: URLSearchParams): Promise<ShopPage | null | 'content'> {
  return buildShopPage(rest, search, { index: await getIndex(), api: commerceClient(), collection: dataSource(false).collection, demo, demoLinks, siteUrl });
}
