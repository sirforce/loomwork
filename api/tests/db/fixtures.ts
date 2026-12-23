import { prisma } from '../../src/shared/database/client.js';

/** Minimal 1×1 PNG (valid signature + IHDR) for content-sniff tests and seed media. */
export const TINY_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
]);

/** JPEG SOI + APP0 marker stub for content-sniff tests. */
export const TINY_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

export async function createOrganization(slug = 'test-org') {
  return prisma.organization.create({ data: { name: `Org ${slug}`, slug } });
}

export async function createPageType(organizationId: string, slug = 'landing-page') {
  return prisma.pageType.create({
    data: {
      name: 'Landing Page',
      slug,
      organizationId,
      schema: { fields: [{ name: 'Headline', key: 'headline', type: 'short_text', required: true }] },
    },
  });
}

export async function createPage(organizationId: string, slug: string, status: 'DRAFT' | 'PUBLISHED' = 'DRAFT') {
  return prisma.page.create({ data: { organizationId, slug, status } });
}

/** In-memory storage driver for tests (spec 041 interface). */
export function memoryStorage(base = 'http://blob.test/media') {
  const files = new Map<string, { body: Buffer; contentType: string; options?: Record<string, string | undefined>; lastModified?: Date }>();
  return {
    files,
    driver: {
      name: 'azure' as const,
      ensureReady: async () => {},
      put: async (key: string, body: Buffer, contentType: string, options?: Record<string, string | undefined>) => {
        files.set(key, { body, contentType, ...(options && { options }), lastModified: new Date() });
      },
      getStream: async (key: string) => {
        const f = files.get(key);
        if (!f) throw Object.assign(new Error('The specified object does not exist.'), { name: 'NotFound', statusCode: 404 });
        const { Readable } = await import('node:stream');
        return { body: Readable.from([f.body]), size: f.body.length, contentType: f.contentType };
      },
      /** Pages of two, to make callers page */
      list: async (prefix: string, cursor?: string, limit = 2) => {
        if (!prefix) throw new Error('A storage listing needs a prefix');
        const all = [...files.entries()].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1));
        const start = cursor ? Number(cursor) : 0;
        const size = Math.min(limit, 2);
        const page = all.slice(start, start + size);
        return { objects: page.map(([key, f]) => ({ key, size: f.body.length, lastModified: f.lastModified ?? null })), next: start + size < all.length ? String(start + size) : null };
      },
      get: async (key: string) => {
        const f = files.get(key);
        if (!f) throw new Error(`missing ${key}`);
        return f.body;
      },
      head: async (key: string) => {
        const f = files.get(key);
        // As the real drivers answer for an object that is not there
        if (!f) throw Object.assign(new Error('The specified object does not exist.'), { name: 'NotFound', statusCode: 404 });
        return { size: f.body.length, contentType: f.contentType };
      },
      delete: async (key: string) => {
        files.delete(key);
      },
      publicUrl: (key: string) => `${base}/${key}`,
    },
  };
}

/** A small but complete content set: every kind of content and their links. */
export async function seedRichContent(organizationId: string, storage: ReturnType<typeof memoryStorage>) {
  const key = `${organizationId}/uploads/hero.png`;
  storage.files.set(key, { body: Buffer.from(TINY_PNG), contentType: 'image/png' });
  const heroUrl = storage.driver.publicUrl(key);
  const media = await prisma.media.create({
    data: {
      organizationId,
      filename: 'hero.png',
      mimeType: 'image/png',
      size: TINY_PNG.length,
      url: heroUrl,
      storageKey: key,
      width: 1200,
      height: 630,
    },
  });

  const landing = await prisma.pageType.create({
    data: { organizationId, name: 'Landing Page', slug: 'landing-page', schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }] } },
  });
  await prisma.page.create({
    data: {
      organizationId, slug: 'home', status: 'PUBLISHED', publishedAt: new Date('2026-01-01'), pageTypeId: landing.id,
      versions: { create: [
        { locale: 'en', versionNumber: 1, status: 'PUBLISHED', title: 'Home', fields: { headline: 'Hello', hero: heroUrl }, isDraft: false },
        { locale: 'fr', versionNumber: 1, status: 'PUBLISHED', title: 'Accueil', fields: { headline: 'Bonjour', hero: heroUrl }, isDraft: false },
      ] },
    },
  });
  await prisma.page.create({
    data: { organizationId, slug: 'about', status: 'DRAFT', pageTypeId: landing.id,
      versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', title: 'About', fields: { headline: 'About us' }, isDraft: true }] } },
  });

  const author = await prisma.author.create({ data: { organizationId, slug: 'jane', firstName: 'Jane', lastName: 'Doe', bio: 'Roaster', profileImage: heroUrl } });
  const cat = await prisma.category.create({ data: { organizationId, slug: 'guides', name: 'Guides' } });
  const tag = await prisma.tag.create({ data: { organizationId, slug: 'coffee', name: 'Coffee' } });
  await prisma.tag.create({ data: { organizationId, slug: 'unused', name: 'Unused' } });
  const post = await prisma.post.create({
    data: {
      organizationId, slug: 'cold-brew', status: 'PUBLISHED', publishedAt: new Date('2026-02-01'), authorId: author.id,
      versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', title: 'Cold brew', body: `<p>Steep it.</p><img src="${heroUrl}">`, summary: 'How to', featuredImage: heroUrl, isDraft: false }] },
    },
  });
  await prisma.postCategory.create({ data: { postId: post.id, categoryId: cat.id } });
  await prisma.postTag.create({ data: { postId: post.id, tagId: tag.id } });

  const faq = await prisma.collection.create({
    data: { organizationId, name: 'FAQ', key: 'faq', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }, { key: 'related', name: 'Related', type: 'reference', reference_type: 'collection', collection_key: 'faq' }] } },
  });
  await prisma.organization.update({ where: { id: organizationId }, data: { collectionItemCounter: 2 } });
  for (const n of [1, 2]) {
    await prisma.collectionItem.create({
      data: { organizationId, collectionId: faq.id, numericId: n, status: 'PUBLISHED',
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', fields: { question: `Q${n}`, related: n === 2 ? 1 : null }, isDraft: false }] } },
    });
  }
  return { media, heroUrl };
}

/** The shared authorization matrix (spec 065 §3.2): tenants A and B, three environments, keys and people. */
export * from './access-fixture.js';
