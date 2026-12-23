import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CollectionSchema, PageTypeSchema } from '@loomwork-cms/client';
import { z } from 'zod';
import {
  type Context,
  findCollectionItem,
  levelsArg,
  localeArg,
  locator,
  previewArg,
  readerFor,
  requireLocator,
  type Locator,
} from '../context.js';
import { MAX_PAGE_SIZE, ToolInputError, run } from '../result.js';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const pageArgs = {
  page: z.number().int().positive().optional().describe('Page number, from 1 (default 1).'),
  page_size: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .optional()
    .describe(`Items per page, 1-${MAX_PAGE_SIZE} (default 10).`),
};

const summarizeType = (t: PageTypeSchema) => ({
  slug: t.slug,
  name: t.name,
  ...(t.version !== undefined && { version: t.version }),
  page_count: t.page_count,
  fields: t.schema?.fields ?? [],
  ...(t.schema?.components && { components: t.schema.components }),
  ...(t.schema?.seo && { seo: t.schema.seo }),
});
const summarizeCollection = (c: CollectionSchema) => ({
  key: c.key,
  name: c.name,
  ...(c.version !== undefined && { version: c.version }),
  item_count: c.item_count,
  fields: c.schema?.fields ?? [],
  ...(c.schema?.seo && { seo: c.schema.seo }),
});

/** Fetch one item (page, post or collection item). */
export async function getItem(
  ctx: Context,
  l: Locator,
  o: { locale?: string | undefined; levels?: number | undefined; preview?: boolean | undefined }
) {
  requireLocator(l);
  const reader = readerFor(ctx, o.preview);
  const read = {
    ...(o.locale !== undefined && { locale: o.locale }),
    ...(o.levels !== undefined && { levels: o.levels }),
    ...(o.preview && { preview: true }),
  };
  if (l.type === 'page') return reader.pages.get(l.page_type || '*', l.slug!, read);
  if (l.type === 'post') return reader.posts.get(l.slug!, read);
  const item = await findCollectionItem(reader, l.collection!, l.id!, o);
  if (!item) throw new ToolInputError(`No item ${l.id} in collection "${l.collection}".`);
  return item;
}

