/** Sitemap XML (sitemaps.org protocol, with Google's image and video extensions) for the server-rendered site. */
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const abs = (base: string, path: string) => xml(new URL(path, base).href);

export interface SitemapImage {
  loc: string;
  title?: string | null;
}
export interface SitemapVideo {
  thumbnail_loc: string;
  title: string;
  description: string;
  content_loc: string;
  duration?: number | null;
  /** ISO 8601 date or date-time */
  publication_date?: string | null;
}
export interface SitemapEntry {
  path: string;
  lastmod?: Date | null;
  images?: SitemapImage[];
  videos?: SitemapVideo[];
}

/** At most this many images per URL (the image sitemap limit). */
export const MAX_IMAGES = 1000;

export function sitemapIndexXml(base: string, children: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${children.map((c) => `  <sitemap><loc>${abs(base, c)}</loc></sitemap>`).join('\n')}
</sitemapindex>
`;
}

function mediaXml(base: string, e: SitemapEntry): string {
  let out = '';
  for (const img of (e.images ?? []).slice(0, MAX_IMAGES)) {
    out += `<image:image><image:loc>${abs(base, img.loc)}</image:loc>${img.title ? `<image:title>${xml(img.title)}</image:title>` : ''}</image:image>`;
  }
  for (const v of e.videos ?? []) {
    out +=
      `<video:video><video:thumbnail_loc>${abs(base, v.thumbnail_loc)}</video:thumbnail_loc><video:title>${xml(v.title.slice(0, 100))}</video:title>` +
      `<video:description>${xml(v.description.slice(0, 2048))}</video:description><video:content_loc>${abs(base, v.content_loc)}</video:content_loc>` +
      `${typeof v.duration === 'number' && v.duration > 0 ? `<video:duration>${Math.max(1, Math.min(28800, Math.round(v.duration)))}</video:duration>` : ''}` +
      `${v.publication_date ? `<video:publication_date>${xml(v.publication_date)}</video:publication_date>` : ''}</video:video>`;
  }
  return out;
}

export function urlsetXml(base: string, entries: SitemapEntry[]): string {
  const rows = entries.map(
    (e) =>
      `  <url><loc>${abs(base, e.path)}</loc>${e.lastmod && !Number.isNaN(e.lastmod.valueOf()) ? `<lastmod>${e.lastmod.toISOString().slice(0, 10)}</lastmod>` : ''}${mediaXml(base, e)}</url>`
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${rows.join('\n')}
</urlset>
`;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const URLISH = /^(https?:\/\/|\/)\S+$/;
const VIDEO = /\.(mp4|webm|m4v|mov)(\?|#|$)/i;
/** Fields that hold a page's main images: hero, image, cover, gallery, screenshot, poster (and their _dark variants). */
const IMAGE_KEY = /(^|_)(image|images|gallery|photo|photos|poster|cover|thumbnail|screenshot|screenshots)(_dark|_light)?$/i;

function urlOf(v: unknown): { url: string; alt: string | null } | null {
  if (typeof v === 'string') return URLISH.test(v.trim()) ? { url: v.trim(), alt: null } : null;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const url = str(o.url) ?? str(o.src);
    return url && URLISH.test(url) ? { url, alt: str(o.alt) } : null;
  }
  return null;
}

/** The main images in a page's fields (sections included), once each, at most 1,000. */
export function fieldImages(fields: unknown, seed: SitemapImage[] = []): SitemapImage[] {
  const out: SitemapImage[] = [];
  const seen = new Set<string>();
  const add = (url: string, title: string | null) => {
    if (seen.has(url) || VIDEO.test(url) || out.length >= MAX_IMAGES) return;
    seen.add(url);
    out.push({ loc: url, title });
  };
  for (const s of seed) add(s.loc, s.title ?? null);
  const walk = (v: unknown, key: string | null, alt: string | null) => {
    if (out.length >= MAX_IMAGES) return;
    const media = key && IMAGE_KEY.test(key) ? urlOf(v) : null;
    if (media) return add(media.url, media.alt ?? alt);
    if (Array.isArray(v)) v.forEach((x) => walk(x, key, null));
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      for (const [k, x] of Object.entries(o)) walk(x, k, str(o[`${k}_alt`]));
    }
  };
  walk(fields, null, null);
  return out;
}

/** Videos in a page's fields: an object holding a video URL (MP4 preferred) and a poster or image. */
export function fieldVideos(fields: unknown): SitemapVideo[] {
  const out: SitemapVideo[] = [];
  const visit = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    const videos = Object.values(o).map(str).filter((u): u is string => !!u && URLISH.test(u) && VIDEO.test(u));
    const thumbnail = ['poster', 'thumbnail', 'image'].map((k) => urlOf(o[k])?.url).find(Boolean);
    const title = str(o.title) ?? str(o.heading) ?? str(o.headline);
    if (videos.length && thumbnail && title) {
      out.push({
        thumbnail_loc: thumbnail,
        title,
        description: str(o.caption) ?? str(o.description) ?? str(o.summary) ?? title,
        content_loc: videos.find((u) => /\.mp4(\?|#|$)/i.test(u)) ?? videos[0]!,
      });
    }
    Object.values(o).forEach(visit);
  };
  visit(fields);
  return out;
}
