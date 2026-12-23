/**
 * The website's CMS access (server only): the Loomwork tenant's Production environment through `@loomwork-cms/client`,
 * with the read key from LOOMWORK_READ_TOKEN. Every read goes through the content cache (cache.ts): 5 minutes in
 * memory (LOOMWORK_CACHE_TTL), cleared by /api/revalidate, the last good copy served when the CMS is down, and a
 * CmsUnavailableError (a 503 page) when there has never been a copy.
 */
import { LOOMWORK_API_INTERNAL_URL, LOOMWORK_API_URL, LOOMWORK_CACHE_TTL, LOOMWORK_READ_TOKEN } from 'astro:env/server';
import { createClient, type LoomworkClient, type Page, type Post, type Redirect, type SiteSettings } from '@loomwork-cms/client';
import { createContentCache } from './cache';
import { bannerCacheTtl } from '../loomwork/banners';
import { formFilesMode, type FormFilesMode } from '../loomwork/forms';
import type { UploadFile } from '../loomwork/form-upload';
import type { ItemLike } from './model';

export const cache = createContentCache({ ttlMs: (import.meta.env.DEV ? 0 : LOOMWORK_CACHE_TTL) * 1000 });

function client(headers?: Record<string, string>): LoomworkClient {
  if (!LOOMWORK_API_URL || !LOOMWORK_READ_TOKEN) throw new Error('LOOMWORK_API_URL and LOOMWORK_READ_TOKEN are not set');
  // Server-to-server calls use the private address when one is set
  return createClient({ baseUrl: LOOMWORK_API_INTERNAL_URL || LOOMWORK_API_URL, token: LOOMWORK_READ_TOKEN, ...(headers && { requestInit: { headers } }) });
}

/** A page by type and slug (null when it doesn't exist), references expanded two levels. */
export const getPage = (type: string, slug: string) => cache.get(`page:${type}/${slug}`, () => client().pages.getOrNull(type, slug, { levels: 2 })) as Promise<Page | null>;

/** Every page of a type (quick starts). */
export const getPages = (type: string) =>
  cache.get(`pages:${type}`, async () => {
    const out: Page[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await client().pages.list(type, { page, pageSize: 100 });
      out.push(...res.data);
      if (!res.meta.next_page) break;
    }
    return out;
  });

/** Every item of a collection. */
export const getItems = (key: string) =>
  cache.get(`items:${key}`, async () => {
    const out: ItemLike[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await client().collections.list(key, { page, pageSize: 100 });
      out.push(...(res.data as unknown as ItemLike[]));
      if (!res.meta.next_page) break;
    }
    return out;
  });

/** Every published post, newest first, without bodies. */
export const getPosts = () =>
  cache.get('posts', async () => {
    const out: Post[] = [];
    for (let page = 1; page <= 50; page++) {
      const res = await client().posts.list({ page, pageSize: 50, excludeBody: true });
      out.push(...res.data);
      if (!res.meta.next_page) break;
    }
    return out.sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''));
  });

export const getPost = (slug: string) => cache.get(`post:${slug}`, () => client().posts.getOrNull(slug)) as Promise<Post | null>;

/** The redirects managed in Loomwork; never fails (no redirects when the CMS has never answered). */
export const getRedirects = () => cache.get('redirects', () => client().seo.redirects()).catch(() => [] as Redirect[]);

/**
 * The site settings (name, SEO defaults, the theme (spec 060) and banners (spec 061)). Kept no longer than the next
 * banner start or end, so scheduled banners appear and go on time.
 */
export const getSiteSettings = () =>
  cache.get('site', () => client().seo.site(), (site: SiteSettings, ttl) => bannerCacheTtl(site, ttl)) as Promise<SiteSettings>;

/** Forms: the read key, never cached, with the visitor's address and browser forwarded for rate limits and spam checks. */
export const formsClient = (forward: Record<string, string> = {}): LoomworkClient & { files: FormFilesMode } =>
  // `loadForm` marks the forms with what their file fields do
  Object.assign(client(forward), { files: formFiles() });

/**
 * What a form's file fields do (spec 081), read from the environment when a form is loaded: LOOMWORK_FORM_FILES =
 * upload (the default), demo or off. LOOMWORK_DEMO_FILES=true still means demo, whatever else is set: with it a
 * file field shows a picker for demonstration and the chosen file never leaves the browser.
 */
export const formFiles = (): FormFilesMode => {
  const env = typeof process !== 'undefined' ? process.env : undefined;
  return formFilesMode({ LOOMWORK_FORM_FILES: env?.LOOMWORK_FORM_FILES, LOOMWORK_DEMO_FILES: env?.LOOMWORK_DEMO_FILES, LOOMWORK_DEMO: env?.LOOMWORK_DEMO });
};

/** Passes a form's file on to the forms API with the read key and the visitor's forwarded address (spec 081). */
export const formUploader = (forward: Record<string, string> = {}): UploadFile => (key, field, file, filename) =>
  formsClient(forward).forms.uploadFile(key, field, file, { filename });
