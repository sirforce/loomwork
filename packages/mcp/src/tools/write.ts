import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CollectionSchema, PageTypeSchema, SchemaField } from '@loomwork-cms/client';
import { z } from 'zod';
import { type Context, findCollectionItem, localeArg, locator, requireLocator, type Locator } from '../context.js';
import { capResult, MAX_PAGE_SIZE, ToolInputError, run } from '../result.js';
import { getItem } from './read.js';

/** Largest file upload_media accepts as base64 (decoded bytes). Larger files: upload from a URL. */
export const MAX_BASE64_BYTES = 10 * 1024 * 1024;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIELD_KEY = /^[a-z][a-z0-9_]*$/;

const COLLECTION_FIELD_TYPES = [
  'short_text',
  'long_text',
  'wysiwyg',
  'number',
  'date',
  'dropdown',
  'boolean',
  'media',
  'reference',
  'repeater',
] as const;
const PAGE_FIELD_TYPES = [...COLLECTION_FIELD_TYPES, 'component', 'component_picker'] as const;

/**
 * One field. Unknown properties are refused, never dropped (spec 079). Nested fields are described loosely here,
 * because not every client reads a schema that contains itself; `checkFields` holds them to the same shape.
 */
const fieldShape = (types: readonly [string, ...string[]]) =>
  z.strictObject({
    key: z.string().min(1).max(100).regex(FIELD_KEY).describe('Field key: lowercase, starts with a letter, a-z 0-9 _.'),
    type: z.enum(types).describe('Field type.'),
    name: z.string().max(200).optional().describe('What editors see above the field.'),
    description: z.string().max(1000).optional().describe('Help text for editors.'),
    placeholder: z.string().max(200).optional(),
    required: z.boolean().optional(),
    default: z.unknown().optional(),
    maxLength: z.number().int().positive().optional().describe('Text fields: the most characters.'),
    multiple: z.boolean().optional().describe('Allow several values (media, reference).'),
    allowedTypes: z.array(z.string()).optional().describe('Media fields: the file types offered.'),
    reference_type: z.enum(['page', 'collection']).optional().describe('Reference fields: what they point to.'),
    page_type: z.string().optional().describe('Reference to pages: the page type slug.'),
    collection_key: z.string().optional().describe('Reference to collection items: the collection key.'),
    reference: z.string().optional().describe('Older schemas only; use reference_type.'),
    options: z.array(z.union([z.string(), z.strictObject({ label: z.string(), value: z.string() })])).optional().describe('Dropdown fields: the choices.'),
    min: z.number().optional(),
    max: z.number().optional(),
    format: z.string().max(50).optional().describe('Number fields: "money" for an integer in minor units.'),
    currency: z.string().max(10).optional().describe('Money fields: the default currency code.'),
    fields: z.array(z.record(z.string(), z.unknown())).optional().describe('Repeater fields: the fields of each entry, shaped like this one.'),
  });

const collectionField = fieldShape(COLLECTION_FIELD_TYPES);
const pageTypeField = fieldShape(PAGE_FIELD_TYPES).extend({
  component: z.string().optional().describe('Component fields: the key of the component in `components`.'),
  components: z.array(z.string()).optional().describe('Component pickers: the keys of the components it offers.'),
});
type FieldInput = z.infer<typeof pageTypeField>;

const componentsArg = z
  .record(
    z.string().regex(/^[a-z][a-z0-9_-]*$/),
    z.strictObject({
      name: z.string().max(200).optional(),
      description: z.string().max(1000).optional(),
      fields: z.array(z.record(z.string(), z.unknown())).describe('The fields of the component, shaped like `fields`.'),
    })
  )
  .describe('The components (blocks) that component fields and pickers of this type use, by key, e.g. { "hero": { "name": "Hero", "fields": [...] } }.');
type Components = z.infer<typeof componentsArg>;

/** Spec 073: who among a site's visitors may read an item */
const accessArg = z.object({
  mode: z.enum(['public', 'restricted']).describe('public: everyone. restricted: only visitors with one of the tags.'),
  tags: z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,49}$/)).max(20).optional().describe('Access tags (lower-case letters, digits, - and _). Left out: the item keeps the tags it has.'),
});

const seoConfig = z
  .record(z.string(), z.unknown())
  .optional()
  .describe('SEO defaults for the type, e.g. { "url_pattern": "/blog/{slug}/", "schema_type": "Article" }.');

const W = { readOnlyHint: false, openWorldHint: false } as const;

interface KnownNames {
  pageTypes: string[];
  collections: string[];
  components?: string[];
}

