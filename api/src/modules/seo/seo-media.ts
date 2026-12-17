/**
 * Media library rows for SEO (spec 063): what resolveSeo needs to turn image and video URLs into ImageObject and
 * VideoObject nodes. One query per request, for the URLs the items actually use.
 */
import type { Media } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { collectUrls, lookupFrom, type MediaInfo, type MediaLookup } from './media-objects.js';
import type { SeoContext } from './site.service.js';

type MediaRow = Pick<
  Media,
  'url' | 'mimeType' | 'width' | 'height' | 'duration' | 'createdAt' | 'metadata' | 'credit' | 'creator' | 'creatorUrl' | 'license' | 'licenseUrl' | 'acquireLicensePage'
>;

const altOf = (metadata: unknown): string | null => {
  const alt = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>).alt : null;
  return typeof alt === 'string' && alt.trim() ? alt : null;
};

export function mediaInfo(m: MediaRow): MediaInfo {
  return {
    url: m.url,
    mime_type: m.mimeType,
    width: m.width,
    height: m.height,
    duration: m.duration,
    created_at: m.createdAt.toISOString(),
    alt: altOf(m.metadata),
    credit: m.credit,
    creator: m.creator,
    creator_url: m.creatorUrl,
    license: m.license,
    license_url: m.licenseUrl,
    acquire_license_page: m.acquireLicensePage,
  };
}

/** A lookup over the environment's media for the URLs found in `sources` (any values: versions, fields). */
export async function loadMediaLookup(organizationId: string, sources: unknown): Promise<MediaLookup> {
  const urls = collectUrls(sources);
  if (!urls.length) return () => null;
  try {
    const rows = await prisma.media.findMany({
      where: { organizationId, deletedAt: null, url: { in: urls } },
      select: {
        url: true, mimeType: true, width: true, height: true, duration: true, createdAt: true, metadata: true,
        credit: true, creator: true, creatorUrl: true, license: true, licenseUrl: true, acquireLicensePage: true,
      },
    });
    return lookupFrom(rows.map(mediaInfo));
  } catch {
    // Structured data is an enhancement: without the media rows, images stay plain URLs
    return () => null;
  }
}

/** The context with a media lookup for the URLs in `sources`. */
export async function withMedia(ctx: SeoContext, organizationId: string, sources: unknown): Promise<SeoContext> {
  return { ...ctx, media: await loadMediaLookup(organizationId, sources) };
}

/** Credit and licence details of an image for API consumers (e.g. product images), only the known ones. */
export function mediaDetails(info: MediaInfo | null): Partial<Pick<MediaInfo, 'width' | 'height' | 'credit' | 'creator' | 'creator_url' | 'license' | 'license_url' | 'acquire_license_page'>> {
  if (!info) return {};
  const out: Record<string, unknown> = {};
  for (const k of ['width', 'height', 'credit', 'creator', 'creator_url', 'license', 'license_url', 'acquire_license_page'] as const) {
    if (info[k] !== null && info[k] !== undefined && info[k] !== '') out[k] = info[k];
  }
  return out;
}
