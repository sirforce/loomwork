/**
 * Reads and writes the site settings for Settings → Theme through the CMS proxy
 * (`/api/cms/admin/seo/site/`), so the change applies to the active environment and
 * the API records it in the audit log. The endpoint replaces the whole `site`
 * object, so a save re-reads it and changes only `theme`.
 */
import { mergeThemeIntoSite, themeErrorsFromResponse, type SiteTheme, type ThemeForm, type ThemeServerErrors } from './model';
import { proxyFetch } from '@/lib/proxy-fetch';

const SITE = '/api/cms/admin/seo/site/';

export type StoredSite = Record<string, unknown> & { theme?: SiteTheme | null };

export class ThemeSaveError extends Error {
  constructor(public readonly status: number, public readonly errors: ThemeServerErrors) {
    super(errors.general[0] ?? Object.values(errors.fields)[0] ?? `Save failed (${status})`);
  }
}

async function readJson(res: Response): Promise<unknown> {
  return res.json().catch(() => ({}));
}

export const themeApi = {
  async getSite(): Promise<StoredSite> {
    const res = await proxyFetch(SITE, { headers: { 'Content-Type': 'application/json' } });
    const body = (await readJson(res)) as { data?: StoredSite };
    if (!res.ok) throw new ThemeSaveError(res.status, themeErrorsFromResponse(body));
    return body.data ?? {};
  },

  /** Save the theme into the current site settings, keeping every other key. Returns the saved site. */
  async saveTheme(form: ThemeForm): Promise<StoredSite> {
    const current = await themeApi.getSite();
    const res = await proxyFetch(SITE, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mergeThemeIntoSite(current, form)),
    });
    const body = (await readJson(res)) as { data?: StoredSite };
    if (!res.ok) throw new ThemeSaveError(res.status, themeErrorsFromResponse(body));
    return body.data ?? {};
  },
};
