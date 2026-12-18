/**
 * Reads and writes Settings → Banners through the CMS proxy, so changes apply to the active environment and the
 * API audits them. The site settings endpoint replaces the whole `site` object, so a save re-reads it and
 * changes only `banners` (like the theme editor).
 *
 * Path suggestions come from the site's sitemap (`/seo/sitemap.xml` and its child sitemaps: every indexable
 * page, post and collection item at its real URL) plus the paths in the site's navigation menus.
 */
import { bannerErrorsFromResponse, mergeBannersIntoSite, normalizeBannerPath, type SiteBanner } from './model';
import { proxyFetch } from '@/lib/proxy-fetch';

const SITE = '/api/cms/admin/seo/site/';
const LOCALES = '/api/cms/admin/locales/';
const SITEMAP = '/api/cms/seo/sitemap.xml';

export type StoredSite = Record<string, unknown> & { banners?: SiteBanner[] | null };

export class BannerSaveError extends Error {
  constructor(public readonly status: number, public readonly errors: string[]) {
    super(errors[0] ?? `Save failed (${status})`);
  }
}

async function readJson(res: Response): Promise<unknown> {
  return res.json().catch(() => ({}));
}

/** The `<loc>` values of a sitemap or sitemap index. */
export function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}

/** A sitemap URL as a site path ("https://x.example/blog/a" → "/blog/a"). */
export function locToPath(loc: string): string | null {
  try {
    return normalizeBannerPath(new URL(loc, 'http://site.invalid').pathname);
  } catch {
    return null;
  }
}

/** Paths in the site's navigation menus. */
export function navigationPaths(site: StoredSite): string[] {
  const nav = (site.navigation ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  for (const menu of Object.values(nav)) {
    if (!Array.isArray(menu)) continue;
    for (const item of menu as Array<{ path?: unknown }>) {
      if (typeof item?.path === 'string' && item.path.startsWith('/')) out.push(normalizeBannerPath(item.path));
    }
  }
  return out;
}

export const bannersApi = {
  async getSite(): Promise<StoredSite> {
    const res = await proxyFetch(SITE, { headers: { 'Content-Type': 'application/json' } });
    const body = (await readJson(res)) as { data?: StoredSite };
    if (!res.ok) throw new BannerSaveError(res.status, bannerErrorsFromResponse(body));
    return body.data ?? {};
  },

  /** Save the banners into the current site settings, keeping every other key. Returns the saved site. */
  async saveBanners(banners: readonly SiteBanner[]): Promise<StoredSite> {
    const current = await bannersApi.getSite();
    const res = await proxyFetch(SITE, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mergeBannersIntoSite(current, banners)),
    });
    const body = (await readJson(res)) as { data?: StoredSite };
    if (!res.ok) throw new BannerSaveError(res.status, bannerErrorsFromResponse(body));
    return body.data ?? {};
  },

  /** The environment's locales; empty when they can't be read. */
  async getLocales(): Promise<{ locales: string[]; defaultLocale: string | null }> {
    try {
      const res = await proxyFetch(LOCALES, { headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) return { locales: [], defaultLocale: null };
      const body = (await readJson(res)) as { data?: { locales?: unknown; default_locale?: unknown } };
      const locales = Array.isArray(body.data?.locales) ? body.data!.locales.filter((l): l is string => typeof l === 'string') : [];
      return { locales, defaultLocale: typeof body.data?.default_locale === 'string' ? body.data.default_locale : null };
    } catch {
      return { locales: [], defaultLocale: null };
    }
  },

  /** Known page paths from the sitemap (index and children); empty when it can't be read. */
  async getSitemapPaths(): Promise<string[]> {
    const text = async (url: string) => {
      try {
        const res = await proxyFetch(url);
        return res.ok ? await res.text() : '';
      } catch {
        return '';
      }
    };
    const index = await text(SITEMAP);
    const children = sitemapLocs(index)
      .map(locToPath)
      .filter((p): p is string => !!p && /^\/sitemaps\/[^/]+\.xml$/.test(p));
    const pages = await Promise.all(children.map((p) => text(`/api/cms/seo${p}`)));
    const paths = pages.flatMap(sitemapLocs).map(locToPath).filter((p): p is string => !!p);
    return [...new Set(paths)];
  },
};
