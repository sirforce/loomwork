/**
 * Spec 063 §2-3: ImageObject and VideoObject in resolveSeo, and the images and videos of a page for sitemaps.
 */
import { describe, it, expect } from 'vitest';
import { resolveSeo } from '../../../src/modules/seo/resolve-seo.js';
import {
  collectUrls,
  imageObject,
  isoDuration,
  lookupFrom,
  pageVideos,
  sitemapMedia,
  type MediaInfo,
} from '../../../src/modules/seo/media-objects.js';
import { validateJsonLd } from '../../../src/modules/seo/json-ld-validate.js';
import type { SeoItem, SiteSettings, TypeSeoConfig } from '../../../src/modules/seo/seo.types.js';

const site: SiteSettings = {
  name: 'Ember & Oak Coffee',
  base_url: 'https://emberandoak.example',
  default_locale: 'en',
  default_og_image: 'https://cdn.example/og-default.png',
  organization: { name: 'Ember & Oak Coffee' },
};

const media = (over: Partial<MediaInfo> & { url: string }): MediaInfo => ({
  mime_type: 'image/jpeg',
  width: 1600,
  height: 1067,
  duration: null,
  created_at: '2026-12-01T10:00:00.000Z',
  alt: null,
  credit: null,
  creator: null,
  creator_url: null,
  license: null,
  license_url: null,
  acquire_license_page: null,
  ...over,
});

const PHOTO = media({
  url: 'https://cdn.example/beans.jpg',
  alt: 'Roasted beans in a scoop',
  credit: 'Photo: Ada Example (CC0 1.0), via Flickr',
  creator: 'Ada Example',
  creator_url: 'https://photos.example/ada',
  license: 'CC0 1.0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  acquire_license_page: 'https://photos.example/beans',
});
const BAG = media({
  url: 'https://cdn.example/bag-huila.png',
  mime_type: 'image/png',
  width: 1200,
  height: 1200,
  credit: 'Loomwork (loomwork.link)',
  creator: 'Loomwork',
  creator_url: 'https://www.loomwork.link',
  license: 'CC0 1.0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  acquire_license_page: 'https://www.loomwork.link',
});
const HERO_MP4 = media({ url: 'https://cdn.example/hero-loop-1080.mp4', mime_type: 'video/mp4', width: 1920, height: 1080, duration: 16, credit: 'Loomwork (loomwork.link)', creator: 'Loomwork', license_url: 'https://creativecommons.org/publicdomain/zero/1.0/' });
const HERO_720 = media({ url: 'https://cdn.example/hero-loop-720.mp4', mime_type: 'video/mp4', width: 1280, height: 720, duration: 16 });
const HERO_WEBM = media({ url: 'https://cdn.example/hero-loop-1080.webm', mime_type: 'video/webm', duration: 16 });
const POSTER = media({ url: 'https://cdn.example/hero-poster.jpg', credit: 'Loomwork (loomwork.link)', creator: 'Loomwork' });
const CLIP = media({ url: 'https://cdn.example/work-barn.mp4', mime_type: 'video/mp4', width: 1280, height: 720, duration: 8, created_at: '2026-11-02T08:00:00.000Z' });
const STILL = media({ url: 'https://cdn.example/work-barn.jpg' });

const lookup = lookupFrom([PHOTO, BAG, HERO_MP4, HERO_720, HERO_WEBM, POSTER, CLIP, STILL]);

const post: SeoItem = {
  kind: 'post',
  slug: 'harvest',
  title: 'The Huila harvest',
  fields: {},
  body: '<p>We spent a week on the farms in Huila during the harvest, picking and sorting cherries.</p>',
  summary: 'A week in Huila.',
  featured_image: PHOTO.url,
  featured_image_alt: 'Roasted beans in a scoop',
  published: '2026-02-01T00:00:00.000Z',
  updated: '2026-02-03T00:00:00.000Z',
  author: { name: 'Maren Holt' },
};

const productType: TypeSeoConfig = {
  url_pattern: '/shop/{fields.slug}',
  schema_type: 'Product',
  og_type: 'product',
  json_ld_map: { image: 'fields.image', sku: 'fields.sku' },
};
const product: SeoItem = {
  kind: 'collection_item',
  slug: 'huila',
  id: 4,
  type: 'products',
  title: 'Huila Single Origin',
  fields: { title: 'Huila Single Origin', slug: 'huila', image: BAG.url, image_alt: 'A bag of Huila Single Origin', sku: 'HUI-250', gallery: [PHOTO.url] },
};

const node = (seo: ReturnType<typeof resolveSeo>, type: string) => seo.json_ld.find((n) => n['@type'] === type)!;

