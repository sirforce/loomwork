import { visibleRelated } from '../visitor-access/access.js';
/**
 * The commerce view of the catalog collections (spec 057 §2): published products with flattened variants,
 * availability and price ranges. Read straight from the `products` and `product-categories` collections.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { localizationService } from '../localization/localization.service.js';
import { loadSeoContext } from '../seo/site.service.js';
import { itemSubject, resolveSubject } from '../seo/seo-items.js';
import { mediaDetails, withMedia } from '../seo/seo-media.js';
import { withCards } from '../share-cards/lookup.js';
import { CATEGORIES_KEY, PRODUCTS_KEY } from './catalog-template.js';
import { CURRENCY_RE } from './money.js';

export interface CatalogVariant {
  sku: string;
  title: string;
  options: Record<string, string>;
  price: number;
  compare_at_price: number | null;
  currency: string;
  in_stock: boolean;
  stock: number | null;
  image: string | null;
  weight_grams: number | null;
  shopify_variant_id: string | null;
}

export interface CatalogImage {
  url: string;
  alt: string;
  /** Product detail only (spec 063): size, credit and licence from the media library, when known. */
  width?: number;
  height?: number;
  credit?: string;
  creator?: string;
  creator_url?: string;
  license?: string;
  license_url?: string;
  acquire_license_page?: string;
}

export interface CatalogProduct {
  id: number;
  itemId: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  images: CatalogImage[];
  categoryRef: number | null;
  relatedRefs: number[];
  status: 'active' | 'archived';
  variants: CatalogVariant[];
  /** For SEO resolution of the detail view */
  source: { id: string; numericId: number; accessMode?: 'PUBLIC' | 'RESTRICTED'; publishedAt: Date | null; updatedAt: Date; schema: Prisma.JsonValue; fields: Prisma.JsonValue; seo: Prisma.JsonValue | null; locale: string };
}

export interface CatalogCategory {
  id: number;
  slug: string;
  title: string;
}

export interface Catalog {
  products: CatalogProduct[];
  categories: Map<number, CatalogCategory>;
}

export interface PriceRange {
  min: number;
  max: number;
  currency: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const int = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : null;
};

/** Options as stored (a repeater of { name, value }, or an object) to a plain object. */
export function optionsOf(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(value)) {
    for (const row of value) {
      const r = isObject(row) && isObject(row.fields) ? row.fields : row;
      if (isObject(r) && str(r.name) && r.value !== undefined && r.value !== null) out[str(r.name)!] = String(r.value);
    }
  } else if (isObject(value)) {
    for (const [k, v] of Object.entries(value)) if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

/** One variant row to a catalog variant, or null when it has no SKU, a bad price or a bad currency. */
export function normalizeVariant(row: unknown, productTitle: string): CatalogVariant | null {
  const r = isObject(row) && isObject(row.fields) ? row.fields : row;
  if (!isObject(r)) return null;
  const sku = str(r.sku);
  const price = int(r.price);
  const currency = str(r.currency)?.toUpperCase() ?? null;
  if (!sku || price === null || price < 0 || !currency || !CURRENCY_RE.test(currency)) return null;
  const options = optionsOf(r.options);
  const stockRaw = r.stock === '' || r.stock === null || r.stock === undefined ? null : int(r.stock);
  const stock = stockRaw === null ? null : Math.max(0, stockRaw);
  const compare = int(r.compare_at_price);
  return {
    sku,
    title: str(r.title) ?? (Object.keys(options).length ? Object.values(options).join(' / ') : productTitle),
    options,
    price,
    compare_at_price: compare !== null && compare > 0 ? compare : null,
    currency,
    in_stock: stock === null || stock > 0,
    stock,
    image: str(r.image),
    weight_grams: int(r.weight_grams),
    shopify_variant_id: str(r.shopify_variant_id),
  };
}

/** Product images: `images` (a list), else `image` and `gallery` (an existing shop's fields). */
export function imagesOf(fields: Record<string, unknown>, title: string): CatalogImage[] {
  const alt = str(fields.image_alt) ?? title;
  const urls: string[] = [];
  const add = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(add);
    else if (str(v) && !urls.includes(str(v)!)) urls.push(str(v)!);
  };
  if (Array.isArray(fields.images) ? fields.images.length : str(fields.images)) add(fields.images);
  else {
    add(fields.image);
    add(fields.gallery);
  }
  return urls.map((url) => ({ url, alt }));
}

