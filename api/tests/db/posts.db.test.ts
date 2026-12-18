import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { PostsService } from '../../src/modules/posts/posts.service.js';
import { PagesService } from '../../src/modules/pages/pages.service.js';
import { createOrganization, createPageType } from './fixtures.js';

const service = new PostsService();

describe('PostsService (database)', () => {
  let orgId: string;

  beforeEach(async () => {
    orgId = (await createOrganization()).id;
    await prisma.author.create({
      data: { organizationId: orgId, slug: 'jane', firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' },
    });
  });

  async function post(slug: string, title: string, status: 'draft' | 'published' = 'published') {
    await service.create(orgId, { title, slug, body: `<p>${title} body text</p>`, status, author: 'jane' });
  }

  it('creates a published post and lists it', async () => {
    await post('cold-brew', 'Cold brew at home');
    const list = await service.list(orgId, { page: 1, pageSize: 10, excludeBody: false, locale: 'en', preview: false });
    expect(list.data.map((p) => p.slug)).toEqual(['cold-brew']);
  });

  it('finds posts by full-text search', async () => {
    await post('cold-brew', 'Cold brew at home');
    await post('espresso', 'Dialing in espresso');
    const found = await service.search(orgId, 'espresso', { page: 1, pageSize: 10, locale: 'en' });
    expect(found.data.map((p) => p.slug)).toEqual(['espresso']);
  });

  it('treats search input as words, not query syntax', async () => {
    await post('cpp', 'Notes on C++ and coffee');
    for (const q of ["C++", "don't", 'a & | ! (', '   ']) {
      await expect(service.search(orgId, q, { page: 1, pageSize: 10, locale: 'en' })).resolves.toBeDefined();
    }
  });

  it('reads a draft only in preview (the editor opens drafts)', async () => {
    await post('draft-post', 'Still a draft', 'draft');
    await expect(service.get(orgId, 'draft-post', 'en')).rejects.toMatchObject({ status: 404 });
    const found = await service.get(orgId, 'draft-post', 'en', { preview: true });
    expect(found.data).toMatchObject({ slug: 'draft-post', title: 'Still a draft', status: 'draft' });
  });

  it('previews the latest draft edits of a published post', async () => {
    await post('live', 'Live title');
    await service.update(orgId, 'live', { title: 'Edited title', status: 'draft', locale: 'en' });
    expect((await service.get(orgId, 'live', 'en', { preview: true })).data.title).toBe('Edited title');
  });

  it('lets a new post reuse the slug of a deleted post', async () => {
    await post('reuse-me', 'First');
    await service.delete(orgId, 'reuse-me');
    await post('reuse-me', 'Second');
    const found = await service.get(orgId, 'reuse-me', 'en');
    expect(found.data.title).toBe('Second');
    // The deleted post is kept (soft delete), under a released slug
    const rows = await prisma.post.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows[0]!.deletedAt).not.toBeNull();
    expect(rows[0]!.slug).not.toBe('reuse-me');
    // ...and deleting and re-creating again still works
    await service.delete(orgId, 'reuse-me');
    await post('reuse-me', 'Third');
    expect((await service.get(orgId, 'reuse-me', 'en')).data.title).toBe('Third');
  });

  it('refuses a slug a live post already has with 409, not 500', async () => {
    await post('taken', 'One');
    await expect(post('taken', 'Two')).rejects.toMatchObject({ status: 409 });
  });

  it('lets a post be renamed to the slug of a deleted post', async () => {
    await post('old', 'Old');
    await service.delete(orgId, 'old');
    await post('other', 'Other');
    await service.update(orgId, 'other', { slug: 'old', locale: 'en' });
    expect((await service.get(orgId, 'old', 'en')).data.title).toBe('Other');
  });

  describe('draft changes on a published post', () => {
    const versions = () => prisma.postVersion.findMany({ orderBy: { versionNumber: 'asc' } });
    beforeEach(async () => { await post('live', 'Live title'); });

    it('tells the editor about unpublished changes, and stops once they are published', async () => {
      expect((await service.get(orgId, 'live', 'en', { preview: true })).data.has_unpublished_changes).toBe(false);

      await service.update(orgId, 'live', { title: 'Edited title', status: 'draft', locale: 'en' });
      expect((await service.get(orgId, 'live', 'en', { preview: true })).data.has_unpublished_changes).toBe(true);
      const live = (await service.get(orgId, 'live', 'en')).data;
      expect(live.title).toBe('Live title');
      expect('has_unpublished_changes' in live).toBe(false);

      await service.update(orgId, 'live', { title: 'Edited title', status: 'published', locale: 'en' });
      expect((await service.get(orgId, 'live', 'en', { preview: true })).data.has_unpublished_changes).toBe(false);
      expect((await service.get(orgId, 'live', 'en')).data.title).toBe('Edited title');
    });

    it('a save that changes nothing records no new version', async () => {
      await service.update(orgId, 'live', { title: 'Edited title', status: 'draft', locale: 'en' });
      expect(await versions()).toHaveLength(2);
      await service.update(orgId, 'live', { title: 'Edited title', status: 'draft', locale: 'en' });
      await service.update(orgId, 'live', { title: 'Edited title', body: '<p>Live title body text</p>', status: 'draft', locale: 'en' });
      expect(await versions()).toHaveLength(2);
      await service.update(orgId, 'live', { title: 'Edited title', status: 'published', locale: 'en' });
      expect(await versions()).toHaveLength(3);
    });
  });
});

describe('PagesService slugs (database)', () => {
  const pages = new PagesService();

  it('lets a new page reuse the slug of a deleted page, and refuses live duplicates with 409', async () => {
    const orgId = (await createOrganization()).id;
    await createPageType(orgId, 'landing-page');
    await createPageType(orgId, 'other-type');
    const create = (slug: string, pageType: string | null = 'landing-page') =>
      pages.create(orgId, { page_type: pageType, slug, status: 'draft', fields: { headline: slug }, locale: 'en' } as never);

    await create('home');
    await pages.delete(orgId, 'landing-page', 'home');
    await expect(create('home')).resolves.toBeUndefined();
    // Slugs are unique per environment, whatever the page type
    await expect(create('home', 'other-type')).rejects.toMatchObject({ status: 409 });
  });
});
