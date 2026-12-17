/**
 * The product videos on a page (the `videos` collection of the loomwork-site content): which ones a page shows,
 * their schema.org VideoObject and their video sitemap entries. Pure functions over the loaded section data.
 */
import { SITE } from './site';
import { isoDuration, num, videoByRef, type Section, type VideoView } from './cms/model';
import type { SitemapVideo } from './sitemap';

interface VideoData {
  features: Array<{ video: VideoView | null }>;
  videos: VideoView[];
}

/**
 * Every video a page shows, once each, in page order: video sections, lists of the videos collection, and the
 * videos beside features in the detailed feature list.
 */
export function pageVideos(sections: Section[], data: VideoData): VideoView[] {
  const out: VideoView[] = [];
  const add = (v: VideoView | null) => {
    if (v && !out.some((x) => x.id === v.id)) out.push(v);
  };
  for (const s of sections) {
    if (s.type === 'video') add(videoByRef(data.videos, s.fields.video));
    if (s.type === 'collection_list' && s.fields.collection === 'videos') {
      const limit = num(s.fields.limit);
      (limit ? data.videos.slice(0, limit) : data.videos).forEach(add);
    }
    if (s.type === 'collection_list' && s.fields.collection === 'features' && s.fields.layout === 'detailed') {
      data.features.forEach((f) => add(f.video));
    }
  }
  return out;
}

const abs = (url: string) => new URL(url, SITE.url).href;

/** The anchor of a video on a page (VideoPlayer's figure id). */
export const videoAnchor = (v: Pick<VideoView, 'slug'>) => `video-${v.slug}`;

/** schema.org VideoObject for a video shown on `path`. */
export function videoObject(v: VideoView, path: string): Record<string, unknown> {
  const node: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    '@id': `${new URL(path, SITE.url).href}#${videoAnchor(v)}`,
    name: v.title,
    description: v.description ?? v.caption ?? v.title,
    contentUrl: abs(v.src),
    inLanguage: 'en',
    creator: { '@id': `${SITE.url}/#organization` },
    publisher: { '@id': `${SITE.url}/#organization` },
  };
  if (v.poster) node.thumbnailUrl = abs(v.poster);
  if (v.uploadDate) node.uploadDate = v.uploadDate;
  const duration = isoDuration(v.duration);
  if (duration) node.duration = duration;
  if (v.transcript.length) node.transcript = v.transcript.join('\n');
  return node;
}

/** Video sitemap entries (videos without a poster are left out: search engines require a thumbnail). */
export function sitemapVideos(videos: VideoView[]): SitemapVideo[] {
  return videos
    .filter((v) => v.poster)
    .map((v) => ({
      thumbnail_loc: v.poster!,
      title: v.title,
      description: v.description ?? v.caption ?? v.title,
      content_loc: v.src,
      duration: v.duration,
      publication_date: v.uploadDate,
    }));
}