describe('imageObject', () => {
  it('describes a known image with size, caption, credit, creator and licence', () => {
    expect(imageObject(PHOTO.url, 'Roasted beans', PHOTO)).toEqual({
      '@type': 'ImageObject',
      contentUrl: PHOTO.url,
      url: PHOTO.url,
      width: 1600,
      height: 1067,
      caption: 'Roasted beans',
      creditText: 'Photo: Ada Example (CC0 1.0), via Flickr',
      creator: { '@type': 'Person', name: 'Ada Example', url: 'https://photos.example/ada' },
      license: 'https://creativecommons.org/publicdomain/zero/1.0/',
      acquireLicensePage: 'https://photos.example/beans',
    });
  });

  it('names Loomwork as an Organization, and leaves out what is unknown', () => {
    const obj = imageObject(BAG.url, null, { ...BAG, width: null, height: null, acquire_license_page: null });
    expect(obj.creator).toEqual({ '@type': 'Organization', name: 'Loomwork', url: 'https://www.loomwork.link' });
    expect(obj).not.toHaveProperty('width');
    expect(obj).not.toHaveProperty('caption');
    expect(obj).not.toHaveProperty('acquireLicensePage');
  });

  it('formats durations as ISO 8601', () => {
    expect(isoDuration(8)).toBe('PT8S');
    expect(isoDuration(65.4)).toBe('PT1M5S');
    expect(isoDuration(3725)).toBe('PT1H2M5S');
    expect(isoDuration(null)).toBeNull();
  });
});

describe('resolveSeo with media', () => {
  it('a post carries its featured image as an ImageObject with creditText', () => {
    const seo = resolveSeo(site, null, post, null, 'en', ['en'], lookup);
    const article = node(seo, 'BlogPosting');
    const image = (article.image as Array<Record<string, unknown>>)[0]!;
    expect(image['@type']).toBe('ImageObject');
    expect(image.contentUrl).toBe(PHOTO.url);
    expect(image.creditText).toBe('Photo: Ada Example (CC0 1.0), via Flickr');
    expect(image.caption).toBe('Roasted beans in a scoop');
    expect(validateJsonLd(article)).toEqual([]);
    // Open Graph still gets the plain URL
    expect(seo.open_graph.image).toBe(PHOTO.url);
  });

  it('a product carries its image as an ImageObject (json_ld_map image)', () => {
    const seo = resolveSeo(site, productType, product, null, 'en', ['en'], lookup);
    const p = node(seo, 'Product');
    expect(p.image).toMatchObject({ '@type': 'ImageObject', contentUrl: BAG.url, creditText: 'Loomwork (loomwork.link)', caption: 'A bag of Huila Single Origin', width: 1200 });
    expect(p.sku).toBe('HUI-250');
  });

  it('a page has primaryImageOfPage and image as the same ImageObject', () => {
    const type: TypeSeoConfig = { url_pattern: '/{slug}', schema_type: 'WebPage', image_field: 'fields.hero_image' };
    const page: SeoItem = { kind: 'page', slug: 'about', title: 'About', fields: { hero_image: PHOTO.url, hero_image_alt: 'Beans' } };
    const seo = resolveSeo(site, type, page, null, 'en', ['en'], lookup);
    const main = node(seo, 'WebPage');
    expect(main.primaryImageOfPage).toMatchObject({ '@type': 'ImageObject', contentUrl: PHOTO.url, caption: 'Beans', creditText: PHOTO.credit });
    expect(main.image).toEqual(main.primaryImageOfPage);
  });

  it('keeps plain URLs when the media library does not know the image', () => {
    const seo = resolveSeo(site, null, { ...post, featured_image: 'https://elsewhere.example/x.jpg' }, null, 'en', ['en'], lookup);
    expect(node(seo, 'BlogPosting').image).toEqual(['https://elsewhere.example/x.jpg']);
    const plain = resolveSeo(site, null, post, null, 'en', ['en']);
    expect(node(plain, 'BlogPosting').image).toEqual([PHOTO.url]);
  });

  it('a page with a video hero emits a VideoObject (mp4, poster, caption, duration, upload date)', () => {
    const home: SeoItem = {
      kind: 'page',
      slug: 'home',
      title: 'Home',
      fields: {
        headline: 'Halcyon Hart',
        sections: [
          {
            type: 'video_hero',
            fields: {
              video_webm: HERO_WEBM.url,
              video_mp4: HERO_MP4.url,
              video_mp4_720: HERO_720.url,
              poster: POSTER.url,
              poster_alt: 'A DJ in silhouette',
              caption: 'A looping animation of a DJ booth.',
            },
          },
        ],
      },
      published: '2026-12-10T00:00:00.000Z',
    };
    const seo = resolveSeo({ ...site, name: 'Halcyon Hart' }, { url_pattern: '/', schema_type: 'WebPage' }, home, null, 'en', ['en'], lookup);
    const videos = seo.json_ld.filter((n) => n['@type'] === 'VideoObject');
    expect(videos).toHaveLength(1);
    expect(videos[0]).toEqual({
      '@context': 'https://schema.org',
      '@type': 'VideoObject',
      name: 'Halcyon Hart',
      description: 'A looping animation of a DJ booth.',
      thumbnailUrl: POSTER.url,
      contentUrl: HERO_MP4.url,
      uploadDate: '2026-12-01T10:00:00.000Z',
      duration: 'PT16S',
      width: 1920,
      height: 1080,
      creditText: 'Loomwork (loomwork.link)',
      creator: { '@type': 'Organization', name: 'Loomwork' },
      license: 'https://creativecommons.org/publicdomain/zero/1.0/',
    });
    expect(validateJsonLd(videos[0]!)).toEqual([]);
  });

  it('a case study item with a clip emits a VideoObject named after the item', () => {
    const item: SeoItem = {
      kind: 'collection_item',
      slug: 'barn',
      id: 1,
      type: 'case-studies',
      title: 'A barn wedding',
      fields: { title: 'A barn wedding', summary: 'String lights and a full floor.', image: STILL.url, video_mp4: CLIP.url, video_duration: 8 },
    };
    const seo = resolveSeo(site, { url_pattern: '/work/{fields.slug}', schema_type: 'CreativeWork' }, item, null, 'en', ['en'], lookup);
    const video = node(seo, 'VideoObject');
    expect(video).toMatchObject({ name: 'A barn wedding', description: 'String lights and a full floor.', thumbnailUrl: STILL.url, contentUrl: CLIP.url, duration: 'PT8S', uploadDate: '2026-11-02T08:00:00.000Z' });
  });

  it('finds videos by extension when the library does not know them, using the page image and dates', () => {
    const item: SeoItem = { kind: 'page', slug: 'x', title: 'Clip', fields: { video: 'https://elsewhere.example/a.mp4' }, published: '2026-03-01T00:00:00.000Z' };
    const videos = pageVideos(item, () => null, { image: 'https://cdn.example/og.png', description: 'About the clip' });
    expect(videos).toEqual([
      { name: 'Clip', description: 'About the clip', thumbnail: 'https://cdn.example/og.png', content: 'https://elsewhere.example/a.mp4', uploaded: '2026-03-01T00:00:00.000Z', duration: null, media: null },
    ]);
    // no thumbnail at all: Google requires one, so nothing is emitted
    expect(pageVideos(item, () => null, { image: null, description: null })).toEqual([]);
  });
});

