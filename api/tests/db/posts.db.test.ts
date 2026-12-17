import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { PostsService } from '../../src/modules/posts/posts.service.js';
import { createOrganization } from './fixtures.js';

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
});
