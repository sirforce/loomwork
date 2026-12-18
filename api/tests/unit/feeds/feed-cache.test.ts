import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    organization: { findUnique: vi.fn() },
    post: { findMany: vi.fn().mockResolvedValue([]) },
    page: { findMany: vi.fn().mockResolvedValue([]) },
    category: { findFirst: vi.fn() },
    tag: { findFirst: vi.fn() },
  },
}));
vi.mock('../../../src/modules/localization/localization.service.js', () => ({
  localizationService: {
    getDefaultLocale: vi.fn().mockResolvedValue('en'),
    getLocaleSettings: vi.fn().mockResolvedValue({ default_locale: 'en', locales: ['en'] }),
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { FeedsService, FEED_CACHE_MAX_ENTRIES, resetFeedCacheForTests } from '../../../src/modules/feeds/feeds.service.js';

describe('feed cache bounds', () => {
  beforeEach(() => {
    resetFeedCacheForTests();
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      id: 'org-1',
      name: 'Test',
      slug: 'test',
      settings: {},
    } as never);
  });

  it(`evicts old entries once ${FEED_CACHE_MAX_ENTRIES} are stored`, async () => {
    const service = new FeedsService();
    const callsBefore = vi.mocked(prisma.organization.findUnique).mock.calls.length;
    for (let n = 0; n < FEED_CACHE_MAX_ENTRIES + 25; n++) {
      await service.getRssFeed('org-1', { tagSlug: `t-${n}` });
    }
    // Every distinct tag was a cache miss (org looked up each time), so the Map did not grow without bound:
    // a second pass over the oldest keys misses again (evicted), while the newest hits.
    const mid = vi.mocked(prisma.organization.findUnique).mock.calls.length - callsBefore;
    expect(mid).toBe(FEED_CACHE_MAX_ENTRIES + 25);

    await service.getRssFeed('org-1', { tagSlug: `t-${FEED_CACHE_MAX_ENTRIES + 24}` });
    expect(vi.mocked(prisma.organization.findUnique).mock.calls.length - callsBefore).toBe(mid); // hit

    await service.getRssFeed('org-1', { tagSlug: 't-0' });
    expect(vi.mocked(prisma.organization.findUnique).mock.calls.length - callsBefore).toBe(mid + 1); // miss, was evicted
  });
});