describe('sitemapMedia', () => {
  it('lists the main images (og, hero, featured, gallery) once each and the videos, skipping the site default', () => {
    const item: SeoItem = {
      kind: 'collection_item',
      slug: 'huila',
      title: 'Huila',
      fields: { image: BAG.url, image_alt: 'A bag', gallery: [PHOTO.url, BAG.url], body: `<img src="${STILL.url}">`, icon: 'https://cdn.example/icon.svg', video_mp4: CLIP.url },
    };
    const seo = resolveSeo(site, productType, item, null, 'en', ['en'], lookup);
    const out = sitemapMedia(item, seo, lookup, site.default_og_image);
    expect(out.images.map((i) => i.loc)).toEqual([BAG.url, PHOTO.url]);
    expect(out.images[0]!.title).toBe('A bag');
    expect(out.videos).toHaveLength(1);
    expect(out.videos[0]).toMatchObject({ content_loc: CLIP.url, title: 'Huila', duration: 8 });
  });

  it('caps images at 1,000 per URL', () => {
    const many = Array.from({ length: 1200 }, (_, i) => `https://cdn.example/g${i}.jpg`);
    const item: SeoItem = { kind: 'page', slug: 'g', title: 'G', fields: { gallery: many } };
    const seo = resolveSeo(site, { url_pattern: '/{slug}' }, item, null, 'en', ['en']);
    expect(sitemapMedia(item, seo, () => null, null).images).toHaveLength(1000);
  });

  it('collects candidate media URLs from any value', () => {
    expect(collectUrls({ a: 'https://x.example/a.jpg', b: ['/media/b.png', 'not a url'], c: { d: 'http://y.example/c.mp4' } }).sort()).toEqual([
      '/media/b.png',
      'http://y.example/c.mp4',
      'https://x.example/a.jpg',
    ]);
  });
});