export function registerReadTools(server: McpServer, ctx: Context): void {
  server.registerTool(
    'describe_content_model',
    {
      title: 'Describe the content model',
      description:
        'Lists the page types and collections of this Loomwork environment with their field schemas (field keys, types, required, references, options) and SEO settings. ' +
        'Call this first, before reading, creating or rendering content, so you use the real field keys. `components` of a page type are the blocks it offers; most come from the shared library (list_components). `version` is what to send as base_version when changing a type. ' +
        'Pages are typed by a page type (slug); collection items belong to a collection (key); blog posts have a fixed schema (title, body, summary, author, categories, tags, featured_image, SEO).',
      inputSchema: {
        include: z
          .enum(['all', 'page_types', 'collections'])
          .optional()
          .describe('What to return (default all).'),
      },
      annotations: { title: 'Describe the content model', ...READ },
    },
    async ({ include = 'all' }) =>
      run(async () => {
        const [pageTypes, collections] = await Promise.all([
          include === 'collections' ? null : ctx.client.schema.pageTypes(),
          include === 'page_types' ? null : ctx.client.schema.collections(),
        ]);
        return {
          ...(pageTypes && { page_types: pageTypes.map(summarizeType) }),
          ...(collections && { collections: collections.map(summarizeCollection) }),
          ...(include === 'all' && {
            posts: {
              fields: ['title', 'slug', 'body (HTML)', 'summary', 'author (slug)', 'categories', 'tags', 'featured_image', 'featured_image_alt', 'seo_title', 'meta_description'],
            },
          }),
        };
      }, ctx.maxChars)
  );

  server.registerTool(
    'list_components',
    {
      title: 'List the component library',
      description:
        'Lists the components (blocks such as "hero") that page types of this environment share, with their fields, the page types that use each (used_by) and those with a definition of their own under the same key (differs_in). ' +
        'A page type offers one by naming its key in a component field or picker.',
      inputSchema: {},
      annotations: { title: 'List the component library', ...READ },
    },
    async () => run(async () => ({ components: (await ctx.api.call<{ data: unknown[] }>('/admin/components/', { key: 'read', tool: 'list_components' })).data }), ctx.maxChars)
  );

  server.registerTool(
    'list_content',
    {
      title: 'List content',
      description:
        'Lists pages of one page type, blog posts, or items of one collection, paginated (meta.count, meta.next_page). ' +
        'Use page/page_size to walk large sets; results are size-capped. Post bodies are left out (use get_content for one post). ' +
        'With preview: true (write key only) drafts are included.',
      inputSchema: {
        type: z.enum(['page', 'post', 'collection_item']).describe('What to list.'),
        page_type: z.string().optional().describe('Pages: the page type slug, or "*" for single pages (default "*").'),
        collection: z.string().optional().describe('Collection items: the collection key (required for collection_item).'),
        author: z.string().optional().describe('Posts: filter by author slug.'),
        category: z.string().optional().describe('Posts: filter by category slug.'),
        tag: z.string().optional().describe('Posts: filter by tag slug.'),
        ...pageArgs,
        locale: localeArg,
        levels: levelsArg,
        preview: previewArg,
      },
      annotations: { title: 'List content', ...READ },
    },
    async (a) =>
      run(async () => {
        const reader = readerFor(ctx, a.preview);
        const o = {
          ...(a.page !== undefined && { page: a.page }),
          pageSize: a.page_size ?? 10,
          ...(a.locale !== undefined && { locale: a.locale }),
          ...(a.levels !== undefined && { levels: a.levels }),
          ...(a.preview && { preview: true }),
        };
        if (a.type === 'page') return reader.pages.list(a.page_type || '*', o);
        if (a.type === 'post') {
          return reader.posts.list({
            ...o,
            excludeBody: true,
            ...(a.author && { author: a.author }),
            ...(a.category && { category: a.category }),
            ...(a.tag && { tag: a.tag }),
          });
        }
        if (!a.collection) throw new ToolInputError('collection (the collection key) is required to list collection items.');
        return reader.collections.list(a.collection, o);
      }, ctx.maxChars)
  );

  server.registerTool(
    'get_content',
    {
      title: 'Get one content item',
      description:
        'Gets one page (page_type + slug), post (slug) or collection item (collection + id) with its fields, status, SEO block and expanded references. ' +
        'Use levels to control reference expansion (lower is smaller). With preview: true (write key only) you see the draft.',
      inputSchema: { ...locator, locale: localeArg, levels: levelsArg, preview: previewArg },
      annotations: { title: 'Get one content item', ...READ },
    },
    async (a) => run(() => getItem(ctx, a, a), ctx.maxChars)
  );

  server.registerTool(
    'search_content',
    {
      title: 'Search content',
      description:
        'Full-text search over pages (optionally one page type) or blog posts. Returns paginated matches. ' +
        'Use it to find the slug of something the user names, then get_content for the full item.',
      inputSchema: {
        query: z.string().min(1).max(200).describe('Search words.'),
        type: z.enum(['page', 'post']).describe('Search pages or posts.'),
        page_type: z.string().optional().describe('Pages: limit to one page type slug.'),
        ...pageArgs,
        locale: localeArg,
        preview: previewArg,
      },
      annotations: { title: 'Search content', ...READ },
    },
    async (a) =>
      run(async () => {
        const reader = readerFor(ctx, a.preview);
        const o = {
          ...(a.page !== undefined && { page: a.page }),
          pageSize: a.page_size ?? 10,
          ...(a.locale !== undefined && { locale: a.locale }),
          ...(a.preview && { preview: true }),
        };
        return a.type === 'page'
          ? reader.pages.search(a.query, { ...o, ...(a.page_type && { pageType: a.page_type }) })
          : reader.posts.search(a.query, o);
      }, ctx.maxChars)
  );

  server.registerTool(
    'get_seo',
    {
      title: 'Get resolved SEO for an item',
      description:
        'Returns the resolved SEO of one page, post or collection item: title, description, canonical URL, robots, Open Graph and X cards, hreflang alternates, JSON-LD and ready-to-render meta and link tags (seo), plus the raw editable values (seo_fields). ' +
        'Use it to check what a page will render in <head>, or before suggesting SEO edits.',
      inputSchema: { ...locator, locale: localeArg, preview: previewArg },
      annotations: { title: 'Get resolved SEO for an item', ...READ },
    },
    async (a) =>
      run(async () => {
        const item = (await getItem(ctx, a, { ...a, levels: 1 })) as Record<string, unknown> & {
          meta?: { seo?: unknown; seo_fields?: unknown };
        };
        const seo = item.seo ?? item.meta?.seo ?? null;
        const seo_fields = item.seo_fields ?? item.meta?.seo_fields ?? null;
        return { seo, seo_fields };
      }, ctx.maxChars)
  );

  server.registerTool(
    'list_forms',
    {
      title: 'List forms',
      description:
        'Lists the forms of this environment (key, name, status), so you can render them on a site with get_form. ' +
        'Listing needs a write key because the list comes from the admin API; with a read key only, ask the user for the form key and call get_form.',
      inputSchema: {
        status: z.enum(['published', 'all']).optional().describe('Only published forms (default) or all.'),
      },
      annotations: { title: 'List forms', ...READ },
    },
    async ({ status = 'published' }) =>
      run(async () => {
        if (!ctx.hasWrite) {
          throw new ToolInputError(
            'Listing forms needs a write key (the list is an admin route). With a read key, use get_form with a known form key, e.g. "contact".'
          );
        }
        const res = await ctx.api.call<{ data: Array<Record<string, unknown>> }>('/admin/forms/', { key: 'write', tool: 'list_forms' });
        const forms = (res?.data ?? [])
          .filter((f) => status === 'all' || f.status === 'published' || f.published_version != null)
          .map((f) => ({ id: f.id, key: f.key, name: f.name, status: f.status }));
        return { data: forms };
      }, ctx.maxChars)
  );

  server.registerTool(
    'get_form',
    {
      title: 'Get a published form',
      description:
        "Gets a published form's definition as sites receive it: fields (keys, types, labels, options, validation), conditional logic (show_if), steps, endings, and public settings (turnstile, closed, save_and_continue). " +
        'Use it to render the form in a site (the starters render it with @loomwork-cms/forms). It never includes routing, notification emails or webhook secrets.',
      inputSchema: { key: z.string().min(1).describe('The form key, e.g. "contact".') },
      annotations: { title: 'Get a published form', ...READ },
    },
    async ({ key }) =>
      run(async () => {
        const form = await ctx.client.forms.get(key);
        // started_token is per-render; an agent has no use for it
        const { started_token: _omit, ...rest } = form;
        return rest;
      }, ctx.maxChars)
  );
}
