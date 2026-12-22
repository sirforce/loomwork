/**
 * Spec 039: seo values stored and versioned with content, resolved on delivery,
 * and slug changes that create redirects without chains.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { PagesService } from '../../src/modules/pages/pages.service.js';
import { PostsService } from '../../src/modules/posts/posts.service.js';
import { CollectionsService } from '../../src/modules/collections/collections.service.js';
import { createOrganization } from './fixtures.js';

const pages = new PagesService();
const posts = new PostsService();
const collections = new CollectionsService();

const site = {
  name: 'Ember & Oak Coffee',
  base_url: 'https://emberandoak.example',
  organization: { name: 'Ember & Oak Coffee', logo: 'https://cdn.example/logo.png' },
};

describe('SEO on content (database)', () => {
  let orgId: string;

  beforeEach(async () => {
    const org = await createOrganization('seo-org');
    orgId = org.id;
    await prisma.organization.update({ where: { id: orgId }, data: { settings: { locales: ['en', 'fr'], default_locale: 'en', site } } });
    await prisma.pageType.create({
      data: {
        organizationId: orgId, name: 'Guide', slug: 'guide',
        schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }], seo: { url_pattern: '/guides/{slug}', title_template: '{title} | {site_name}', schema_type: 'Article' } },
      },
    });
  });

  it('stores seo on create and versions it on update, merging and carrying it forward', async () => {
    await pages.create(orgId, {
      page_type: 'guide', slug: 'cold-brew', status: 'published', locale: 'en',
      fields: { title: 'Cold brew', headline: 'Cold brew at home' },
      seo: { description: 'A 12-hour recipe', focus_keyword: 'cold brew' },
    });
    await pages.update(orgId, 'guide', 'cold-brew', { locale: 'en', seo: { title: 'Cold brew guide', focus_keyword: null } });
    await pages.update(orgId, 'guide', 'cold-brew', { locale: 'en', fields: { headline: 'Changed' } });

    const versions = await prisma.pageVersion.findMany({ orderBy: { versionNumber: 'asc' } });
    expect(versions.map((v) => v.seo)).toEqual([
      { description: 'A 12-hour recipe', focus_keyword: 'cold brew' },
      { description: 'A 12-hour recipe', title: 'Cold brew guide' },
      { description: 'A 12-hour recipe', title: 'Cold brew guide' },
    ]);
  });

  it('returns resolved seo and raw seo_fields on single and list delivery, omitted with seo off', async () => {
    await pages.create(orgId, {
      page_type: 'guide', slug: 'cold-brew', status: 'published', locale: 'en',
      fields: { title: 'Cold brew', headline: 'Cold brew at home' },
      seo: { description: 'A 12-hour recipe', faq: [{ question: 'How long?', answer: '12 hours.' }] },
    });
    await pages.update(orgId, 'guide', 'cold-brew', { locale: 'fr', fields: { title: 'Infusion à froid' } });

    const one = (await pages.get(orgId, 'guide', 'cold-brew', { locale: 'en', preview: false, levels: 1, seo: true }))!;
    expect(one.seo_fields).toEqual({ description: 'A 12-hour recipe', faq: [{ question: 'How long?', answer: '12 hours.' }] });
    expect(one.seo).toMatchObject({
      title: 'Cold brew | Ember & Oak Coffee',
      description: 'A 12-hour recipe',
      canonical: 'https://emberandoak.example/guides/cold-brew',
      robots: 'index, follow, max-image-preview:large',
    });
    expect(one.seo!.alternates.map((a) => a.hreflang)).toEqual(['en', 'fr', 'x-default']);
    expect(one.seo!.json_ld.map((n) => n['@type'])).toEqual(['WebSite', 'Organization', 'BreadcrumbList', 'Article', 'FAQPage']);

    const list = await pages.list(orgId, 'guide', { page: 1, pageSize: 10, locale: 'fr', preview: false, seo: true });
    expect(list.data[0]!.seo!.url).toBe('https://emberandoak.example/fr/guides/cold-brew');

    const lean = await pages.list(orgId, 'guide', { page: 1, pageSize: 10, locale: 'en', preview: false, seo: false });
    expect(lean.data[0]).not.toHaveProperty('seo');
    expect(lean.data[0]).not.toHaveProperty('seo_fields');
  });

  it('rejects invalid seo on write', async () => {
    await expect(
      pages.create(orgId, { page_type: 'guide', slug: 'x', status: 'draft', fields: {}, seo: { og_image: 'nope' } as never })
    ).rejects.toThrow();
  });

  it('treats legacy post seo columns as seo.title / description and resolves BlogPosting', async () => {
    await prisma.author.create({ data: { organizationId: orgId, slug: 'jane', firstName: 'Jane', lastName: 'Doe', twitter: 'https://twitter.com/jane' } });
    await posts.create(orgId, {
      title: 'Cold brew', slug: 'cold-brew', status: 'published', author: 'jane', body: '<p>Steep it.</p>',
      seo_title: 'Legacy title', meta_description: 'Legacy description', featured_image: 'https://cdn.example/p.jpg',
      seo: { answer: 'Cold brew is coffee steeped cold.' },
    });
    const { data } = await posts.get(orgId, 'cold-brew', 'en', { seo: true });
    expect(data.seo_fields).toEqual({ title: 'Legacy title', description: 'Legacy description', answer: 'Cold brew is coffee steeped cold.' });
    expect(data.seo).toMatchObject({ title: 'Legacy title', description: 'Legacy description', url: 'https://emberandoak.example/blog/cold-brew' });
    const bp = data.seo!.json_ld.find((n) => n['@type'] === 'BlogPosting')!;
    expect(bp.author).toEqual({ '@type': 'Person', name: 'Jane Doe', sameAs: ['https://twitter.com/jane'] });

    await posts.update(orgId, 'cold-brew', { seo: { og_image_alt: 'Glass' } });
    const versions = await prisma.postVersion.findMany({ orderBy: { versionNumber: 'asc' } });
    expect(versions.at(-1)!.seo).toEqual({ answer: 'Cold brew is coffee steeped cold.', og_image_alt: 'Glass' });

    const list = await posts.list(orgId, { page: 1, pageSize: 10, excludeBody: true, locale: 'en', preview: false, seo: true });
    expect(list.data[0]!.seo!.title).toBe('Legacy title');
  });

  it('puts seo in collection item meta', async () => {
    await prisma.collection.create({ data: { organizationId: orgId, key: 'menu', name: 'Menu', schema: { fields: [{ key: 'name', type: 'short_text' }, { key: 'slug', type: 'short_text' }], seo: { url_pattern: '/menu/{fields.slug}', schema_type: 'Product' } } } });
    await collections.create(orgId, { key: 'menu', status: 'published', fields: { name: 'Flat white', slug: 'flat-white' }, seo: { description: 'Velvety.' } });
    await collections.update(orgId, 'menu', 1, { seo: { og_image_alt: 'Cup' } }, 'PATCH');

    const res = await collections.list(orgId, ['menu'], { page: 1, pageSize: 10, locale: 'en', preview: false, seo: true });
    const item = res.data.menu![0]!;
    expect(item.name).toBe('Flat white');
    expect(item.meta.seo_fields).toEqual({ description: 'Velvety.', og_image_alt: 'Cup' });
    expect(item.meta.seo).toMatchObject({ url: 'https://emberandoak.example/menu/flat-white', description: 'Velvety.' });
    expect(item.meta.seo!.json_ld.some((n) => n['@type'] === 'Product')).toBe(true);
  });

  it('creates a 301 when a published page changes slug, and collapses chains', async () => {
    await pages.create(orgId, { page_type: 'guide', slug: 'a', status: 'published', fields: { title: 'A' } });
    await pages.update(orgId, 'guide', 'a', { slug: 'b' });
    await pages.update(orgId, 'guide', 'b', { slug: 'c' });

    const redirects = await prisma.redirect.findMany({ where: { organizationId: orgId }, orderBy: { from: 'asc' } });
    expect(redirects.map((r) => [r.from, r.to, r.status])).toEqual([
      ['/guides/a', '/guides/c', 301],
      ['/guides/b', '/guides/c', 301],
    ]);
    expect(await pages.get(orgId, 'guide', 'c', { locale: 'en', preview: false, levels: 1 })).not.toBeNull();

    // Moving back removes the redirect that would now loop
    await pages.update(orgId, 'guide', 'c', { slug: 'a' });
    const after = await prisma.redirect.findMany({ where: { organizationId: orgId }, orderBy: { from: 'asc' } });
    expect(after.map((r) => [r.from, r.to])).toEqual([
      ['/guides/b', '/guides/a'],
      ['/guides/c', '/guides/a'],
    ]);
  });

  it('adds redirects for each locale path', async () => {
    await pages.create(orgId, { page_type: 'guide', slug: 'a', status: 'published', fields: { en: { title: 'A' }, fr: { title: 'A fr' } } });
    await pages.update(orgId, 'guide', 'a', { slug: 'b' });
    const redirects = await prisma.redirect.findMany({ where: { organizationId: orgId }, orderBy: { from: 'asc' } });
    expect(redirects.map((r) => [r.from, r.to])).toEqual([
      ['/fr/guides/a', '/fr/guides/b'],
      ['/guides/a', '/guides/b'],
    ]);
  });

  it('does not redirect drafts, and refuses a slug that is taken', async () => {
    await pages.create(orgId, { page_type: 'guide', slug: 'draft', status: 'draft', fields: { title: 'D' } });
    await pages.update(orgId, 'guide', 'draft', { slug: 'draft-2' });
    expect(await prisma.redirect.count()).toBe(0);

    await pages.create(orgId, { page_type: 'guide', slug: 'taken', status: 'draft', fields: { title: 'T' } });
    await expect(pages.update(orgId, 'guide', 'draft-2', { slug: 'taken' })).rejects.toThrow();
  });

  it('creates a 301 when a published post changes slug', async () => {
    await prisma.author.create({ data: { organizationId: orgId, slug: 'jane', firstName: 'Jane', lastName: 'Doe' } });
    await posts.create(orgId, { title: 'P', slug: 'old-post', status: 'published', author: 'jane' });
    await posts.update(orgId, 'old-post', { slug: 'new-post' });
    const r = await prisma.redirect.findFirstOrThrow({ where: { organizationId: orgId } });
    expect([r.from, r.to, r.status]).toEqual(['/blog/old-post', '/blog/new-post', 301]);
    expect((await prisma.post.findFirstOrThrow()).slug).toBe('new-post');
  });
});
