/** Spec 057: money, catalog normalisation, quotes, sealing, the template, order helpers. */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { currencyExponent, fromDecimalString, toDecimalString } from '../../../src/modules/commerce/money.js';
import { imagesOf, listProducts, normalizeProduct, normalizeVariant, optionsOf, priceRange, type Catalog } from '../../../src/modules/commerce/catalog.js';
import { parseLines, quoteLines, publicLine } from '../../../src/modules/commerce/quote.js';
import { open, seal } from '../../../src/modules/commerce/secret-box.js';
import { CATALOG_COLLECTIONS, mergeTemplateSchema } from '../../../src/modules/commerce/catalog-template.js';
import { canTransition, eventMessage, hashOrderToken, normalizeAddress, providerUrl, tokenMatches } from '../../../src/modules/commerce/orders.js';
import { fillUrl } from '../../../src/modules/commerce/checkout.js';
import { redact } from '../../../src/modules/commerce/providers/http.js';

const item = (numericId: number) => ({ id: `item${numericId}`, numericId, publishedAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-02') });
const product = (numericId: number, fields: Record<string, unknown>) =>
  normalizeProduct(item(numericId), { fields: fields as never, seo: null, locale: 'en' }, {} as never)!;

const guji = product(1, {
  title: 'Ethiopia Guji',
  slug: 'ethiopia-guji',
  summary: 'Peach and jasmine.',
  images: ['https://media.test/guji.png'],
  category: 7,
  status: 'active',
  variants: [
    { sku: 'EO-GUJI-340-WB', options: [{ name: 'size', value: '340 g' }, { name: 'grind', value: 'Whole bean' }], price: 1800, currency: 'usd', stock: 40 },
    { sku: 'EO-GUJI-1KG-WB', options: [{ name: 'size', value: '1 kg' }, { name: 'grind', value: 'Whole bean' }], price: 5200, compare_at_price: 5600, currency: 'USD', stock: 0 },
    { sku: 'EO-GUJI-340-GR', title: 'Ground', price: 1800, currency: 'USD', stock: '' },
  ],
});
const archived = product(2, { title: 'Old blend', slug: 'old-blend', status: 'archived', variants: [{ sku: 'OLD-1', price: 1000, currency: 'USD' }] });
const euro = product(3, { title: 'Euro mug', slug: 'euro-mug', variants: [{ sku: 'MUG-EU', price: 1500, currency: 'EUR', stock: 3 }] });
const catalog: Catalog = { products: [guji, archived, euro], categories: new Map([[7, { id: 7, slug: 'single-origin', title: 'Single origin' }]]) };

describe('money', () => {
  it('converts between minor units and decimal strings per currency', () => {
    expect(toDecimalString(1800, 'USD')).toBe('18.00');
    expect(toDecimalString(5, 'USD')).toBe('0.05');
    expect(toDecimalString(500, 'JPY')).toBe('500');
    expect(currencyExponent('BHD')).toBe(3);
    expect(fromDecimalString('18.00', 'USD')).toBe(1800);
    expect(fromDecimalString('18.5', 'USD')).toBe(1850);
    expect(fromDecimalString('500', 'JPY')).toBe(500);
    expect(fromDecimalString('18.005', 'USD')).toBeNull();
    expect(fromDecimalString('abc', 'USD')).toBeNull();
  });
});

describe('catalog normalisation', () => {
  it('flattens variants with options, availability and a default title', () => {
    expect(guji.title).toBe('Ethiopia Guji');
    expect(guji.variants[0]).toMatchObject({ sku: 'EO-GUJI-340-WB', title: '340 g / Whole bean', options: { size: '340 g', grind: 'Whole bean' }, currency: 'USD', in_stock: true, stock: 40, compare_at_price: null });
    expect(guji.variants[1]).toMatchObject({ in_stock: false, stock: 0, compare_at_price: 5600 });
    expect(guji.variants[2]).toMatchObject({ title: 'Ground', stock: null, in_stock: true });
    expect(priceRange(guji.variants)).toEqual({ min: 1800, max: 5200, currency: 'USD' });
  });

  it('drops variants without a SKU, an integer price or an ISO currency', () => {
    expect(normalizeVariant({ price: 100, currency: 'USD' }, 'x')).toBeNull();
    expect(normalizeVariant({ sku: 'A', price: 'free', currency: 'USD' }, 'x')).toBeNull();
    expect(normalizeVariant({ sku: 'A', price: 100, currency: 'dollars' }, 'x')).toBeNull();
    expect(normalizeVariant({ fields: { sku: 'A', price: 100, currency: 'USD' } }, 'x')).toMatchObject({ sku: 'A', title: 'x' });
  });

  it('reads an existing shop\'s name, image and gallery fields', () => {
    const p = product(9, { name: 'Daybreak', slug: 'daybreak', image: 'https://m/a.png', image_alt: 'A bag', gallery: ['https://m/b.jpg'], variants: [] });
    expect(p.title).toBe('Daybreak');
    expect(p.images).toEqual([{ url: 'https://m/a.png', alt: 'A bag' }, { url: 'https://m/b.jpg', alt: 'A bag' }]);
    expect(imagesOf({ images: [] , image: 'https://m/c.png' }, 'T')).toEqual([{ url: 'https://m/c.png', alt: 'T' }]);
    expect(optionsOf({ size: '1 kg' })).toEqual({ size: '1 kg' });
  });

  it('lists active products with variants, filters by category and pages', () => {
    const all = listProducts(catalog, {});
    expect(all.data.map((p) => p.slug)).toEqual(['ethiopia-guji', 'euro-mug']);
    expect(all.data[0]).toMatchObject({ id: 1, category: { slug: 'single-origin', title: 'Single origin' }, price_range: { min: 1800, max: 5200, currency: 'USD' } });
    expect(Object.keys(all.data[0]!.variants[0]!)).toEqual(['sku', 'title', 'options', 'price', 'compare_at_price', 'currency', 'in_stock', 'stock', 'image']);
    expect(listProducts(catalog, { category: 'single-origin' }).meta.count).toBe(1);
    expect(listProducts(catalog, { category: 'nope' }).data).toEqual([]);
    expect(listProducts(catalog, { page: 1, pageSize: 1 }).meta).toEqual({ count: 2, previous_page: null, next_page: 2 });
  });
});

describe('quotes', () => {
  it('re-prices lines from the catalog and merges duplicate SKUs', () => {
    const q = quoteLines(catalog, [{ sku: 'EO-GUJI-340-WB', quantity: 1 }, { sku: 'EO-GUJI-340-WB', quantity: 1 }]);
    expect(q.problems).toEqual([]);
    expect(q.currency).toBe('USD');
    expect(q.subtotal).toBe(3600);
    expect(publicLine(q.lines[0]!)).toEqual({ sku: 'EO-GUJI-340-WB', quantity: 2, unit_price: 1800, total: 3600, title: 'Ethiopia Guji', variant_title: '340 g / Whole bean', image: 'https://media.test/guji.png', product_slug: 'ethiopia-guji' });
  });

  it('reports every kind of problem', () => {
    const q = quoteLines(catalog, [
      { sku: 'EO-GUJI-340-WB', quantity: 50 },
      { sku: 'EO-GUJI-1KG-WB', quantity: 1 },
      { sku: 'NOPE', quantity: 1 },
      { sku: 'OLD-1', quantity: 1 },
      { sku: 'MUG-EU', quantity: 1 },
      { sku: 'EO-GUJI-340-GR', quantity: 0 },
      { sku: 'EO-GUJI-340-GR', quantity: 1.5 },
    ]);
    const codes = Object.fromEntries(q.problems.map((p) => [p.sku, p]));
    expect(codes['EO-GUJI-340-WB']).toMatchObject({ code: 'OUT_OF_STOCK', available: 40 });
    expect(codes['EO-GUJI-1KG-WB']).toMatchObject({ code: 'OUT_OF_STOCK', available: 0 });
    expect(codes.NOPE!.code).toBe('UNKNOWN_SKU');
    expect(codes['OLD-1']!.code).toBe('ARCHIVED');
    expect(codes['MUG-EU']!.code).toBe('MIXED_CURRENCY');
    expect(codes['EO-GUJI-340-GR']!.code).toBe('QUANTITY');
    expect(q.lines.map((l) => l.sku)).toEqual(['EO-GUJI-340-WB', 'EO-GUJI-1KG-WB']);
  });

  it('validates the body shape', () => {
    expect(() => parseLines({ lines: 'x' })).toThrow();
    expect(() => parseLines({ lines: [{ sku: '', quantity: 1 }] })).toThrow();
    expect(parseLines({ lines: [] })).toEqual([]);
  });
});

describe('sealing (COMMERCE_SECRET_KEY)', () => {
  it('round-trips, uses a fresh IV, and fails with another key or a tampered value', () => {
    const env = { COMMERCE_SECRET_KEY: 'one' } as NodeJS.ProcessEnv;
    const a = seal('sk_test_123', env);
    expect(a).not.toContain('sk_test_123');
    expect(seal('sk_test_123', env)).not.toBe(a);
    expect(open(a, env)).toBe('sk_test_123');
    expect(() => open(a, { COMMERCE_SECRET_KEY: 'two' } as NodeJS.ProcessEnv)).toThrow();
    const parts = a.split('.');
    expect(() => open([parts[0], parts[1], parts[2], 'AAAA'].join('.'), env)).toThrow();
    expect(() => seal('x', { NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow(/COMMERCE_SECRET_KEY/);
  });
});

describe('catalog template', () => {
  it('has products with a variants repeater and money-formatted prices', () => {
    const products = CATALOG_COLLECTIONS.find((c) => c.key === 'products')!;
    const variants = products.schema.fields.find((f) => f.key === 'variants')!;
    expect(variants.type).toBe('repeater');
    expect(variants.fields!.map((f) => f.key)).toEqual(['sku', 'title', 'options', 'price', 'compare_at_price', 'currency', 'stock', 'weight_grams', 'image', 'shopify_variant_id']);
    expect(variants.fields!.find((f) => f.key === 'price')!.format).toBe('money');
  });

  it('merges into an existing schema without removing or duplicating fields', () => {
    const existing = { fields: [{ key: 'name', name: 'Name', type: 'short_text', required: true }, { key: 'image', name: 'Image', type: 'media' }, { key: 'variants', name: 'V', type: 'repeater', fields: [{ key: 'sku', name: 'SKU', type: 'short_text' }] }] };
    const merged = mergeTemplateSchema(existing, CATALOG_COLLECTIONS[1]!.schema) as { fields: Array<{ key: string; required?: boolean; fields?: Array<{ key: string }> }>; seo: unknown };
    const keys = merged.fields.map((f) => f.key);
    expect(keys).not.toContain('title'); // name stands in
    expect(keys).not.toContain('images'); // image stands in
    expect(keys).toEqual(expect.arrayContaining(['name', 'image', 'slug', 'status', 'category', 'variants']));
    expect(merged.fields.find((f) => f.key === 'slug')!.required).toBeUndefined();
    expect(merged.fields.find((f) => f.key === 'variants')!.fields!.map((f) => f.key)).toContain('price');
    expect(mergeTemplateSchema(merged, CATALOG_COLLECTIONS[1]!.schema)).toBeNull();
  });

  it('matches the sample sets\' copy (samples/tools/templates/commerce-schema.json)', () => {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../samples/tools/templates/commerce-schema.json');
    const copy = JSON.parse(fs.readFileSync(file, 'utf8')) as { collections: unknown };
    expect(copy.collections).toEqual(JSON.parse(JSON.stringify(CATALOG_COLLECTIONS)));
  });
});

describe('orders', () => {
  it('follows the state machine', () => {
    expect(canTransition('pending', 'paid')).toBe(true);
    expect(canTransition('pending', 'refunded')).toBe(false);
    expect(canTransition('paid', 'refunded')).toBe(true);
    expect(canTransition('paid', 'failed')).toBe(false);
    expect(canTransition('failed', 'paid')).toBe(true);
    expect(canTransition('refunded', 'paid')).toBe(false);
    expect(canTransition('canceled', 'paid')).toBe(false);
  });

  it('checks tokens by hash', () => {
    const order = { tokenHash: hashOrderToken('abc') };
    expect(tokenMatches(order, 'abc')).toBe(true);
    expect(tokenMatches(order, 'abd')).toBe(false);
    expect(tokenMatches(order, undefined)).toBe(false);
  });

  it('normalises provider addresses', () => {
    expect(normalizeAddress({ line1: '1 Main', city: 'Portland', state: 'OR', postal_code: '97201', country: 'US' }, 'Ada')).toEqual({ name: 'Ada', line1: '1 Main', line2: null, city: 'Portland', region: 'OR', postal_code: '97201', country: 'US', phone: null });
    expect(normalizeAddress({ address_line_1: '2 High', admin_area_2: 'Leeds', admin_area_1: 'WY', postal_code: 'LS1', country_code: 'GB' })).toMatchObject({ line1: '2 High', city: 'Leeds', region: 'WY', country: 'GB' });
    expect(normalizeAddress({ name: 'Bo', address1: '3 Rue', city: 'Lyon', zip: '69001', country_code: 'FR', phone: '+33' })).toMatchObject({ name: 'Bo', line1: '3 Rue', postal_code: '69001', phone: '+33' });
    expect(normalizeAddress({ addressLine1: '4 Way', city: 'Seattle', stateOrRegion: 'WA', postalCode: '98101', countryCode: 'US', phoneNumber: '1' })).toMatchObject({ line1: '4 Way', region: 'WA', postal_code: '98101', country: 'US', phone: '1' });
    expect(normalizeAddress(null)).toBeNull();
  });

  it('links to the provider dashboards', () => {
    const base = { providerRef: null, testMode: true, providerData: {} };
    expect(providerUrl({ ...base, provider: 'stripe', providerData: { payment_intent: 'pi_1' } })).toBe('https://dashboard.stripe.com/test/payments/pi_1');
    expect(providerUrl({ ...base, provider: 'paypal', providerData: { capture_id: 'C1' } })).toBe('https://www.sandbox.paypal.com/activity/payment/C1');
    expect(providerUrl({ ...base, provider: 'shopify', providerRef: '123' }, { shopifyDomain: 'demo.myshopify.com' })).toBe('https://demo.myshopify.com/admin/orders/123');
    expect(providerUrl({ ...base, provider: 'amazon_pay', providerData: { charge_permission_id: 'S01-1' } }, { amazonRegion: 'eu' })).toContain('sellercentral-europe.amazon.com');
    expect(eventMessage('status_changed', { from: 'pending', to: 'paid' })).toBe('Status changed from pending to paid.');
  });

  it('fills success URL placeholders, also URL-encoded', () => {
    expect(fillUrl('https://s.test/thanks/{ORDER_ID}?token={TOKEN}', 'o1', 't/1')).toBe('https://s.test/thanks/o1?token=t%2F1');
    expect(fillUrl('https://s.test/t?o=%7BORDER_ID%7D', 'o1', 't')).toBe('https://s.test/t?o=o1');
  });

  it('redacts keys from provider messages', () => {
    expect(redact('Invalid API Key provided: sk_test_****1234 and Bearer abc.def')).toBe('Invalid API Key provided: [redacted] and Bearer [redacted]');
  });
});

describe('collection schemas', () => {
  it('accept repeaters with nested fields and keep extra properties such as format', async () => {
    const { collectionSchemaDefinition } = await import('../../../src/modules/admin/collections.routes.js');
    const parsed = collectionSchemaDefinition.parse(CATALOG_COLLECTIONS[1]!.schema) as { fields: Array<{ key: string; name?: string; fields?: Array<{ key: string; format?: string }> }> };
    const variants = parsed.fields.find((f) => f.key === 'variants')!;
    expect(variants.fields!.find((f) => f.key === 'price')!.format).toBe('money');
    expect(parsed.fields[0]!.name).toBe('Title');
    expect(() => collectionSchemaDefinition.parse({ fields: [{ key: 'x', type: 'component' }] })).toThrow();
  });
});