const refOf = (v: unknown): number | null => {
  if (isObject(v) && isObject(v.meta)) return int(v.meta.id);
  return int(v);
};

export function normalizeProduct(
  item: { id: string; numericId: number; accessMode?: 'PUBLIC' | 'RESTRICTED'; publishedAt: Date | null; updatedAt: Date },
  version: { fields: Prisma.JsonValue; seo: Prisma.JsonValue | null; locale: string },
  schema: Prisma.JsonValue
): CatalogProduct | null {
  const fields = isObject(version.fields) ? version.fields : {};
  const title = str(fields.title) ?? str(fields.name);
  const slug = str(fields.slug);
  if (!title || !slug) return null;
  const variants = (Array.isArray(fields.variants) ? fields.variants : [])
    .map((v) => normalizeVariant(v, title))
    .filter((v): v is CatalogVariant => v !== null);
  return {
    id: item.numericId,
    itemId: item.id,
    slug,
    title,
    summary: str(fields.summary),
    description: str(fields.description),
    images: imagesOf(fields, title),
    categoryRef: refOf(fields.category),
    relatedRefs: (Array.isArray(fields.related) ? fields.related : []).map(refOf).filter((n): n is number => n !== null),
    status: fields.status === 'archived' ? 'archived' : 'active',
    variants,
    source: { id: item.id, numericId: item.numericId, ...(item.accessMode && { accessMode: item.accessMode }), publishedAt: item.publishedAt, updatedAt: item.updatedAt, schema, fields: version.fields, seo: version.seo, locale: version.locale },
  };
}

/** Lowest and highest price in the first variant's currency (a product normally has one currency). */
export function priceRange(variants: CatalogVariant[]): PriceRange | null {
  const first = variants[0];
  if (!first) return null;
  const prices = variants.filter((v) => v.currency === first.currency).map((v) => v.price);
  return { min: Math.min(...prices), max: Math.max(...prices), currency: first.currency };
}

/** Published items of a collection with their (locale or default locale) published version. */
async function publishedItems(organizationId: string, key: string, locale: string, defaultLocale: string) {
  const collection = await prisma.collection.findUnique({ where: { key_organizationId: { key, organizationId } } });
  if (!collection) return { collection: null, items: [] };
  const items = await prisma.collectionItem.findMany({
    // Spec 073: a product this reader may not see is not in the catalog: not listed, not related, not for sale
    where: { organizationId, collectionId: collection.id, status: 'PUBLISHED', deletedAt: null, ...visibleRelated() },
    include: { versions: { where: { isDraft: false, locale: { in: [...new Set([locale, defaultLocale])] } }, orderBy: { versionNumber: 'desc' } } },
    orderBy: { numericId: 'asc' },
  });
  return {
    collection,
    items: items
      .map((item) => ({ item, version: item.versions.find((v) => v.locale === locale) ?? item.versions.find((v) => v.locale === defaultLocale) }))
      .filter((x): x is { item: (typeof items)[number]; version: NonNullable<(typeof items)[number]['versions'][number]> } => !!x.version),
  };
}

/** Every published product (active and archived) and the categories. */
export async function loadCatalog(organizationId: string, opts: { locale?: string | undefined } = {}): Promise<Catalog> {
  const { default_locale: defaultLocale } = await localizationService.getLocaleSettings(organizationId);
  const locale = opts.locale ?? defaultLocale;
  const [products, categories] = await Promise.all([
    publishedItems(organizationId, PRODUCTS_KEY, locale, defaultLocale),
    publishedItems(organizationId, CATEGORIES_KEY, locale, defaultLocale),
  ]);
  const cats = new Map<number, CatalogCategory>();
  for (const { item, version } of categories.items) {
    const f = isObject(version.fields) ? version.fields : {};
    const title = str(f.title) ?? str(f.name);
    const slug = str(f.slug);
    if (title && slug) cats.set(item.numericId, { id: item.numericId, slug, title });
  }
  return {
    products: products.items
      .map(({ item, version }) => normalizeProduct(item, version, products.collection!.schema))
      .filter((p): p is CatalogProduct => p !== null),
    categories: cats,
  };
}