/** Check a field list, nested fields included, before sending it: shape, duplicates, options, references. */
export function checkFields(fields: unknown[], model: KnownNames, self: { kind: 'page_type' | 'collection'; id: string }, at = ''): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const shape = self.kind === 'collection' ? collectionField : pageTypeField;
  for (const [i, raw] of fields.entries()) {
    const key = (raw as { key?: unknown } | null)?.key;
    const name = `${at}${typeof key === 'string' ? key : `[${i}]`}`;
    const parsed = shape.safeParse(raw);
    if (!parsed.success) {
      errors.push(...parsed.error.issues.map((issue) => `${name}: ${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`));
      continue;
    }
    const f: FieldInput = parsed.data;
    if (seen.has(f.key)) errors.push(`duplicate field key "${name}"`);
    seen.add(f.key);
    if (f.type === 'dropdown' && !f.options?.length) errors.push(`${name}: dropdown fields need options`);
    if (f.type === 'reference') {
      if (!f.reference_type) errors.push(`${name}: reference fields need reference_type ("page" or "collection")`);
      if (f.reference_type === 'page' && f.page_type && f.page_type !== '*') {
        const ok = model.pageTypes.includes(f.page_type) || (self.kind === 'page_type' && self.id === f.page_type);
        if (!ok) errors.push(`${name}: page type "${f.page_type}" does not exist`);
      }
      if (f.reference_type === 'collection') {
        if (!f.collection_key) errors.push(`${name}: collection references need collection_key`);
        else {
          const ok = model.collections.includes(f.collection_key) || (self.kind === 'collection' && self.id === f.collection_key);
          if (!ok) errors.push(`${name}: collection "${f.collection_key}" does not exist`);
        }
      }
    }
    for (const c of [...(f.component ? [f.component] : []), ...(f.components ?? [])]) {
      if (!model.components?.includes(c)) errors.push(`${name}: component "${c}" is not defined in components`);
    }
    if (f.fields) errors.push(...checkFields(f.fields, model, self, `${name}.`));
  }
  return errors;
}

/** A whole page type: its fields and the fields of its components. */
function checkPageType(fields: unknown[], components: Components, model: KnownNames, slug: string): string[] {
  const known = { ...model, components: Object.keys(components) };
  const self = { kind: 'page_type', id: slug } as const;
  return [...checkFields(fields, known, self), ...Object.entries(components).flatMap(([key, c]) => checkFields(c.fields, known, self, `component ${key}.`))];
}

/** What a stored type already points at. Something it names may have been deleted since; keeping it is no mistake. */
function namedIn(fields: unknown): { pageTypes: string[]; collections: string[] } {
  const out = { pageTypes: [] as string[], collections: [] as string[] };
  for (const f of Array.isArray(fields) ? (fields as Array<Partial<FieldInput> | null>) : []) {
    if (f?.page_type) out.pageTypes.push(f.page_type);
    if (f?.collection_key) out.collections.push(f.collection_key);
    const nested = namedIn(f?.fields);
    out.pageTypes.push(...nested.pageTypes);
    out.collections.push(...nested.collections);
  }
  return out;
}

async function loadModel(ctx: Context) {
  const [pageTypes, collections] = await Promise.all([ctx.client.schema.pageTypes(), ctx.client.schema.collections()]);
  return { pageTypes, collections };
}

const names = (m: { pageTypes: PageTypeSchema[]; collections: CollectionSchema[] }) => ({
  pageTypes: m.pageTypes.map((t) => t.slug),
  collections: m.collections.map((c) => c.key),
});

function invalid(errors: string[]): never {
  throw new ToolInputError(`Not sent: the definition has problems.\n- ${errors.join('\n- ')}`);
}

/** Field keys a draft sets that the type does not define, and required fields it leaves empty (creation only). */
function checkContentFields(fields: Record<string, unknown>, schema: SchemaField[] | undefined, creating: boolean): string[] {
  if (!schema) return [];
  const known = new Set(schema.map((f) => f.key));
  const errors = Object.keys(fields)
    .filter((k) => !known.has(k))
    .map((k) => `unknown field "${k}" (known: ${[...known].join(', ') || 'none'})`);
  if (creating) {
    for (const f of schema) {
      const v = fields[f.key];
      if (f.required && (v === undefined || v === null || v === '')) errors.push(`required field "${f.key}" is missing`);
    }
  }
  return errors;
}

function contentPath(l: Locator): string {
  const seg = encodeURIComponent;
  if (l.type === 'page') return `/pages/${seg(l.page_type || '*')}/${seg(l.slug!)}/`;
  if (l.type === 'post') return `/posts/${seg(l.slug!)}/`;
  return `/content/${seg(l.collection!)}/${l.id}/`;
}

async function currentStatus(ctx: Context, l: Locator, locale: string | undefined): Promise<string | undefined> {
  if (l.type === 'collection_item') {
    // Items carry no status: one the read key can see is live
    const live = await findCollectionItem(ctx.client, l.collection!, l.id!, { locale });
    if (live) return 'published';
    if (!(await findCollectionItem(ctx.previewClient ?? ctx.client, l.collection!, l.id!, { locale, preview: true }))) {
      throw new ToolInputError(`No item ${l.id} in collection "${l.collection}".`);
    }
    return 'draft';
  }
  const item = (await getItem(ctx, l, { locale, levels: 1, preview: true })) as { status?: string };
  return item.status;
}

