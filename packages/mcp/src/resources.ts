import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Context } from './context.js';
import { renderFullGuide, renderGuidePage, type GuidePage } from './guide.js';

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const md = (uri: URL, text: string) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text }] });
const jsonOut = (uri: URL, value: unknown) => ({
  contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(value, null, 2) }],
});

/** The full guide in one resource, like llms-full.txt. */
export const FULL_GUIDE_PAGE = 'llms-full';

export function registerResources(server: McpServer, ctx: Context, guide: GuidePage[]): void {
  server.registerResource(
    'guide',
    new ResourceTemplate('loomwork://guide/{page}', {
      list: async () => ({
        resources: [
          {
            uri: `loomwork://guide/${FULL_GUIDE_PAGE}`,
            name: 'Loomwork developer guide (all pages)',
            description: 'The whole developer guide as one Markdown document (the llms-full.txt corpus).',
            mimeType: 'text/markdown',
          },
          ...guide.map((p) => ({
            uri: `loomwork://guide/${p.id}`,
            name: p.title,
            description: p.description,
            mimeType: 'text/markdown',
          })),
        ],
      }),
      complete: { page: (value) => [FULL_GUIDE_PAGE, ...guide.map((p) => p.id)].filter((id) => id.startsWith(value)) },
    }),
    {
      title: 'Developer guide',
      description: 'Loomwork developer guide pages as Markdown: concepts, content modeling, delivery API, SEO, preview, webhooks, deploying.',
      mimeType: 'text/markdown',
    },
    async (uri, vars) => {
      const id = one(vars.page);
      if (id === FULL_GUIDE_PAGE) return md(uri, renderFullGuide(guide));
      const page = guide.find((p) => p.id === id);
      if (!page) throw new Error(`No guide page "${id}". Pages: ${guide.map((p) => p.id).join(', ')}`);
      return md(uri, renderGuidePage(page));
    }
  );

  server.registerResource(
    'page-type-schema',
    new ResourceTemplate('loomwork://schema/page-types/{slug}', {
      list: async () => ({
        resources: (await ctx.client.schema.pageTypes()).map((t) => ({
          uri: `loomwork://schema/page-types/${t.slug}`,
          name: `Page type: ${t.name}`,
          mimeType: 'application/json',
        })),
      }),
    }),
    { title: 'Page type schema', description: 'One page type and its field schema, as JSON.', mimeType: 'application/json' },
    async (uri, vars) => {
      const slug = one(vars.slug);
      const t = (await ctx.client.schema.pageTypes()).find((x) => x.slug === slug);
      if (!t) throw new Error(`No page type "${slug}"`);
      return jsonOut(uri, { slug: t.slug, name: t.name, page_count: t.page_count, schema: t.schema });
    }
  );

  server.registerResource(
    'collection-schema',
    new ResourceTemplate('loomwork://schema/collections/{key}', {
      list: async () => ({
        resources: (await ctx.client.schema.collections()).map((c) => ({
          uri: `loomwork://schema/collections/${c.key}`,
          name: `Collection: ${c.name}`,
          mimeType: 'application/json',
        })),
      }),
    }),
    { title: 'Collection schema', description: 'One collection and its field schema, as JSON.', mimeType: 'application/json' },
    async (uri, vars) => {
      const key = one(vars.key);
      const c = (await ctx.client.schema.collections()).find((x) => x.key === key);
      if (!c) throw new Error(`No collection "${key}"`);
      return jsonOut(uri, { key: c.key, name: c.name, item_count: c.item_count, schema: c.schema });
    }
  );

  server.registerResource(
    'openapi',
    'loomwork://openapi',
    {
      title: 'Loomwork API (OpenAPI 3.1)',
      description: "The API's OpenAPI document: every route, parameter and response shape of this server.",
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'application/json', text: await ctx.api.call<string>('//openapi.json', { text: true }) }],
    })
  );
}
