/**
 * Images and videos in structured data and sitemaps (spec 063): schema.org ImageObject and VideoObject built from
 * the media library's credit and licence fields, and the main images and videos of an item for sitemaps.
 * Pure functions; the media rows come in through a lookup (see seo-media.ts).
 */
import type { ResolvedSeo, SeoItem } from './seo.types.js';

/** What the media library knows about a file, keyed by its URL. */
export interface MediaInfo {
  url: string;
  mime_type: string;
  width: number | null;
  height: number | null;
  /** Seconds, for audio and video. */
  duration: number | null;
  /** ISO 8601 */
  created_at: string;
  alt: string | null;
  credit: string | null;
  creator: string | null;
  creator_url: string | null;
  license: string | null;
  license_url: string | null;
  acquire_license_page: string | null;
}

export type MediaLookup = (url: string) => MediaInfo | null;

export const lookupFrom = (rows: MediaInfo[]): MediaLookup => {
  const map = new Map(rows.map((r) => [r.url, r]));
  return (url) => map.get(url) ?? null;
};

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const URLISH = /^(https?:\/\/|\/)\S+$/;

/** Every string in a value that looks like a URL or a site path: the candidates for a media lookup. */
export function collectUrls(value: unknown, out = new Set<string>()): string[] {
  if (typeof value === 'string') {
    if (URLISH.test(value.trim()) && value.length < 2048) out.add(value.trim());
  } else if (Array.isArray(value)) value.forEach((v) => collectUrls(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectUrls(v, out));
  return [...out];
}

/** Loomwork credits itself as an organization; other creators are people (photographers, illustrators). */
export function creatorNode(name: string | null, url: string | null): Record<string, unknown> | null {
  if (!name) return null;
  return { '@type': /^loomwork$/i.test(name) ? 'Organization' : 'Person', name, ...(url ? { url } : {}) };
}

/**
 * A schema.org ImageObject: contentUrl, size, caption (the alt text), creditText, creator, license and
 * acquireLicensePage, each only when known.
 */
export function imageObject(url: string, alt: string | null, info: MediaInfo | null): Record<string, unknown> {
  const node: Record<string, unknown> = { '@type': 'ImageObject', contentUrl: url, url };
  if (info?.width) node.width = info.width;
  if (info?.height) node.height = info.height;
  const caption = str(alt) ?? str(info?.alt);
  if (caption) node.caption = caption;
  if (str(info?.credit)) node.creditText = info!.credit;
  const creator = creatorNode(str(info?.creator), str(info?.creator_url));
  if (creator) node.creator = creator;
  if (str(info?.license_url)) node.license = info!.license_url;
  if (str(info?.acquire_license_page)) node.acquireLicensePage = info!.acquire_license_page;
  return node;
}

/** Seconds as an ISO 8601 duration (PT1M5S). */
export function isoDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s || (!h && !m) ? `${s}S` : ''}`;
}

const VIDEO_EXT = /\.(mp4|m4v|webm|mov)(\?|#|$)/i;
const isVideo = (url: string, lookup: MediaLookup) => {
  const info = lookup(url);
  return info ? info.mime_type.startsWith('video/') : VIDEO_EXT.test(url);
};

/** A URL from a media value: a string, an object with url/src, or the first of a list. */
function mediaUrl(value: unknown): string | null {
  if (Array.isArray(value)) return value.length ? mediaUrl(value[0]) : null;
  if (typeof value === 'string') return URLISH.test(value.trim()) ? value.trim() : null;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return mediaUrl(o.url ?? o.src ?? null);
  }
  return null;
}

const stripTags = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export interface PageVideo {
  name: string;
  description: string;
  thumbnail: string;
  content: string;
  uploaded: string | null;
  duration: number | null;
  media: MediaInfo | null;
}

const THUMBNAIL_KEYS = ['poster', 'thumbnail', 'thumbnail_image', 'poster_image', 'image', 'cover_image', 'hero_image'];
const NAME_KEYS = ['title', 'name', 'heading', 'headline'];
const DESCRIPTION_KEYS = ['caption', 'description', 'summary', 'video_caption', 'poster_alt'];

/**
 * The videos of an item: each object in its fields holding video URLs is one video (an MP4 preferred as the
 * content URL, the first one listed being the largest), with its poster or image as the thumbnail, falling back to
 * the page's image. Without any thumbnail a video is left out (search engines require one). At most 10.
 */
export function pageVideos(
  item: SeoItem,
  lookup: MediaLookup,
  fallback: { image: string | null; description: string | null }
): PageVideo[] {
  const out: PageVideo[] = [];
  const seen = new Set<string>();
  const visit = (o: Record<string, unknown>) => {
    const videos = Object.values(o)
      .map((v) => (typeof v === 'string' ? v.trim() : null))
      .filter((v): v is string => !!v && URLISH.test(v) && isVideo(v, lookup));
    if (videos.length) {
      const content = videos.find((v) => /\.mp4(\?|#|$)/i.test(v) || lookup(v)?.mime_type === 'video/mp4') ?? videos[0]!;
      if (!seen.has(content)) {
        seen.add(content);
        const info = lookup(content);
        const thumbnail = THUMBNAIL_KEYS.map((k) => mediaUrl(o[k])).find((u) => u && !isVideo(u, lookup)) ?? fallback.image;
        const name = NAME_KEYS.map((k) => str(o[k])).find(Boolean) ?? str(item.fields.headline) ?? item.title;
        const rawDescription = DESCRIPTION_KEYS.map((k) => str(o[k])).find(Boolean);
        const duration = info?.duration ?? (typeof o.video_duration === 'number' ? o.video_duration : typeof o.duration === 'number' ? o.duration : null);
        if (thumbnail) {
          out.push({
            name: stripTags(name),
            description: rawDescription ? stripTags(rawDescription) : fallback.description ?? stripTags(name),
            thumbnail,
            content,
            uploaded: info?.created_at ?? item.published ?? item.updated ?? null,
            duration,
            media: info,
          });
        }
      }
    }
    for (const v of Object.values(o)) walk(v);
  };
  const walk = (v: unknown) => {
    if (out.length >= 10) return;
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') visit(v as Record<string, unknown>);
  };
  visit(item.fields);
  return out.slice(0, 10);
}

/** A schema.org VideoObject for one of the item's videos. */
export function videoObject(v: PageVideo): Record<string, unknown> {
  const node: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: v.name,
    description: v.description,
    thumbnailUrl: v.thumbnail,
    contentUrl: v.content,
  };
  if (v.uploaded) node.uploadDate = v.uploaded;
  const duration = isoDuration(v.duration);
  if (duration) node.duration = duration;
  if (v.media?.width) node.width = v.media.width;
  if (v.media?.height) node.height = v.media.height;
  if (str(v.media?.credit)) node.creditText = v.media!.credit;
  const creator = creatorNode(str(v.media?.creator), str(v.media?.creator_url));
  if (creator) node.creator = creator;
  if (str(v.media?.license_url)) node.license = v.media!.license_url;
  if (str(v.media?.acquire_license_page)) node.acquireLicensePage = v.media!.acquire_license_page;
  return node;
}

/** Field names that hold an item's main images: hero, featured, cover, gallery, photos, posters. */
const MAIN_IMAGE_KEY = /(^|_)(image|images|gallery|photo|photos|poster|cover|thumbnail)$/i;
export const MAX_SITEMAP_IMAGES = 1000;

export interface SitemapImage {
  loc: string;
  title?: string | null;
}
export interface SitemapVideo {
  thumbnail_loc: string;
  title: string;
  description: string;
  content_loc: string;
  duration: number | null;
  publication_date: string | null;
}

/**
 * The images and videos of an item for its sitemap entry: the share image, then images in hero, featured, cover
 * and gallery fields (at most 1,000), skipping the site-wide default share image and video files; and its videos.
 */
export function sitemapMedia(
  item: SeoItem,
  resolved: ResolvedSeo,
  lookup: MediaLookup,
  defaultImage: string | null | undefined
): { images: SitemapImage[]; videos: SitemapVideo[] } {
  const images: SitemapImage[] = [];
  const seen = new Set<string>();
  const add = (url: string | null, title: string | null) => {
    if (!url || seen.has(url) || url === defaultImage || isVideo(url, lookup) || images.length >= MAX_SITEMAP_IMAGES) return;
    seen.add(url);
    images.push({ loc: url, title: title ?? lookup(url)?.alt ?? null });
  };
  add(resolved.open_graph.image, resolved.open_graph.image_alt);
  if (item.featured_image) add(item.featured_image, item.featured_image_alt ?? null);
  const walk = (v: unknown, key: string | null, alt: string | null) => {
    if (images.length >= MAX_SITEMAP_IMAGES) return;
    if (typeof v === 'string' || (v && typeof v === 'object' && !Array.isArray(v) && ('url' in v || 'src' in v))) {
      if (key && MAIN_IMAGE_KEY.test(key)) {
        const o = typeof v === 'object' ? (v as Record<string, unknown>) : null;
        add(mediaUrl(v), str(o?.alt) ?? alt);
      }
      return;
    }
    if (Array.isArray(v)) v.forEach((x) => walk(x, key, null));
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      for (const [k, x] of Object.entries(o)) walk(x, k, str(o[`${k}_alt`]));
    }
  };
  walk(item.fields, null, null);
  const videos = pageVideos(item, lookup, { image: resolved.open_graph.image, description: resolved.description }).map((v) => ({
    thumbnail_loc: v.thumbnail,
    title: v.name.slice(0, 100),
    description: v.description.slice(0, 2048),
    content_loc: v.content,
    duration: v.duration,
    publication_date: v.uploaded,
  }));
  return { images, videos };
}
