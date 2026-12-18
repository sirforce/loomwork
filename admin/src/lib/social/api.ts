/**
 * Reads and writes Settings → Social through the CMS proxy, so changes apply to the active environment and the API
 * audits them (field names only). The site settings endpoint replaces the whole `site` object, so a save re-reads
 * it and changes only `social` and `sharing` (like Banners and the theme editor).
 */
import { mergeSocialIntoSite, socialErrorsFromResponse, type SharingDraft, type SiteSharing, type SocialErrors, type SocialProfile } from './model';
import { proxyFetch } from '@/lib/proxy-fetch';

const SITE = '/api/cms/admin/seo/site/';

export type StoredSite = Record<string, unknown> & { social?: SocialProfile[] | null; sharing?: SiteSharing | null };

export class SocialSaveError extends Error {
  constructor(public readonly status: number, public readonly details: SocialErrors) {
    super(details.messages[0] ?? `Save failed (${status})`);
  }
}

async function readJson(res: Response): Promise<unknown> {
  return res.json().catch(() => ({}));
}

export const socialApi = {
  async getSite(): Promise<StoredSite> {
    const res = await proxyFetch(SITE, { headers: { 'Content-Type': 'application/json' } });
    const body = (await readJson(res)) as { data?: StoredSite };
    if (!res.ok) throw new SocialSaveError(res.status, socialErrorsFromResponse(body));
    return body.data ?? {};
  },

  /** Save the profiles and sharing options into the current site settings, keeping every other key. */
  async save(social: readonly SocialProfile[], sharing: SharingDraft): Promise<StoredSite> {
    const current = await socialApi.getSite();
    const res = await proxyFetch(SITE, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mergeSocialIntoSite(current, social, sharing)),
    });
    const body = (await readJson(res)) as { data?: StoredSite };
    if (!res.ok) throw new SocialSaveError(res.status, socialErrorsFromResponse(body));
    return body.data ?? {};
  },
};
