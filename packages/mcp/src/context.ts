import { createClient, type LoomworkClient, type CollectionItem } from '@loomwork-cms/client';
import { z } from 'zod';
import { ACTOR, createApi, type Api, type AuditEvent } from './http.js';
import { DEFAULT_MAX_RESULT_CHARS, ToolInputError } from './result.js';
import type { GuidePage } from './guide.js';

export interface LoomworkMcpOptions {
  /** The CMS API's base URL, e.g. https://cms.example.com (no /v2). */
  apiUrl: string;
  /** A read key (`cms_read_…`). With only a write key, give it here too, or leave this out. */
  readToken?: string | undefined;
  /** A write key (`cms_write_…`). Write tools are registered only when this is set. */
  writeToken?: string | undefined;
  /** Custom fetch (tests, or an in-process adapter when mounted inside the API). */
  fetch?: typeof fetch | undefined;
  /** Called after every write request (method other than GET), with the actor `mcp`. */
  audit?: ((event: AuditEvent) => void) | undefined;
  /** Cap on each tool result in characters (default 60,000). */
  maxResultChars?: number | undefined;
  /** Developer guide pages for `loomwork://guide/{page}` (default: the bundled guide). */
  guide?: GuidePage[] | undefined;
}

export interface Context {
  api: Api;
  /** Reads with the read key (published content). */
  client: LoomworkClient;
  /** Reads with the write key (drafts via preview), when there is one. */
  previewClient: LoomworkClient | null;
  hasWrite: boolean;
  maxChars: number;
}

export function createContext(options: LoomworkMcpOptions): Context {
  const readToken = options.readToken || options.writeToken;
  if (!options.apiUrl) throw new Error('Loomwork MCP: apiUrl (LOOMWORK_API_URL) is required');
  if (!readToken) throw new Error('Loomwork MCP: a read key (LOOMWORK_READ_TOKEN) or write key is required');
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const requestInit = { headers: { 'X-Loomwork-Actor': ACTOR } };
  const client = createClient({ baseUrl: options.apiUrl, token: readToken, fetch: doFetch, requestInit });
  const previewClient = options.writeToken
    ? createClient({ baseUrl: options.apiUrl, token: options.writeToken, fetch: doFetch, requestInit })
    : null;
  return {
    api: createApi({ baseUrl: options.apiUrl, readToken, writeToken: options.writeToken, fetch: doFetch, audit: options.audit }),
    client,
    previewClient,
    hasWrite: Boolean(options.writeToken),
    maxChars: options.maxResultChars ?? DEFAULT_MAX_RESULT_CHARS,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Shared input pieces

export const contentType = z
  .enum(['page', 'post', 'collection_item'])
  .describe('What kind of content: a page (has a page type), a blog post, or a collection item.');

/** Where one item lives. */
export const locator = {
  type: contentType,
  page_type: z
    .string()
    .optional()
    .describe('Pages: the page type slug. Use "*" (the default) for single pages that have no page type.'),
  slug: z.string().optional().describe('Pages and posts: the slug.'),
  collection: z.string().optional().describe('Collection items: the collection key.'),
  id: z.number().int().positive().optional().describe('Collection items: the numeric item id (meta.id).'),
};

export const localeArg = z.string().optional().describe('Locale code, e.g. "en" (default: the API default).');
export const levelsArg = z
  .number()
  .int()
  .min(1)
  .max(5)
  .optional()
  .describe('How deep to expand references (1-5). Lower is smaller; default 2.');
export const previewArg = z
  .boolean()
  .optional()
  .describe('Include drafts. Needs a write key; with a read key only published content is returned.');

export interface Locator {
  type: 'page' | 'post' | 'collection_item';
  page_type?: string | undefined;
  slug?: string | undefined;
  collection?: string | undefined;
  id?: number | undefined;
}

export function requireLocator(l: Locator): void {
  if ((l.type === 'page' || l.type === 'post') && !l.slug) throw new ToolInputError(`A ${l.type} needs a slug.`);
  if (l.type === 'collection_item' && (!l.collection || !l.id)) {
    throw new ToolInputError('A collection item needs collection (the key) and id (the numeric id).');
  }
}

export function readerFor(ctx: Context, preview: boolean | undefined): LoomworkClient {
  if (!preview) return ctx.client;
  if (!ctx.previewClient) {
    throw new ToolInputError('preview (drafts) needs a write key. Without one, only published content is available.');
  }
  return ctx.previewClient;
}

/** One collection item by its numeric id. The API has no single-item route, so this pages through the list. */
export async function findCollectionItem(
  client: LoomworkClient,
  key: string,
  id: number,
  o: { locale?: string | undefined; preview?: boolean | undefined; levels?: number | undefined } = {}
): Promise<CollectionItem | null> {
  for (let page = 1; page <= 50; page++) {
    const res = await client.collections.list(key, {
      page,
      pageSize: 100,
      ...(o.locale !== undefined && { locale: o.locale }),
      ...(o.preview !== undefined && { preview: o.preview }),
      ...(o.levels !== undefined && { levels: o.levels }),
    });
    const hit = res.data.find((i) => i.meta?.id === id);
    if (hit) return hit;
    if (!res.meta.next_page) return null;
  }
  return null;
}
