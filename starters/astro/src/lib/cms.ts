/**
 * Data access for the Astro starter. Server-side only: it reads secrets from astro:env/server,
 * which never reaches the browser.
 *
 * Static builds fetch everything once per build. With the Node adapter, responses are cached
 * in memory for LOOMWORK_CACHE_TTL seconds and the revalidation webhook clears the cache;
 * draft preview uses the write key and skips the cache.
 */
import {
  LOOMWORK_API_INTERNAL_URL,
  LOOMWORK_API_URL as PUBLIC_API_URL,
  LOOMWORK_DEMO,
  LOOMWORK_DEMO_FILES,
  LOOMWORK_FORM_FILES,
  LOOMWORK_DEMO_LINKS,
  LOOMWORK_CACHE_TTL,
  LOOMWORK_COLLECTIONS,
  LOOMWORK_PAGE_TYPES,
  LOOMWORK_PREVIEW_SECRET,
  LOOMWORK_PREVIEW_TOKEN,
  LOOMWORK_READ_TOKEN,
  SITE_URL,
} from 'astro:env/server';

/** The API for server-to-server calls: the private address when one is set, else the public one. */
const LOOMWORK_API_URL = LOOMWORK_API_INTERNAL_URL || PUBLIC_API_URL;
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createClient, type LoomworkClient } from '@loomwork-cms/client';
import type { DataSource } from './loomwork/page-model';
import { isDemo, moreDemos } from './loomwork/demo';
import { formFilesMode, type FormFilesMode } from './loomwork/forms';
import type { UploadFile } from './loomwork/form-upload';
import { commerceApi, commerceEnabled, type CommerceApi } from './loomwork/commerce';
import { fetchMediaDims, loadAllPosts, loadCollection, loadSiteIndex, type SiteIndex } from './loomwork/site-index';
import { bannerCacheTtl } from './loomwork/banners';
import { isPlaceholderSecret } from './loomwork/security';

const list = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean);
/** LOOMWORK_DEMO=true: demo banner, notices and "(Loomwork demo)" titles. */
export const demo = isDemo(LOOMWORK_DEMO);
/** This site's public URL (checkout returns here). */
export const siteUrl = (SITE_URL || import.meta.env.SITE || 'http://localhost:4101').replace(/\/+$/, '');
/** Demo sites: the footer's "More demos" (LOOMWORK_DEMO_LINKS, else the showcase demos), without this site. */
export const demoLinks = moreDemos(LOOMWORK_DEMO_LINKS, siteUrl, { siteId: process.env.LOOMWORK_SITE_ID });

const CACHE_MAX = 500;
const cache = new Map<string, { at: number; ttl: number; value: Promise<unknown> }>();

/**
 * Memoise an API call for LOOMWORK_CACHE_TTL seconds: a static build fetches each thing once;
 * a server refreshes after the TTL or when the webhook clears the cache. Off in `astro dev`.
 * `cap` may shorten the lifetime once the value is known (the index: the next banner change, spec 061).
 * LRU-capped so attacker-chosen slugs cannot grow memory without bound.
 */
function memo<T>(key: string, load: () => Promise<T>, cap?: (value: T, ttl: number) => number): Promise<T> {
  const ttl = import.meta.env.DEV ? 0 : LOOMWORK_CACHE_TTL * 1000;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) {
    // Refresh LRU order
    cache.delete(key);
    cache.set(key, hit);
    return hit.value as Promise<T>;
  }
  const value = load();
  const entry = { at: Date.now(), ttl, value };
  value.then(
    (v) => {
      // Do not keep long-lived 404s under attacker-chosen keys
      if (v === null || v === undefined) {
        entry.ttl = Math.min(entry.ttl, 30_000);
      }
      if (cap) entry.ttl = cap(v, entry.ttl);
    },
    () => cache.delete(key)
  );
  cache.set(key, entry);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return value;
}

/** Clear the in-memory cache (the revalidation webhook calls this). */
export function clearCache(): void {
  cache.clear();
}

function client(preview: boolean): LoomworkClient {
  if (preview && !LOOMWORK_PREVIEW_TOKEN) throw new Error('LOOMWORK_PREVIEW_TOKEN is not set');
  return createClient({ baseUrl: LOOMWORK_API_URL, token: preview ? LOOMWORK_PREVIEW_TOKEN : LOOMWORK_READ_TOKEN, preview });
}

/**
 * Forms: the read key, never cached, with the visitor's address and browser forwarded so the API's rate limit and
 * spam check see the visitor rather than this server (when the API trusts it as a proxy: TRUST_PROXY).
 */
/**
 * What a form's file fields do (spec 081): LOOMWORK_FORM_FILES = upload (the default; off on a demo site), demo or
 * off. LOOMWORK_DEMO_FILES=true still means demo, whatever else is set.
 */