async function resolveForm(ctx: Context, form: string, tool: string): Promise<{ id: string; key: string }> {
  const res = await ctx.api.call<{ data: Array<{ id: string; key: string }> }>('/admin/forms/', { key: 'write', tool });
  const hit = (res?.data ?? []).find((f) => f.id === form || f.key === form);
  if (!hit) throw new ToolInputError(`No form "${form}". Use list_forms (status: "all") to see the forms.`);
  return hit;
}

const confirmArg = z
  .literal(true)
  .describe('Must be true, and only after the user has explicitly agreed to this action in the conversation.');

export function registerWriteTools(server: McpServer, ctx: Context): void {
  const call = ctx.api.call;

  // --- Content model --------------------------------------------------------------------------------------

  server.registerTool(
    'create_page_type',
    {
      title: 'Create a page type',
      description:
        'Creates a page type (a schema for pages, e.g. "service" or "landing"). The definition is validated first (field keys, types, dropdown options, references to existing page types and collections); nothing is sent when it fails. ' +
        'Call describe_content_model first. Changes the content model for everyone in this environment: describe the planned type to the user and get agreement before calling. ' +
        'Prefer creating it in the development environment, then moving it with export_content.',
      inputSchema: {
        name: z.string().min(1).max(255).describe('Display name, e.g. "Service".'),
        slug: z.string().min(1).max(255).regex(SLUG).describe('URL-safe slug, e.g. "service".'),
        fields: z.array(pageTypeField).max(100).describe('The fields, in editor order.'),
        components: componentsArg.optional(),
        seo: seoConfig,
      },
      annotations: { title: 'Create a page type', ...W, destructiveHint: false, idempotentHint: false },
    },
    async (a) =>
      run(async () => {
        const model = await loadModel(ctx);
        if (model.pageTypes.some((t) => t.slug === a.slug)) invalid([`a page type "${a.slug}" already exists; use update_page_type`]);
        const errors = checkPageType(a.fields, a.components ?? {}, names(model), a.slug);
        if (errors.length) invalid(errors);
        const res = await call<{ data: PageTypeSchema }>('/admin/page-types/', {
          method: 'POST',
          key: 'write',
          tool: 'create_page_type',
          body: { name: a.name, slug: a.slug, schema: { fields: a.fields, ...(a.components && { components: a.components }), ...(a.seo && { seo: a.seo }) } },
        });
        return { created: res.data };
      }, ctx.maxChars)
  );

  server.registerTool(
    'update_page_type',
    {
      title: 'Update a page type',
      description:
        'Renames a page type or replaces its field list, components and/or SEO settings. `fields` and `components`, when given, each REPLACE the whole list: include everything you keep (get it from describe_content_model). What you leave out of the call stays as it is. ' +
        'A removed field is retired: its values leave the pages and the API, and can be restored later. To change a key and keep the values, use renames; sites that read the old key must then change. When fields or components would be removed or renamed the tool refuses unless confirm is true; ask the user first and name them. Validated before sending.',
      inputSchema: {
        slug: z.string().min(1).describe('The page type to change.'),
        name: z.string().min(1).max(255).optional().describe('New display name.'),
        fields: z.array(pageTypeField).max(100).optional().describe('The complete new field list.'),
        components: componentsArg.optional(),
        seo: seoConfig,
        renames: z.record(z.string(), z.string()).optional().describe('Fields whose key changes: the path in the type as it is ("price", "days.place", "components.hero.headline") → the new key, which `fields` or `components` must already have. The stored values move with them. Without it, a field with a new key counts as one removed and another added.'),
        confirm: z.boolean().optional().describe('Set true only after the user agreed to removing or renaming the listed fields or components.'),
      },
      annotations: { title: 'Update a page type', ...W, destructiveHint: true, idempotentHint: true },
    },
    async (a) =>
      run(async () => {
        const model = await loadModel(ctx);
        const current = model.pageTypes.find((t) => t.slug === a.slug);
        if (!current) throw new ToolInputError(`No page type "${a.slug}". Use describe_content_model to see the page types.`);
        const existing = (current.schema?.fields ?? []) as FieldInput[];
        const existingComponents = current.schema?.components as Components | undefined;
        const fields = a.fields ?? existing;
        const components = a.components ?? existingComponents;
        if (a.fields || a.components) {
          const known = names(model);
          for (const list of [existing, ...Object.values(existingComponents ?? {}).map((c) => c.fields)]) {
            const stored = namedIn(list);
            known.pageTypes.push(...stored.pageTypes);
            known.collections.push(...stored.collections);
          }
          const errors = checkPageType(fields, components ?? {}, known, a.slug);
          if (errors.length) invalid(errors);
          const quoted = (keys: string[]) => keys.map((k) => `"${k}"`).join(', ');
          const goneFields = existing.map((f) => f.key).filter((k) => !fields.some((f) => f.key === k) && !(k in (a.renames ?? {})));
          const goneComponents = Object.keys(existingComponents ?? {}).filter((k) => !(k in (components ?? {})));
          if ((goneFields.length || goneComponents.length) && a.confirm !== true) {
            const what = [goneFields.length && `fields ${quoted(goneFields)}`, goneComponents.length && `components ${quoted(goneComponents)}`].filter(Boolean).join(' and ');
            throw new ToolInputError(
              `This would remove ${what} from "${a.slug}" (${current.page_count} pages). ` +
                'Their values leave the pages; they are kept and can be restored. Ask the user; if they agree, call again with confirm: true.'
            );
          }
        }
        const renames = Object.entries(a.renames ?? {});
        if (renames.length && !(a.fields || a.components)) invalid(['renames needs the complete new field list, in which the fields have their new keys']);
        if (renames.length && a.confirm !== true) {
          throw new ToolInputError(
            `This would rename ${renames.map(([from, to]) => `"${from}" to "${to}"`).join(', ')} in "${a.slug}" and on its ${current.page_count} pages. ` +
              'Sites that read the old keys have to change. Ask the user; if they agree, call again with confirm: true.'
          );
        }
        const seo = a.seo ?? current.schema?.seo;
        const res = await call<{ data: PageTypeSchema; changes?: unknown }>(`/admin/page-types/${encodeURIComponent(current.id)}`, {
          method: 'PATCH',
          key: 'write',
          tool: 'update_page_type',
          body: {
            ...(a.name && { name: a.name }),
            ...((a.fields || a.components || a.seo) && { schema: { fields, ...(components && { components }), ...(seo && { seo }) } }),
            ...(renames.length && { renames: a.renames }),
          },
        });
        return { updated: res.data, ...(res.changes !== undefined && { changes: res.changes }) };
      }, ctx.maxChars)
  );

  server.registerTool(
    'create_collection',
    {
      title: 'Create a collection',
      description:
        'Creates a collection (a simpler schema for lists of items such as team members, FAQs or locations; items get numeric ids; no components). ' +
        'Validated first (field keys, types, options, references). Changes the content model: describe it to the user and get agreement before calling.',
      inputSchema: {
        name: z.string().min(1).max(255).describe('Display name, e.g. "Team members".'),
        key: z.string().min(1).max(255).regex(SLUG).describe('Key, e.g. "team-members".'),
        fields: z.array(collectionField).max(100).describe('The fields.'),
        seo: seoConfig,
      },
      annotations: { title: 'Create a collection', ...W, destructiveHint: false, idempotentHint: false },
    },
    async (a) =>
      run(async () => {
        const model = await loadModel(ctx);
        if (model.collections.some((c) => c.key === a.key)) invalid([`a collection "${a.key}" already exists`]);
        const errors = checkFields(a.fields, names(model), { kind: 'collection', id: a.key });
        if (errors.length) invalid(errors);
        const res = await call<{ data: CollectionSchema }>('/admin/collections/', {
          method: 'POST',
          key: 'write',
          tool: 'create_collection',
          body: { name: a.name, key: a.key, schema: { fields: a.fields, ...(a.seo && { seo: a.seo }) } },
        });
        return { created: res.data };
      }, ctx.maxChars)
  );

  // --- Content --------------------------------------------------------------------------------------------

  server.registerTool(
    'create_draft',
    {
      title: 'Create content as a draft',
      description:
        'Creates a page, post or collection item as a DRAFT (never published; use publish after the user approves). ' +
        'Pages: page_type (or "*" for a single page), slug, fields keyed as in the page type. Posts: slug and fields { title, author (author slug), body (HTML), summary, categories, tags, featured_image, featured_image_alt, seo_title, meta_description }. ' +
        'Collection items: collection and fields. Field keys are checked against the content model first.',
      inputSchema: {
        type: z.enum(['page', 'post', 'collection_item']).describe('What to create.'),
        page_type: z.string().optional().describe('Pages: the page type slug, or "*" for a single page.'),
        slug: z.string().regex(SLUG).optional().describe('Pages and posts: the slug.'),
        collection: z.string().optional().describe('Collection items: the collection key.'),
        fields: z.record(z.string(), z.unknown()).describe('Field values.'),
        seo: z.record(z.string(), z.unknown()).optional().describe('SEO values (title, description, og_image, answer, faq, …).'),
        access: accessArg.optional().describe('Who among the site\'s visitors may read it once published. Leave out for everyone.'),
        locale: localeArg,
      },
      annotations: { title: 'Create content as a draft', ...W, destructiveHint: false, idempotentHint: false },
    },
    async (a) =>
      run(async () => {
        const base = { status: 'draft', ...(a.locale && { locale: a.locale }), ...(a.seo && { seo: a.seo }), ...(a.access && { access: a.access }) };
        if (a.type === 'page') {
          if (!a.slug) throw new ToolInputError('A page needs a slug.');
          const typed = a.page_type && a.page_type !== '*';
          if (typed) {
            const t = (await ctx.client.schema.pageTypes()).find((p) => p.slug === a.page_type);
            if (!t) throw new ToolInputError(`No page type "${a.page_type}". Use describe_content_model.`);
            const errors = checkContentFields(a.fields, t.schema?.fields, true);
            if (errors.length) invalid(errors);
          }
          const res = await call('/pages/', {
            method: 'POST',
            key: 'write',
            tool: 'create_draft',
            body: { ...base, page_type: typed ? a.page_type : null, slug: a.slug, fields: a.fields },
          });
          return { result: res, item: { type: 'page', page_type: typed ? a.page_type : '*', slug: a.slug, status: 'draft' } };
        }
        if (a.type === 'post') {
          if (!a.slug) throw new ToolInputError('A post needs a slug.');
          if (!a.fields.title || !a.fields.author) throw new ToolInputError('A post needs fields.title and fields.author (an author slug).');
          // (`access` comes from the argument, never from a field of that name)
          const { access: _ignored, ...postFields } = a.fields;
          const res = await call('/posts/', { method: 'POST', key: 'write', tool: 'create_draft', body: { ...postFields, ...base, slug: a.slug } });
          return { result: res, item: { type: 'post', slug: a.slug, status: 'draft' } };
        }
        if (!a.collection) throw new ToolInputError('A collection item needs collection (the key).');
        const c = (await ctx.client.schema.collections()).find((x) => x.key === a.collection);
        if (!c) throw new ToolInputError(`No collection "${a.collection}". Use describe_content_model.`);
        const errors = checkContentFields(a.fields, c.schema?.fields, true);
        if (errors.length) invalid(errors);
        const res = await call('/content/', { method: 'POST', key: 'write', tool: 'create_draft', body: { ...base, key: a.collection, fields: a.fields } });
        return {
          result: res,
          item: { type: 'collection_item', collection: a.collection, status: 'draft' },
          hint: 'Find the new item id with list_content (type collection_item, preview: true).',
        };
      }, ctx.maxChars)
  );

  server.registerTool(
    'update_draft',
    {
      title: 'Edit content',
      description:
        'Edits the fields, SEO values or slug of a page, post or collection item. Only the fields you pass change (they are merged). Never changes the status. ' +
        'If the item is already PUBLISHED, the edit goes live immediately: the tool refuses unless confirm is true, so tell the user and get agreement first.',
      inputSchema: {
        ...locator,
        fields: z.record(z.string(), z.unknown()).optional().describe('Field values to change.'),
        seo: z.record(z.string(), z.unknown()).optional().describe('SEO values to change.'),
        new_slug: z.string().regex(SLUG).optional().describe('Pages and posts: rename the slug (published pages keep a redirect).'),
        locale: localeArg,
        confirm: z.boolean().optional().describe('Required (true) to edit published content, after the user agreed.'),
      },
      annotations: { title: 'Edit content', ...W, destructiveHint: true, idempotentHint: true },
    },
    async (a) =>
      run(async () => {
        requireLocator(a);
        if (!a.fields && !a.seo && !a.new_slug) throw new ToolInputError('Nothing to change: pass fields, seo or new_slug.');
        if (a.fields && a.type !== 'post') {
          const schema =
            a.type === 'page'
              ? a.page_type && a.page_type !== '*'
                ? (await ctx.client.schema.pageTypes()).find((p) => p.slug === a.page_type)?.schema?.fields
                : undefined
              : (await ctx.client.schema.collections()).find((c) => c.key === a.collection)?.schema?.fields;
          const errors = checkContentFields(a.fields, schema, false);
          if (errors.length) invalid(errors);
        }
        const status = await currentStatus(ctx, a, a.locale);
        if (status === 'published' && a.confirm !== true) {
          throw new ToolInputError(
            'This item is published: the edit would go live immediately. Ask the user; if they agree, call again with confirm: true.'
          );
        }
        // Never let fields.status (or fields.slug) publish or rename through this tool.
        // Publishing goes through the publish tool; rename through new_slug; who may read it through
        // set_visitor_access (a post's fields are sent at the top level of the body, where `access` would be read).
        const fields = a.fields
          ? Object.fromEntries(Object.entries(a.fields).filter(([k]) => k !== 'status' && k !== 'slug' && k !== 'access'))
          : undefined;
        const body =
          a.type === 'post'
            ? { ...(fields ?? {}), ...(a.seo && { seo: a.seo }), ...(a.new_slug && { slug: a.new_slug }), ...(a.locale && { locale: a.locale }) }
            : {
                ...(fields && { fields }),
                ...(a.seo && { seo: a.seo }),
                ...(a.new_slug && { slug: a.new_slug }),
                ...(a.locale && { locale: a.locale }),
              };
        const res = await call(contentPath(a), { method: 'PATCH', key: 'write', tool: 'update_draft', body });
        return { result: res, status_before: status ?? 'unknown' };
      }, ctx.maxChars)
  );

  server.registerTool(
    'set_visitor_access',
    {
      title: 'Set who can read an item',
      description:
        'Makes a page, post or collection item public, or restricts it to site visitors who hold one of the given access tags (members-only content). ' +
        'This is not a draft: it takes effect at once, for every language, also on a published item. Restricting hides the item from everyone without a tag; ' +
        'making it public shows it to everyone. ALWAYS ask the user first and name the item and the change; only call with confirm: true after they say yes.',
      inputSchema: { ...locator, access: accessArg, confirm: confirmArg },
      annotations: { title: 'Set who can read an item', ...W, destructiveHint: true, idempotentHint: true },
    },
    async (a) =>
      run(async () => {
        if ((a as { confirm?: unknown }).confirm !== true) throw new ToolInputError('set_visitor_access needs confirm: true, after the user agreed.');
        requireLocator(a);
        const res = await call(contentPath(a), { method: 'PATCH', key: 'write', tool: 'set_visitor_access', body: { access: a.access } });
        return { result: res, access: a.access };
      }, ctx.maxChars)
  );

  server.registerTool(
    'publish',
    {
      title: 'Publish content',
      description:
        'Publishes a draft page, post or collection item so it appears on the live site (and fires publish webhooks, e.g. site rebuilds). ' +
        'ALWAYS ask the user first and name the item; only call with confirm: true after they say yes. Never publish on your own initiative.',
      inputSchema: { ...locator, locale: localeArg, confirm: confirmArg },
      annotations: { title: 'Publish content', ...W, destructiveHint: true, idempotentHint: true },
    },
    async (a) =>
      run(async () => {
        if ((a as { confirm?: unknown }).confirm !== true) throw new ToolInputError('publish needs confirm: true, after the user agreed.');
        requireLocator(a);
        const res = await call(contentPath(a), {
          method: 'PATCH',
          key: 'write',
          tool: 'publish',
          body: { status: 'published', ...(a.locale && { locale: a.locale }) },
        });
        return { result: res, published: { type: a.type, page_type: a.page_type, slug: a.slug, collection: a.collection, id: a.id } };
      }, ctx.maxChars)
  );

  server.registerTool(
    'upload_media',
    {
      title: 'Upload media',
      description:
        `Adds a file to the media library, either from a public URL (the API downloads it; images up to 10 MB, documents 25 MB, video 100 MB) or from base64 data (up to ${MAX_BASE64_BYTES / 1024 / 1024} MB, needs a filename with an extension). ` +
        'Returns the media id and URL to use in media fields. Only upload files the user provided or asked for, and that they have the rights to.',
      inputSchema: {
        url: z.string().url().optional().describe('A public http(s) URL to fetch.'),
        data_base64: z.string().optional().describe('The file contents, base64-encoded.'),
        filename: z.string().max(255).optional().describe('File name with extension (required with data_base64), e.g. "hero.jpg".'),
        folder: z.string().max(255).optional().describe('Optional folder.'),
      },
      annotations: { title: 'Upload media', ...W, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (a) =>
      run(async () => {
        if (Boolean(a.url) === Boolean(a.data_base64)) throw new ToolInputError('Pass exactly one of url or data_base64.');
        if (a.url) {
          if (!/^https?:\/\//i.test(a.url)) throw new ToolInputError('url must be http or https.');
          const res = await call<{ data: unknown }>('/media/', {
            method: 'POST',
            key: 'write',
            tool: 'upload_media',
            body: { url: a.url, ...(a.folder && { folder: a.folder }) },
          });
          return { media: res.data };
        }
        if (!a.filename || !/\.[a-z0-9]+$/i.test(a.filename)) throw new ToolInputError('data_base64 needs a filename with an extension.');
        const clean = a.data_base64!.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new ToolInputError('data_base64 is not valid base64.');
        const approx = Math.floor((clean.length * 3) / 4);
        if (approx > MAX_BASE64_BYTES) {
          throw new ToolInputError(`The file is about ${(approx / 1024 / 1024).toFixed(1)} MB; base64 uploads are limited to ${MAX_BASE64_BYTES / 1024 / 1024} MB. Upload from a URL instead.`);
        }
        const bytes = Uint8Array.from(atob(clean), (ch) => ch.charCodeAt(0));
        const form = new FormData();
        if (a.folder) form.append('folder', a.folder);
        form.append('file', new Blob([bytes]), a.filename);
        const res = await call<{ data: unknown }>('/media/', { method: 'POST', key: 'write', tool: 'upload_media', body: form });
        return { media: res.data };
      }, ctx.maxChars)
  );

  // --- SEO, forms, export ---------------------------------------------------------------------------------

  server.registerTool(
    'seo_audit',
    {
      title: 'Run the SEO audit',
      description:
        'Runs the site SEO audit for this environment: missing or long titles and descriptions, missing share images and alt text, duplicate titles, noindex pages, broken canonical URLs and similar findings, with the item each applies to. ' +
        'Use it to plan SEO fixes; make the fixes with update_draft (seo values) after the user agrees.',
      inputSchema: {
        production: z.boolean().optional().describe('Apply production rules (e.g. flag noindex) (default false).'),
      },
      annotations: { title: 'Run the SEO audit', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) =>
      run(
        async () =>
          call('/admin/seo/audit/', { key: 'write', tool: 'seo_audit', query: { ...(a.production && { environment: 'production' }) } }),
        ctx.maxChars
      )
  );

  server.registerTool(
    'content_notes',
    {
      title: 'Read review notes on an item',
      description:
        'Lists the review notes people left on one page, post or collection item (bugs, questions, suggestions, tasks), newest first, with replies and whether each is open or resolved. ' +
        'Notes are internal: never copy their text into published content, and they may name colleagues (addresses). The item id comes from the Admin UI or GET /v2/admin/content-items/.',
      inputSchema: {
        type: z.enum(['page', 'post', 'collection_item']).describe('The kind of item.'),
        id: z.string().min(1).max(64).describe('The item id.'),
        status: z.enum(['open', 'resolved']).optional().describe('Only notes in this state.'),
        note_type: z.enum(['bug', 'information', 'suggestion', 'question', 'task', 'other']).optional().describe('Only notes of this type.'),
      },
      annotations: { title: 'Read review notes on an item', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) =>
      run(
        async () =>
          call(`/content/${a.type}/${encodeURIComponent(a.id)}/notes/`, { key: 'write', tool: 'content_notes', query: { ...(a.status && { status: a.status }), ...(a.note_type && { type: a.note_type }) } }),
        ctx.maxChars
      )
  );

  server.registerTool(
    'add_content_note',
    {
      title: 'Add a review note to an item',
      description:
        'Leaves a review note on a page, post or collection item for the people working on it: a type, plain text, and optionally the field it is about (`fields.<key>`, or `title`, `body`, `summary` for a post). ' +
        'It does not change the content and is never published. This tool mentions nobody, so it sends no email.',
      inputSchema: {
        type: z.enum(['page', 'post', 'collection_item']).describe('The kind of item.'),
        id: z.string().min(1).max(64).describe('The item id.'),
        note_type: z.enum(['bug', 'information', 'suggestion', 'question', 'task', 'other']).describe('What kind of note.'),
        body: z.string().min(1).max(5000).describe('The note, plain text.'),
        field: z.string().max(600).optional().describe('The field the note is about, e.g. "fields.price". Omit for the whole item.'),
      },
      annotations: { title: 'Add a review note to an item', ...W, destructiveHint: false, idempotentHint: false },
    },
    async (a) =>
      run(
        async () =>
          call(`/content/${a.type}/${encodeURIComponent(a.id)}/notes/`, { method: 'POST', key: 'write', tool: 'add_content_note', body: { type: a.note_type, body: a.body, ...(a.field && { anchor: { field: a.field } }) } }),
        ctx.maxChars
      )
  );

  server.registerTool(
    'share_cards_list',
    {
      title: 'List generated share cards',
      description:
        'Lists the share images Loomwork has drawn for published items that have no image of their own (1200x630, one per item and locale), newest first, with counts. ' +
        'A row is `ready` (with its URL) or `skipped` with a reason (`unsupported_characters`: the title has characters the card fonts lack, such as another script or an arrow; `no_text`; `draw_failed`). ' +
        'Cards are drawn in the background some seconds after a publish; an item missing here may simply not be drawn yet, have its own image, be a draft or be noindex.',
      inputSchema: {
        status: z.enum(['ready', 'skipped']).optional().describe('Only cards in this state.'),
        type: z.enum(['page', 'post', 'collection_item']).optional().describe('Only cards of this kind of item.'),
        page: z.number().int().min(1).optional(),
        page_size: z.number().int().min(1).max(200).optional(),
      },
      annotations: { title: 'List generated share cards', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) =>
      run(
        async () =>
          call('/admin/seo/share-cards/', {
            key: 'write',
            tool: 'share_cards_list',
            query: { ...(a.status && { status: a.status }), ...(a.type && { type: a.type }), ...(a.page && { page: String(a.page) }), ...(a.page_size && { page_size: String(a.page_size) }) },
          }),
        ctx.maxChars
      )
  );

  server.registerTool(
    'share_cards_redraw',
    {
      title: 'Redraw share cards',
      description:
        'Asks for share cards to be drawn again in the background: one item (`type` and `id`, as listed by share_cards_list) or every card (`all: true`). ' +
        'Cards redraw by themselves when a title, the site name, the logo URL or the theme changes; use this after the logo file was replaced at the same URL. ' +
        'Nothing is deleted. The new cards appear some seconds later.',
      inputSchema: {
        type: z.enum(['page', 'post', 'collection_item']).optional().describe('With id: the kind of item.'),
        id: z.string().min(1).max(64).optional().describe('With type: the item id.'),
        all: z.boolean().optional().describe('true to redraw every card of this environment.'),
      },
      annotations: { title: 'Redraw share cards', ...W, destructiveHint: false, idempotentHint: true },
    },
    async (a) =>
      run(async () => {
        const one = a.type !== undefined && a.id !== undefined;
        if (one === (a.all === true) || (!one && (a.type !== undefined || a.id !== undefined))) {
          throw new Error('Give either type and id (one item) or all: true (every card).');
        }
        return call('/admin/seo/share-cards/redraw/', { method: 'POST', key: 'write', tool: 'share_cards_redraw', body: one ? { type: a.type, id: a.id } : { all: true } });
      }, ctx.maxChars)
  );

  const formArg = z.string().min(1).describe('The form key (e.g. "contact") or id.');

  server.registerTool(
    'form_submissions',
    {
      title: 'Read form submissions',
      description:
        'Lists submissions to one form, newest first, with filters and pages. CONTAINS PERSONAL DATA (names, emails, messages): only use it for what the user asked, show only what they need, ' +
        'do not copy it into code, commits, logs, tests or other tools, and prefer form_report for numbers.',
      inputSchema: {
        form: formArg,
        status: z.string().optional().describe('Workflow status, e.g. "new", "in_progress", "closed".'),
        disposition: z.string().optional().describe('Disposition, e.g. "qualified".'),
        spam: z.boolean().optional().describe('true: only spam; false: hide spam.'),
        q: z.string().max(200).optional().describe('Search text.'),
        from: z.string().optional().describe('From date (ISO, e.g. 2026-12-01).'),
        to: z.string().optional().describe('To date (ISO).'),
        page: z.number().int().positive().optional(),
        page_size: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
      },
      annotations: { title: 'Read form submissions', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) =>
      run(async () => {
        const f = await resolveForm(ctx, a.form, 'form_submissions');
        return call(`/admin/forms/${encodeURIComponent(f.id)}/submissions/`, {
          key: 'write',
          tool: 'form_submissions',
          query: {
            status: a.status,
            disposition: a.disposition,
            spam: a.spam,
            q: a.q,
            from: a.from,
            to: a.to,
            page: a.page,
            page_size: a.page_size ?? 20,
          },
        });
      }, ctx.maxChars)
  );

  server.registerTool(
    'form_report',
    {
      title: 'Form report',
      description:
        "A form's report: totals by status and disposition, daily submissions, views, starts, completion rate, and per-field summaries (choice counts, averages, NPS). " +
        'Text-answer samples in the report can contain personal data: summarise, do not copy them elsewhere.',
      inputSchema: {
        form: formArg,
        from: z.string().optional().describe('From date (ISO).'),
        to: z.string().optional().describe('To date (ISO).'),
      },
      annotations: { title: 'Form report', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) =>
      run(async () => {
        const f = await resolveForm(ctx, a.form, 'form_report');
        return call(`/admin/forms/${encodeURIComponent(f.id)}/report/`, { key: 'write', tool: 'form_report', query: { from: a.from, to: a.to } });
      }, ctx.maxChars)
  );

  server.registerTool(
    'export_content',
    {
      title: 'Export a Loomwork package',
      description:
        'Exports content as a Loomwork package (JSON) for backup or for moving content between environments (import it with the Admin UI or POST /v2/admin/import/). ' +
        'With no items, the whole environment; or select items: "page_types", "collections", "pages", "posts", "collection_items", "media", "page:<type>/<slug>", "page:<slug>", "post:<slug>", "collection_item:<key>/<id>", "media:<id>". ' +
        'Dependencies (types, authors, referenced content) are included. Large packages return a summary only: narrow the items. Form submissions are never exported.',
      inputSchema: {
        items: z.array(z.string().min(1)).max(200).optional().describe('Selectors (see description). Omit for everything.'),
        include_media: z
          .enum(['reference', 'inline'])
          .optional()
          .describe('"reference" (default): media by URL. "inline": file contents in base64 (large).'),
      },
      annotations: { title: 'Export a Loomwork package', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) =>
      run(async () => {
        const pkg = await call<Record<string, unknown>>('/admin/export/', {
          method: 'POST',
          key: 'write',
          tool: 'export_content',
          body: { ...(a.items && { items: a.items }), include_media: a.include_media ?? 'reference' },
        });
        const summary: Record<string, unknown> = { format: pkg.format, version: pkg.version, scope: pkg.scope, counts: {} };
        for (const [k, v] of Object.entries(pkg)) if (Array.isArray(v)) (summary.counts as Record<string, number>)[k] = v.length;
        const whole = { summary, package: pkg };
        if (capResult(whole, Number.MAX_SAFE_INTEGER).length <= ctx.maxChars) return whole;
        return {
          summary,
          note: 'The package is too large to return here. Export fewer items (e.g. ["page_types", "collections"] or single items), or download it from the Admin UI (Settings, Backups).',
        };
      }, ctx.maxChars)
  );
}
