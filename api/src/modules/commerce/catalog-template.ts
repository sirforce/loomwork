/**
 * The "Commerce catalog" content template (spec 057 §1): the `products` and `product-categories` collections.
 * Catalog content is ordinary content (editors, SEO, references, media, locales, transfer). Prices are integer
 * minor units with an ISO 4217 currency per variant.
 *
 * A copy lives in samples/tools/templates/commerce-schema.json for the sample sets (a test keeps them equal).
 */
export const PRODUCTS_KEY = 'products';
export const CATEGORIES_KEY = 'product-categories';

export interface TemplateField {
  name: string;
  key: string;
  type: string;
  required?: boolean;
  multiple?: boolean;
  default?: unknown;
  options?: string[];
  min?: number;
  format?: string;
  reference_type?: 'page' | 'collection';
  collection_key?: string;
  fields?: TemplateField[];
}

export interface TemplateCollection {
  key: string;
  name: string;
  schema: { fields: TemplateField[]; seo: Record<string, unknown> };
}

export const VARIANT_FIELDS: TemplateField[] = [
  { name: 'SKU', key: 'sku', type: 'short_text', required: true },
  { name: 'Title', key: 'title', type: 'short_text' },
  {
    name: 'Options',
    key: 'options',
    type: 'repeater',
    fields: [
      { name: 'Option', key: 'name', type: 'short_text', required: true },
      { name: 'Value', key: 'value', type: 'short_text', required: true },
    ],
  },
  { name: 'Price', key: 'price', type: 'number', required: true, min: 0, format: 'money' },
  { name: 'Compare-at price', key: 'compare_at_price', type: 'number', min: 0, format: 'money' },
  { name: 'Currency (ISO 4217, e.g. USD)', key: 'currency', type: 'short_text', required: true },
  { name: 'Stock (blank for untracked)', key: 'stock', type: 'number', min: 0 },
  { name: 'Weight (g)', key: 'weight_grams', type: 'number', min: 0 },
  { name: 'Image', key: 'image', type: 'media' },
  { name: 'Shopify variant id', key: 'shopify_variant_id', type: 'short_text' },
];

export const CATALOG_COLLECTIONS: TemplateCollection[] = [
  {
    key: CATEGORIES_KEY,
    name: 'Product categories',
    schema: {
      fields: [
        { name: 'Title', key: 'title', type: 'short_text', required: true },
        { name: 'Slug', key: 'slug', type: 'short_text', required: true },
        { name: 'Description', key: 'description', type: 'long_text' },
        { name: 'Image', key: 'image', type: 'media' },
      ],
      seo: {
        url_pattern: '/shop/category/{fields.slug}',
        title_template: '{fields.title} | {site_name}',
        schema_type: 'CollectionPage',
        json_ld_map: { name: 'fields.title', description: 'fields.description' },
        og_type: 'website',
        sitemap: { include: true, changefreq: 'weekly', priority: 0.6 },
        description_field: 'fields.description',
        image_field: 'fields.image',
      },
    },
  },
  {
    key: PRODUCTS_KEY,
    name: 'Products',
    schema: {
      fields: [
        { name: 'Title', key: 'title', type: 'short_text', required: true },
        { name: 'Slug', key: 'slug', type: 'short_text', required: true },
        { name: 'Summary', key: 'summary', type: 'long_text' },
        { name: 'Description', key: 'description', type: 'wysiwyg' },
        { name: 'Images', key: 'images', type: 'media', multiple: true },
        { name: 'Image alt text', key: 'image_alt', type: 'short_text' },
        { name: 'Category', key: 'category', type: 'reference', reference_type: 'collection', collection_key: CATEGORIES_KEY },
        { name: 'Related products', key: 'related', type: 'reference', reference_type: 'collection', collection_key: PRODUCTS_KEY, multiple: true },
        { name: 'Status', key: 'status', type: 'dropdown', options: ['active', 'archived'], default: 'active' },
        { name: 'Variants', key: 'variants', type: 'repeater', fields: VARIANT_FIELDS },
      ],
      seo: {
        url_pattern: '/shop/{fields.slug}',
        title_template: '{fields.title} | {site_name}',
        schema_type: 'Product',
        json_ld_map: { name: 'fields.title', description: 'fields.summary', image: 'fields.images' },
        og_type: 'product',
        sitemap: { include: true, changefreq: 'weekly', priority: 0.8 },
        description_field: 'fields.summary',
        image_field: 'fields.images',
      },
    },
  },
];

/** Fields the commerce view reads from another key when a collection already has it (an existing shop). */
export const FIELD_ALIASES: Record<string, string[]> = { title: ['name'], images: ['image'], image_alt: ['image'] };

/**
 * Merge the template into an existing schema: fields the schema lacks are added as optional (never removed or
 * changed), and the variants repeater gains any missing variant fields. A field whose alias exists (`name` for
 * `title`, `image` for `images`) is not added. Returns null when nothing is missing.
 */
export function mergeTemplateSchema(existing: unknown, template: TemplateCollection['schema']): Record<string, unknown> | null {
  const current = (existing && typeof existing === 'object' ? existing : {}) as { fields?: TemplateField[]; seo?: unknown };
  const fields = Array.isArray(current.fields) ? [...current.fields] : [];
  let changed = false;
  for (const t of template.fields) {
    const i = fields.findIndex((f) => f?.key === t.key);
    if (i === -1) {
      if ((FIELD_ALIASES[t.key] ?? []).some((a) => fields.some((f) => f?.key === a))) continue;
      const { required: _required, ...optional } = t;
      fields.push(optional);
      changed = true;
    } else if (t.type === 'repeater' && fields[i]!.type === 'repeater') {
      const sub = Array.isArray(fields[i]!.fields) ? [...fields[i]!.fields!] : [];
      const missing = (t.fields ?? []).filter((tf) => !sub.some((f) => f?.key === tf.key));
      if (missing.length) {
        fields[i] = { ...fields[i]!, fields: [...sub, ...missing] };
        changed = true;
      }
    }
  }
  const seo = current.seo ?? template.seo;
  if (!current.seo) changed = true;
  return changed ? { ...current, fields, seo } : null;
}
