import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { FeedsService } from '../../src/modules/feeds/feeds.service.js';
import { createOrganization } from './fixtures.js';

describe('RSS feed (database)', () => {
  let orgId: string;

  beforeEach(async () => {
    const org = await createOrganization('roastery');
    orgId = org.id;
    await prisma.organization.update({
      where: { id: orgId },
      data: { settings: { site: { name: 'Ember & Oak Coffee', base_url: 'https://emberandoak.example', posts: { url_pattern: '/journal/{slug}' } } } },
    });
    const author = await prisma.author.create({ data: { organizationId: orgId, slug: 'jo', firstName: 'Jo', lastName: 'Ng' } });
    await prisma.post.create({
      data: {
        organizationId: orgId, slug: 'cold-brew', status: 'PUBLISHED', publishedAt: new Date('2026-02-01'), authorId: author.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'PUBLISHED', title: 'Cold brew', body: '<p>Steep it.</p>', isDraft: false }] },
      },
    });
  });

  it('uses the site name, base URL and posts URL pattern', async () => {
    const xml = await new FeedsService().getRssFeed(orgId, {} as never);
    expect(xml).toContain('<title>Ember &amp; Oak Coffee</title>');
    expect(xml).toMatch(/<channel>[\s\S]*?<link>https:\/\/emberandoak\.example\/?<\/link>/);
    expect(xml).toContain('<link>https://emberandoak.example/journal/cold-brew</link>');
    expect(xml).toMatch(/<guid isPermaLink="true">https:\/\/emberandoak\.example\/journal\/cold-brew<\/guid>/);
  });
});
