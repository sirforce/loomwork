/**
 * Spec 063 against a real database: media credit and licence fields from a sample package, editing them, export,
 * and the ImageObject / VideoObject structured data and image and video sitemap entries built from them.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import type { LoomworkPackage } from '../../src/modules/transfer/package.types.js';
import { createOrganization, memoryStorage, TINY_JPEG, TINY_PNG } from './fixtures.js';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../samples/dist');
const EMBER = path.join(DIST, 'ember-and-oak.loomwork.json');
const HALCYON = path.join(DIST, 'halcyon-hart.loomwork.json');

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

type Node = Record<string, unknown>;
const nodes = (seo: { json_ld: Node[] }, type: string) => seo.json_ld.filter((n) => n['@type'] === type);

describe('Media credits and discovery (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let read: string;
  let write: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    resetStorageDriver(memoryStorage().driver);
    orgId = (await createOrganization('media')).id;
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
  });

  const get = (url: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${read}` } });
  const load = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as LoomworkPackage;

  it('stores credit fields from a package, lets editors change them, and exports them', async () => {
    const pkg: LoomworkPackage = {
      ...load(EMBER),
      pages: [], posts: [], collection_items: [], forms: [], redirects: [],
    };
    pkg.media = [
      {
        ref: 'beans', filename: 'beans.jpg', mime_type: 'image/jpeg', size: TINY_JPEG.length, width: 10, height: 10, duration: null, metadata: { alt: 'Beans' },
        url: 'https://samples.loomwork.local/x/beans.jpg',
        data: TINY_JPEG.toString('base64'),
        credit: 'Photo: Ada Example (CC0 1.0), via Flickr', creator: 'Ada Example', creator_url: 'https://photos.example/ada',
        license: 'CC0 1.0', license_url: 'https://creativecommons.org/publicdomain/zero/1.0/', acquire_license_page: 'https://photos.example/beans',
      },
      {
        ref: 'old',
        filename: 'old.png',
        mime_type: 'image/png',
        size: TINY_PNG.length,
        width: 1,
        height: 1,
        duration: null,
        metadata: null,
        url: 'https://samples.loomwork.local/x/old.png',
        data: TINY_PNG.toString('base64'),
      },
    ];
    await importPackage(orgId, pkg);
    const beans = await prisma.media.findFirstOrThrow({ where: { organizationId: orgId, filename: 'beans.jpg' } });
    expect(beans).toMatchObject({ credit: 'Photo: Ada Example (CC0 1.0), via Flickr', creator: 'Ada Example', creatorUrl: 'https://photos.example/ada', license: 'CC0 1.0', acquireLicensePage: 'https://photos.example/beans' });
    const old = await prisma.media.findFirstOrThrow({ where: { organizationId: orgId, filename: 'old.png' } });
    expect(old.credit).toBeNull();

    // API output
    const one = (await get(`/v2/media/${beans.id}/`)).json().data;
    expect(one).toMatchObject({ credit: beans.credit, creator: 'Ada Example', creator_url: 'https://photos.example/ada', license_url: 'https://creativecommons.org/publicdomain/zero/1.0/' });

    // Editing: write key only, validated, partial
    const patch = (key: string, payload: object) =>
      app.inject({ method: 'PATCH', url: `/v2/media/${old.id}/`, headers: { authorization: `Bearer ${key}`, 'x-loomwork-actor': 'ed@example.com' }, payload });
    expect((await patch(read, { credit: 'x' })).statusCode).toBe(403);
    expect((await patch(write, { creator_url: 'javascript:alert(1)' })).statusCode).toBe(400);
    expect((await patch(write, { filename: 'x' })).statusCode).toBe(400);
    const edited = await patch(write, { credit: 'Studio North', creator: 'Studio North', license: 'All rights reserved', acquire_license_page: 'https://studio.example/licensing' });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().data).toMatchObject({ credit: 'Studio North', creator: 'Studio North', license: 'All rights reserved', license_url: null });
    expect((await patch(write, { credit: '' })).json().data.credit).toBeNull();
    expect((await prisma.media.findUniqueOrThrow({ where: { id: old.id } })).creator).toBe('Studio North');

    // Export and backup carry them
    const out = await exportPackage(orgId, { includeMedia: 'reference' });
    expect(out.media.find((m) => m.filename === 'beans.jpg')).toMatchObject({ credit: beans.credit, creator: 'Ada Example', license: 'CC0 1.0', license_url: beans.licenseUrl, acquire_license_page: beans.acquireLicensePage });
    expect(out.media.find((m) => m.filename === 'old.png')).toMatchObject({ creator: 'Studio North', credit: null });
  });

  it.skipIf(!fs.existsSync(EMBER))('a post and a product carry an ImageObject with creditText; sitemaps list the images', { timeout: 120_000 }, async () => {
    const report = await importPackage(orgId, load(EMBER));
    expect(report.warnings).toEqual([]);
    const credited = await prisma.media.count({ where: { organizationId: orgId, credit: { not: null } } });
    expect(credited).toBe(await prisma.media.count({ where: { organizationId: orgId } }));

    // Post: BlogPosting image
    const post = (await get('/v2/posts/before-we-open/')).json().data;
    const article = nodes(post.seo, 'BlogPosting')[0]!;
    const image = (article.image as Node[])[0]!;
    expect(image).toMatchObject({ '@type': 'ImageObject', contentUrl: post.featured_image });
    expect(image.creditText).toEqual(expect.any(String));
    expect(image.license).toMatch(/^https:\/\/creativecommons\.org\//);
    // the creator is the one recorded for that file (a photographer for photos, never Loomwork)
    const row = await prisma.media.findFirstOrThrow({ where: { organizationId: orgId, url: post.featured_image as string } });
    expect(image.creditText).toBe(row.credit);
    if (row.creator) expect((image.creator as Node).name).toBe(row.creator);

    // Product: the API's Product node and the commerce detail images
    const detail = (await app.inject({ method: 'GET', url: '/v2/commerce/products/guji-highlands/', headers: { authorization: `Bearer ${read}` } })).json().data;
    expect(detail.images[0]).toMatchObject({ url: expect.any(String), credit: expect.any(String), license_url: expect.stringMatching(/^https:/) });
    const product = detail.seo.json_ld.find((n: Node) => n['@type'] === 'Product');
    if (product) {
      const img = Array.isArray(product.image) ? product.image[0] : product.image;
      expect(img).toMatchObject({ '@type': 'ImageObject', creditText: expect.any(String) });
    }

    // Sitemaps: image entries with the image namespace
    const index = await get('/v2/seo/sitemap.xml');
    expect(index.statusCode).toBe(200);
    const pages = await get('/v2/seo/sitemaps/pages.xml');
    expect(pages.body).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(pages.body).toContain('xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"');
    expect(pages.body).toMatch(/<image:image><image:loc>http[^<]+<\/image:loc>/);
    const posts = await get('/v2/seo/sitemaps/posts.xml');
    expect(posts.body).toContain(`<image:loc>${post.featured_image}</image:loc>`);
  });

  it.skipIf(!fs.existsSync(HALCYON))('the video hero emits a VideoObject and a video sitemap entry', { timeout: 180_000 }, async () => {
    await importPackage(orgId, load(HALCYON));
    const home = (await get('/v2/pages/home/home/')).json().data;
    const videos = nodes(home.seo, 'VideoObject');
    expect(videos.length).toBeGreaterThanOrEqual(1);
    expect(videos[0]).toMatchObject({
      name: expect.any(String),
      description: expect.any(String),
      thumbnailUrl: expect.stringMatching(/hero-poster\.jpg$/),
      contentUrl: expect.stringMatching(/hero-loop-1080\.mp4$/),
      uploadDate: expect.any(String),
      duration: 'PT16S',
      creditText: 'Loomwork (loomwork.link)',
      creator: { '@type': 'Organization', name: 'Loomwork', url: 'https://www.loomwork.link' },
    });
    const sitemap = (await get('/v2/seo/sitemaps/pages.xml')).body;
    expect(sitemap).toMatch(/<video:video><video:thumbnail_loc>[^<]+hero-poster\.jpg<\/video:thumbnail_loc>/);
    expect(sitemap).toMatch(/<video:content_loc>[^<]+hero-loop-1080\.mp4<\/video:content_loc><video:duration>16<\/video:duration>/);
  });
});
