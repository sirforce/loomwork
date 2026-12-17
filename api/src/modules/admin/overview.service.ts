import { prisma } from '../../shared/database/client.js';

export interface OverviewItem {
  type: 'page' | 'post' | 'collection_item';
  id: string;
  slug: string | null;
  status: 'draft' | 'published' | 'scheduled';
  updated: string;
}

export interface Overview {
  counts: {
    pages: { total: number; published: number };
    posts: { total: number; published: number };
    collection_items: { total: number; published: number };
    media: number;
  };
  recent: OverviewItem[];
}

const toStatus = (s: string) => s.toLowerCase() as OverviewItem['status'];

/** Content counts and the latest changes for one organization (environment). */
export async function getOverview(organizationId: string, recentLimit = 8): Promise<Overview> {
  const live = { organizationId, deletedAt: null };
  const published = { ...live, status: 'PUBLISHED' as const };

  const [pages, pagesPublished, posts, postsPublished, items, itemsPublished, media, recentPages, recentPosts, recentItems] =
    await Promise.all([
      prisma.page.count({ where: live }),
      prisma.page.count({ where: published }),
      prisma.post.count({ where: live }),
      prisma.post.count({ where: published }),
      prisma.collectionItem.count({ where: live }),
      prisma.collectionItem.count({ where: published }),
      prisma.media.count({ where: live }),
      prisma.page.findMany({ where: live, orderBy: { updatedAt: 'desc' }, take: recentLimit, select: { id: true, slug: true, status: true, updatedAt: true } }),
      prisma.post.findMany({ where: live, orderBy: { updatedAt: 'desc' }, take: recentLimit, select: { id: true, slug: true, status: true, updatedAt: true } }),
      prisma.collectionItem.findMany({ where: live, orderBy: { updatedAt: 'desc' }, take: recentLimit, select: { numericId: true, status: true, updatedAt: true, collection: { select: { key: true } } } }),
    ]);

  const recent: OverviewItem[] = [
    ...recentPages.map((p) => ({ type: 'page' as const, id: p.id, slug: p.slug, status: toStatus(p.status), at: p.updatedAt })),
    ...recentPosts.map((p) => ({ type: 'post' as const, id: p.id, slug: p.slug, status: toStatus(p.status), at: p.updatedAt })),
    ...recentItems.map((i) => ({ type: 'collection_item' as const, id: String(i.numericId), slug: `${i.collection.key} #${i.numericId}`, status: toStatus(i.status), at: i.updatedAt })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, recentLimit)
    .map(({ at, ...item }) => ({ ...item, updated: at.toISOString() }));

  return {
    counts: {
      pages: { total: pages, published: pagesPublished },
      posts: { total: posts, published: postsPublished },
      collection_items: { total: items, published: itemsPublished },
      media,
    },
    recent,
  };
}
