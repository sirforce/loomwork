import { describe, expect, it } from 'vitest';
import { featureView, formatLength, isoDuration, videoView, type VideoView } from '../../src/lib/cms/model';
import { pageVideos, sitemapVideos, videoObject } from '../../src/lib/videos';
import { urlsetXml } from '../../src/lib/sitemap';

const item = (id: number, fields: Record<string, unknown>) => ({ ...fields, meta: { id } });
const reel = item(8, {
  title: 'One CMS behind seven very different sites',
  slug: 'overview-reel',
  video: 'https://media.example/video-overview-reel.mp4',
  poster: 'https://media.example/video-overview-reel-poster.jpg',
  poster_alt: 'Still from the reel',
  caption: 'Pages, posts, forms and more.',
  description: 'Sixteen moments from the other seven videos.',
  duration: 92,
  upload_date: '2026-12-17',
  transcript: 'Edit a page: typed fields\n\nSave, and the site refreshes itself\n',
  sort_order: 10,
});
const forms = item(4, { ...reel, title: 'Forms', slug: 'forms', video: 'https://media.example/video-forms.mp4', duration: 45 });

describe('video lengths', () => {
  it('formats seconds as m:ss for people', () => {
    expect(formatLength(45)).toBe('0:45');
    expect(formatLength(92)).toBe('1:32');
    expect(formatLength(3600 + 5)).toBe('1:00:05');
    expect(formatLength(null)).toBeNull();
  });

  it('formats seconds as an ISO 8601 duration for structured data', () => {
    expect(isoDuration(45)).toBe('PT45S');
    expect(isoDuration(92)).toBe('PT1M32S');
    expect(isoDuration(120)).toBe('PT2M');
    expect(isoDuration(0)).toBeNull();
  });
});

describe('videoView', () => {
  it('reads a videos collection item', () => {
    const v = videoView(reel)!;
    expect(v).toMatchObject({
      id: 8,
      slug: 'overview-reel',
      title: 'One CMS behind seven very different sites',
      src: 'https://media.example/video-overview-reel.mp4',
      poster: 'https://media.example/video-overview-reel-poster.jpg',
      posterAlt: 'Still from the reel',
      caption: 'Pages, posts, forms and more.',
      description: 'Sixteen moments from the other seven videos.',
      duration: 92,
      length: '1:32',
      uploadDate: '2026-12-17',
    });
    expect(v.transcript).toEqual(['Edit a page: typed fields', 'Save, and the site refreshes itself']);
  });

  it('is null without a video file or a title', () => {
    expect(videoView(item(1, { title: 'x' }))).toBeNull();
    expect(videoView(item(1, { video: 'https://m/v.mp4' }))).toBeNull();
  });

  it('features resolve their video reference', () => {
    const videos = [videoView(reel)!, videoView(forms)!];
    expect(featureView(item(1, { name: 'Forms', slug: 'forms', video: 4 }), videos).video?.slug).toBe('forms');
    expect(featureView(item(1, { name: 'Forms', slug: 'forms', video: { meta: { id: 8 } } }), videos).video?.slug).toBe('overview-reel');
    expect(featureView(item(1, { name: 'Forms', slug: 'forms' }), videos).video).toBeNull();
    expect(featureView(item(1, { name: 'Forms', slug: 'forms', video: 4 })).video).toBeNull();
  });
});

describe('the videos on a page', () => {
  const videos = [videoView(reel)!, videoView(forms)!];
  const data = { features: [], frameworks: [], demos: [], faqs: [], videos };

  it('come from video sections, video lists and features, once each, in page order', () => {
    const features = [featureView(item(1, { name: 'Forms', slug: 'forms', video: 4 }), videos)];
    const sections = [
      { type: 'video', fields: { video: 8 } },
      { type: 'collection_list', fields: { collection: 'features', layout: 'detailed' } },
      { type: 'collection_list', fields: { collection: 'videos' } },
    ];
    expect(pageVideos(sections, { ...data, features }).map((v) => v.slug)).toEqual(['overview-reel', 'forms']);
  });

  it('feature cards (the home page list) show no videos', () => {
    const features = [featureView(item(1, { name: 'Forms', slug: 'forms', video: 4 }), videos)];
    expect(pageVideos([{ type: 'collection_list', fields: { collection: 'features' } }], { ...data, features })).toEqual([]);
  });

  it('a limited video list counts only the videos it shows', () => {
    expect(pageVideos([{ type: 'collection_list', fields: { collection: 'videos', limit: 1 } }], data).map((v) => v.slug)).toEqual(['overview-reel']);
  });
});

describe('VideoObject and the video sitemap', () => {
  const v: VideoView = videoView(reel)!;

  it('VideoObject has what search engines need', () => {
    expect(videoObject(v, '/tour/')).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'VideoObject',
      '@id': 'https://www.loomwork.link/tour/#video-overview-reel',
      name: 'One CMS behind seven very different sites',
      description: 'Sixteen moments from the other seven videos.',
      thumbnailUrl: 'https://media.example/video-overview-reel-poster.jpg',
      contentUrl: 'https://media.example/video-overview-reel.mp4',
      uploadDate: '2026-12-17',
      duration: 'PT1M32S',
      inLanguage: 'en',
    });
    expect(videoObject(v, '/tour/').transcript).toContain('Edit a page');
  });

  it('relative media URLs become absolute', () => {
    const local = videoView(item(1, { ...reel, video: '/media/v.mp4', poster: '/media/p.jpg' }))!;
    expect(videoObject(local, '/').contentUrl).toBe('https://www.loomwork.link/media/v.mp4');
  });

  it('sitemap entries carry thumbnail, title, description, file and length', () => {
    const xml = urlsetXml('https://www.loomwork.link', [{ path: '/tour/', videos: sitemapVideos([v]) }]);
    expect(xml).toContain('<video:content_loc>https://media.example/video-overview-reel.mp4</video:content_loc>');
    expect(xml).toContain('<video:thumbnail_loc>https://media.example/video-overview-reel-poster.jpg</video:thumbnail_loc>');
    expect(xml).toContain('<video:duration>92</video:duration>');
    expect(xml).toContain('<video:publication_date>2026-12-17</video:publication_date>');
  });
});
