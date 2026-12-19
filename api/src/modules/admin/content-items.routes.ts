/**
 * GET /v2/admin/content-items/: find items and their ids (spec 051 follow-up).
 *
 * Version history, scheduling, review workflows, preview links and bulk operations name an item by its id, and
 * the delivery routes name it by slug. This is how a client gets from one to the other, and the only way to see
 * what is in the trash. Write key (drafts and the trash are not public); any role may read.
 */
import { accessOf } from '../visitor-access/access.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/index.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { accepts, bool, documentRoutes, int, list, nullable, obj, oneOf, page, str, time } from '../../shared/http/route-docs.js';

const slug = z.string().trim().min(1).max(255);
export const contentItemsQuery = z
  .object({
    type: z.enum(['page', 'post', 'collection_item']),
    /** Exact slug (pages and posts) */
    slug: slug.optional(),
    /** Pages: the page type's slug */
    page_type: slug.optional(),
    /** Collection items: the collection's key, and optionally the item's number */
    collection: slug.optional(),
    item: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
    status: z.enum(['draft', 'published', 'scheduled']).optional(),
    /** Spec 073: only public items, or only restricted ones */
    access: z.enum(['public', 'restricted']).optional(),
    /** `true` lists what is in the trash instead of what is not */
    trashed: z.enum(['true', 'false']).default('false'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    page_size: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

const itemShape = obj({
  type: oneOf('page', 'post', 'collection_item'),
  id: { ...str, description: 'The id the id-based routes take (`/v2/content/{type}/{id}/…`, `content_ids` of a bulk operation)' },
  'slug?': str,
  'page_type?': nullable(str),
  'collection?': str,
  'item?': { ...int, description: 'The number the collection routes use' },
  status: oneOf('draft', 'published', 'scheduled'),
  trashed: bool,
  deleted_at: nullable(time),
  updated: time,
  access: obj({ mode: oneOf('public', 'restricted'), tags: list(str) }, 'Who among the site\'s visitors may read it (spec 073)'),
});

documentRoutes({ 'GET /v2/admin/content-items/': { querystring: accepts(contentItemsQuery), response: { 200: page(itemShape) } } });

const STATUS = { draft: 'DRAFT', published: 'PUBLISHED', scheduled: 'SCHEDULED' } as const;
const statusName = (s: string) => s.toLowerCase();
/** A trashed item whose slug was taken again is stored under `<slug>~deleted~<id>`: show the slug it had */
const shownSlug = (slug: string) => slug.split('~deleted~')[0]!;

export function contentItemsRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/', {
    preHandler: adminAuth(),
    schema: {
      tags: ['Admin'],
      summary: 'Find items and their ids',
      description:
        'Version history, scheduling, review workflows, preview links and bulk operations take an item\'s id. This lists items of one `type` with their ids, newest change first; filter by `slug`, `page_type`, `collection`, `item` and `status`. `trashed=true` lists the trash. Write key; any role.',
      security: [{ bearerAuth: [] }],
    },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading content');
    const q = parsed(contentItemsQuery, request.query, 'query');
    const organizationId = request.organization!.id;
    const common = { organizationId, deletedAt: q.trashed === 'true' ? { not: null } : null, ...(q.status && { status: STATUS[q.status] }), ...(q.access && { accessMode: q.access === 'restricted' ? ('RESTRICTED' as const) : ('PUBLIC' as const) }) };
    const paging = { orderBy: [{ updatedAt: 'desc' as const }, { id: 'asc' as const }], skip: (q.page - 1) * q.page_size, take: q.page_size };
    const base = (row: { id: string; status: string; deletedAt: Date | null; updatedAt: Date; accessMode: 'PUBLIC' | 'RESTRICTED'; accessTags: string[] }) => ({
      id: row.id,
      status: statusName(row.status),
      trashed: row.deletedAt !== null,
      deleted_at: row.deletedAt?.toISOString() ?? null,
      updated: row.updatedAt.toISOString(),
      access: accessOf(row),
    });

    let total: number;
    let data: object[];
    if (q.type === 'page') {
      const where: Prisma.PageWhereInput = { ...common, ...(q.slug && { slug: q.slug }), ...(q.page_type === '*' ? { pageTypeId: null } : q.page_type ? { pageType: { slug: q.page_type } } : {}) };
      total = await prisma.page.count({ where });
      data = (await prisma.page.findMany({ where, ...paging, include: { pageType: { select: { slug: true } } } })).map((p) => ({ type: 'page', ...base(p), slug: shownSlug(p.slug), page_type: p.pageType?.slug ?? null }));
    } else if (q.type === 'post') {
      const where: Prisma.PostWhereInput = { ...common, ...(q.slug && { slug: q.slug }) };
      total = await prisma.post.count({ where });
      data = (await prisma.post.findMany({ where, ...paging })).map((p) => ({ type: 'post', ...base(p), slug: shownSlug(p.slug) }));
    } else {
      const where: Prisma.CollectionItemWhereInput = { ...common, ...(q.collection && { collection: { key: q.collection } }), ...(q.item && { numericId: q.item }) };
      total = await prisma.collectionItem.count({ where });
      data = (await prisma.collectionItem.findMany({ where, ...paging, include: { collection: { select: { key: true } } } })).map((i) => ({ type: 'collection_item', ...base(i), collection: i.collection.key, item: i.numericId }));
    }
    const pages = Math.ceil(total / q.page_size);
    return { data, meta: { count: total, previous_page: q.page > 1 ? q.page - 1 : null, next_page: q.page < pages ? q.page + 1 : null } };
  });
  return Promise.resolve();
}
