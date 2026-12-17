/**
 * Notification banners (spec 061): stamping on save and read-time filtering.
 *
 * Banners live in the site settings (`site.banners`). Their windows are evaluated when the site settings are
 * read, so a scheduled start or end needs no job. The public read returns only the banners active now and the
 * next time that changes (`banners_next_change_at`), so caches can expire exactly then.
 */
import type { SiteBanner } from './seo.types.js';

export { MAX_BANNERS } from './seo.schemas.js';

const toUtc = (v: string | null | undefined): string | null | undefined => {
  if (v === null || v === undefined) return v;
  const t = Date.parse(v);
  return Number.isNaN(t) ? v : new Date(t).toISOString();
};

/** The banner as compared between saves: times in UTC, no updated_at, keys sorted. */
function fingerprint(b: SiteBanner): string {
  const { updated_at: _ignored, ...rest } = b;
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [z]) => a.localeCompare(z))
          .map(([k, x]) => [k, norm(x)])
      );
    }
    return v;
  };
  return JSON.stringify(norm({ ...rest, starts_at: toUtc(rest.starts_at) ?? null, ends_at: toUtc(rest.ends_at) ?? null }));
}

/**
 * Store times in UTC and set `updated_at`: kept from the stored banner with the same id when nothing else
 * changed (re-ordering is not a change), otherwise `now`. Visitors' dismissals are keyed by id and updated_at,
 * so an edited banner shows again.
 */
export function stampBanners(incoming: SiteBanner[], stored: SiteBanner[] | null | undefined, now: Date = new Date()): SiteBanner[] {
  const previous = new Map((stored ?? []).map((b) => [b.id, b]));
  return incoming.map((raw) => {
    const b: SiteBanner = { ...raw };
    if (b.starts_at) b.starts_at = toUtc(b.starts_at)!;
    if (b.ends_at) b.ends_at = toUtc(b.ends_at)!;
    const old = previous.get(b.id);
    const same = old?.updated_at && fingerprint(old) === fingerprint(b);
    return { ...b, updated_at: same ? old!.updated_at! : now.toISOString() };
  });
}

const time = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};

/** Is the banner's window open at `now`? Starts are inclusive, ends exclusive; either may be open-ended. */
export function isBannerLive(b: Pick<SiteBanner, 'starts_at' | 'ends_at'>, now: Date): boolean {
  const start = time(b.starts_at);
  const end = time(b.ends_at);
  const t = now.getTime();
  return (start === null || start <= t) && (end === null || t < end);
}

export interface BannersRead {
  banners: SiteBanner[];
  /** The next start or end after now, or null when none is scheduled. */
  banners_next_change_at: string | null;
}

/** What the site settings read returns: the banners active now (all of them in preview) and the next change. */
export function bannersForRead(banners: SiteBanner[] | null | undefined, now: Date = new Date(), opts: { preview?: boolean } = {}): BannersRead {
  const list = Array.isArray(banners) ? banners : [];
  const t = now.getTime();
  let next: number | null = null;
  for (const b of list) {
    for (const edge of [time(b.starts_at), time(b.ends_at)]) {
      if (edge !== null && edge > t && (next === null || edge < next)) next = edge;
    }
  }
  return {
    banners: opts.preview ? list : list.filter((b) => isBannerLive(b, now)),
    banners_next_change_at: next === null ? null : new Date(next).toISOString(),
  };
}