/** SKU -> product and variant, for quotes. */
export function variantIndex(catalog: Catalog): Map<string, { product: CatalogProduct; variant: CatalogVariant }> {
  const map = new Map<string, { product: CatalogProduct; variant: CatalogVariant }>();
  for (const product of catalog.products) {
    for (const variant of product.variants) if (!map.has(variant.sku)) map.set(variant.sku, { product, variant });
  }
  return map;
}

// --- Public views (the fixed contract) ----------------------------------------------------------

const publicVariant = (v: CatalogVariant) => ({
  sku: v.sku,
  title: v.title,
  options: v.options,
  price: v.price,
  compare_at_price: v.compare_at_price,
  currency: v.currency,
  in_stock: v.in_stock,
  stock: v.stock,
  image: v.image,
});

export function productSummary(p: CatalogProduct, catalog: Catalog) {
  const category = p.categoryRef !== null ? catalog.categories.get(p.categoryRef) : undefined;
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    summary: p.summary,
    images: p.images,
    category: category ? { slug: category.slug, title: category.title } : null,
    price_range: priceRange(p.variants),
    variants: p.variants.map(publicVariant),
  };
}

const sellable = (p: CatalogProduct) => p.status === 'active' && p.variants.length > 0;

export function listProducts(catalog: Catalog, query: { category?: string | undefined; page?: number; pageSize?: number }) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  let products = catalog.products.filter(sellable);
  if (query.category) {
    const cat = [...catalog.categories.values()].find((c) => c.slug === query.category);
    products = cat ? products.filter((p) => p.categoryRef === cat.id) : [];
  }
  const count = products.length;
  const slice = products.slice((page - 1) * pageSize, page * pageSize);
  return {
    data: slice.map((p) => productSummary(p, catalog)),
    meta: {
      count,
      previous_page: page > 1 ? page - 1 : null,
      next_page: page * pageSize < count ? page + 1 : null,
    },
  };
}

export async function productDetail(organizationId: string, catalog: Catalog, slug: string) {
  const p = catalog.products.find((x) => x.slug === slug && sellable(x));
  if (!p) return null;
  const byId = new Map(catalog.products.map((x) => [x.id, x]));
  const related = p.relatedRefs
    .map((id) => byId.get(id))
    .filter((r): r is CatalogProduct => !!r && sellable(r) && r.id !== p.id)
    .map((r) => ({ slug: r.slug, title: r.title, images: r.images, price_range: priceRange(r.variants) }));
  // The product's generated share card, when it has no image of its own (spec 070)
  const ctx = await withCards(await withMedia(await loadSeoContext(organizationId), organizationId, [p.images, p.source.fields, p.source.seo]), organizationId, 'collection_item', [p.source.id]);
  const media = ctx.media ?? (() => null);
  const subject = itemSubject(
    // (accessMode: a restricted product is noindex, spec 073)
    { id: p.source.id, numericId: p.source.numericId, ...(p.source.accessMode && { accessMode: p.source.accessMode }), publishedAt: p.source.publishedAt, updatedAt: p.source.updatedAt, collection: { key: PRODUCTS_KEY, schema: p.source.schema } },
    { fields: p.source.fields, seo: p.source.seo }
  );
  return {
    ...productSummary(p, catalog),
    // Credit and licence for each image, so a site's own Product JSON-LD can describe it (spec 063)
    images: p.images.map((img) => ({ ...img, ...mediaDetails(media(img.url)) })),
    description: p.description,
    related,
    seo: resolveSubject(ctx, subject, p.source.locale, [p.source.locale]),
  };
}
