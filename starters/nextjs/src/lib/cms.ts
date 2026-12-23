import 'server-only';
import { cache } from 'react';
import { draftMode } from 'next/headers';
import { createClient, type CollectionItem, type LoomworkClient, type Page, type Post } from '@loomwork-cms/client';
import { config } from './config';
import { fetchMediaDims, loadAllPosts, loadCollection, loadSiteIndex, type SiteIndex } from './loomwork/site-index';
import type { ResolvedSeo } from './loomwork/seo';
import { commerceApi, commerceEnabled, type CommerceApi } from './loomwork/commerce';
import type { FormFilesMode } from './loomwork/forms';
import type { UploadFile } from './loomwork/form-upload';

/** Every cached API response carries this tag; the revalidation webhook expires it. */
export const CACHE_TAG = 'loomwork';

/**
 * Published content: read key, cached in the Data Cache with tags, refreshed every
 * LOOMWORK_REVALIDATE seconds or on demand from /api/revalidate.
 */
function publishedClient(tags: string[] = []): LoomworkClient {
  return createClient({
    baseUrl: config.apiUrl,
    token: config.readToken,
    requestInit: { next: { revalidate: config.revalidate, tags: [CACHE_TAG, ...tags] } },
  });
}

/**
 * Drafts: the write key, never cached, used only while draft mode is on. This module is
 * `server-only`, so the key can't end up in a client bundle.
 */
function previewClient(): LoomworkClient {
  if (!config.previewToken) throw new Error('LOOMWORK_PREVIEW_TOKEN is not set');
  return createClient({ baseUrl: config.apiUrl, token: config.previewToken, preview: true, requestInit: { cache: 'no-store' } });
}

/** Is draft mode on for this request? (false while prerendering at build time) */
export async function isPreview(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false;
  }
}

async function client(): Promise<LoomworkClient> {
  return (await isPreview()) ? previewClient() : publishedClient();
}

const loadIndex = (preview: boolean): Promise<SiteIndex> => {
  const c = preview ? previewClient() : publishedClient(['loomwork:index']);
  const token = preview ? config.previewToken : config.readToken;
  const init = preview ? { cache: 'no-store' as const } : { next: { revalidate: config.revalidate, tags: [CACHE_TAG, 'loomwork:index'] } };
  return loadSiteIndex(c, {
    pageTypes: config.pageTypes,
    collections: config.collections,
    media: () => fetchMediaDims(config.apiUrl, token, fetch, init as RequestInit),
    commerce: () => commerceEnabled(commerceApi({ apiUrl: config.apiUrl, token: config.readToken, init: init as RequestInit & Record<string, unknown> })),
    // A cached copy older than its next banner start or end is fetched again, uncached (spec 061)
    freshSite: () => createClient({ baseUrl: config.apiUrl, token, preview, requestInit: { cache: 'no-store' } }).seo.site(),
  });
};

/** The site index (deduplicated per request; fetches are cached across requests). */
export const getIndex = cache(async (): Promise<SiteIndex> => loadIndex(await isPreview()));

/** The published index, for build-time work (generateStaticParams, feeds). */
export const getPublishedIndex = cache(() => loadIndex(false));

export type WithSeo<T> = T & { seo?: ResolvedSeo; locale?: string };

export const getPage = cache(async (type: string, slug: string, locale: string): Promise<WithSeo<Page> | null> => {
  return (await client()).pages.getOrNull(type, slug, { locale, levels: 2 }) as Promise<WithSeo<Page> | null>;
});

export const getPost = cache(async (slug: string, locale: string): Promise<WithSeo<Post> | null> => {
  return (await client()).posts.getOrNull(slug, { locale }) as Promise<WithSeo<Post> | null>;
});

export const getPosts = cache(
  async (opts: { page?: number; pageSize?: number; category?: string; tag?: string; author?: string; locale?: string }) => {
    return (await client()).posts.list({ excludeBody: true, ...opts });
  }
);

export const getAllPosts = cache(async (locale?: string): Promise<Array<WithSeo<Post>>> => {
  return loadAllPosts(publishedClient(['loomwork:index']), locale);
});

/** Collection items in a locale (the index holds default-locale items). */
export const getCollection = cache(async (key: string, locale: string): Promise<CollectionItem[]> => {
  return (await loadCollection(await client(), key, locale)) ?? [];
});

/** Raw text endpoints (robots.txt, sitemaps, llms.txt), cached like everything else. */
export async function getText(path: string): Promise<Response> {
  const url = new URL(`${config.apiUrl.replace(/\/+$/, '')}/v2${path}`);
  return fetch(url, {
    headers: { Authorization: `Bearer ${config.readToken}` },
    next: { revalidate: config.revalidate, tags: [CACHE_TAG] },
  });
}

export { publishedClient };

/**
 * Forms: the read key, never cached, with the visitor's address and browser forwarded so the API's rate limit and
 * spam check see the visitor rather than this server (when the API trusts it as a proxy: TRUST_PROXY).
 */
export function formsClient(forward: Record<string, string> = {}): LoomworkClient & { files: FormFilesMode } {
  const client = createClient({
    baseUrl: config.apiUrl,
    token: config.readToken,
    requestInit: { cache: 'no-store', headers: forward },
  });
  // LOOMWORK_FORM_FILES (config.formFiles): `loadForm` marks the forms with what their file fields do
  return Object.assign(client, { files: config.formFiles });
}

/** Passes a form's file on to the forms API with the read key and the visitor's forwarded address (spec 081). */
export function formUploader(forward: Record<string, string> = {}): UploadFile {
  return (key, field, file, filename) => formsClient(forward).forms.uploadFile(key, field, file, { filename });
}

/**
 * Commerce (spec 057): the catalog and checkout endpoints with the read key. Product reads are cached like other
 * content; quote, checkout, capture and order status are never cached and forward the visitor's address.
 */
export function commerceClient(forward: Record<string, string> = {}): CommerceApi {
  return commerceApi({
    apiUrl: config.apiUrl,
    token: config.readToken,
    headers: forward,
    init: { next: { revalidate: Math.min(config.revalidate, 300), tags: [CACHE_TAG, 'loomwork:commerce'] } },
  });
}