export const formFiles: FormFilesMode = formFilesMode({ LOOMWORK_FORM_FILES, LOOMWORK_DEMO_FILES, LOOMWORK_DEMO });

export function formsClient(forward: Record<string, string> = {}): LoomworkClient & { files: FormFilesMode } {
  const client = createClient({ baseUrl: LOOMWORK_API_URL, token: LOOMWORK_READ_TOKEN, requestInit: { headers: forward } });
  // `loadForm` marks the forms with what their file fields do
  return Object.assign(client, { files: formFiles });
}

/** Passes a form's file on to the forms API with the read key and the visitor's forwarded address (spec 081). */
export function formUploader(forward: Record<string, string> = {}): UploadFile {
  return (key, field, file, filename) => formsClient(forward).forms.uploadFile(key, field, file, { filename });
}

/**
 * Commerce (spec 057): the catalog and checkout endpoints with the read key (server side only). Product reads are
 * memoised like other content; quote, checkout, capture and order status are never cached and forward the visitor's
 * address and browser.
 */
export function commerceClient(forward: Record<string, string> = {}): CommerceApi {
  const api = commerceApi({ apiUrl: LOOMWORK_API_URL, token: LOOMWORK_READ_TOKEN, headers: forward });
  return {
    ...api,
    products: (q = {}) => memo(`commerce:products:${JSON.stringify(q)}`, () => api.products(q)),
    product: (slug) => memo(`commerce:product:${slug}`, () => api.product(slug)),
  };
}

/** The site index. Preview indexes include drafts and are never cached. */
export function getIndex(preview = false): Promise<SiteIndex> {
  const load = () =>
    loadSiteIndex(client(preview), {
      pageTypes: list(LOOMWORK_PAGE_TYPES),
      collections: list(LOOMWORK_COLLECTIONS),
      media: () => fetchMediaDims(LOOMWORK_API_URL, preview ? LOOMWORK_PREVIEW_TOKEN : LOOMWORK_READ_TOKEN),
      commerce: () => commerceEnabled(commerceApi({ apiUrl: LOOMWORK_API_URL, token: LOOMWORK_READ_TOKEN })),
    });
  return preview ? load() : memo('index', load, (index, ttl) => bannerCacheTtl(index.site, ttl));
}

export function getAllPosts(locale?: string) {
  return memo(`posts:${locale ?? ''}`, () => loadAllPosts(client(false), locale));
}

/** The data source the page models are built from. */
export function dataSource(preview = false): DataSource {
  const c = client(preview);
  const m = <T,>(key: string, load: () => Promise<T>) => (preview ? load() : memo(key, load));
  return {
    page: (type, slug, locale) => m(`page:${type}:${slug}:${locale}`, () => c.pages.getOrNull(type, slug, { locale, levels: 2 })),
    post: (slug, locale) => m(`post:${slug}:${locale}`, () => c.posts.getOrNull(slug, { locale })),
    posts: (o) => m(`posts:${JSON.stringify(o)}`, () => c.posts.list({ excludeBody: true, ...o })),
    collection: (key, locale) => m(`collection:${key}:${locale}`, async () => (await loadCollection(c, key, locale)) ?? []),
  };
}

/** A text endpoint of the API (robots.txt, sitemaps, llms.txt). */
export function getText(path: string): Promise<{ status: number; type: string; body: string }> {
  return memo(`text:${path}`, async () => {
    const url = new URL(`${LOOMWORK_API_URL.replace(/\/+$/, '')}/v2${path}`);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${LOOMWORK_READ_TOKEN}` } });
    return { status: res.status, type: res.headers.get('content-type') ?? 'text/plain; charset=utf-8', body: await res.text() };
  });
}

// --- preview cookie -------------------------------------------------------------------

export const PREVIEW_COOKIE = 'loomwork_preview';

/** The cookie value proving draft mode was turned on with the secret (an HMAC, not the secret). */
export function previewCookieValue(): string {
  return createHmac('sha256', LOOMWORK_PREVIEW_SECRET || 'unset').update('loomwork-preview').digest('hex');
}

export function previewEnabled(): boolean {
  return !!(LOOMWORK_PREVIEW_SECRET && LOOMWORK_PREVIEW_TOKEN && !isPlaceholderSecret(LOOMWORK_PREVIEW_SECRET));
}

export function isPreviewCookie(value: string | undefined): boolean {
  if (!value || !previewEnabled()) return false;
  const a = Buffer.from(value);
  const b = Buffer.from(previewCookieValue());
  return a.length === b.length && timingSafeEqual(a, b);
}

export function checkPreviewSecret(secret: string | null): boolean {
  if (!secret || !previewEnabled()) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(LOOMWORK_PREVIEW_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}
