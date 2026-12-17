import { prisma } from '../../src/shared/database/client.js';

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
  const files = new Map<string, { body: Buffer; contentType: string }>();
  return {
    files,
    driver: {
      name: 'azure' as const,
      ensureReady: async () => {},
      put: async (key: string, body: Buffer, contentType: string) => {
        files.set(key, { body, contentType });
      },
      get: async (key: string) => {
        const f = files.get(key);
        if (!f) throw new Error(`missing ${key}`);
        return f.body;
      },
      head: async (key: string) => {
        const f = files.get(key)!;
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
  storage.files.set(key, { body: Buffer.from('PNGDATA'), contentType: 'image/png' });
  const heroUrl = storage.driver.publicUrl(key);
  const media = await prisma.media.create({
    data: { organizationId, filename: 'hero.png', mimeType: 'image/png', size: 7, url: heroUrl, storageKey: key, width: 1200, height: 630 },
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
