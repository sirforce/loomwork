/**
 * Share card routes (spec 070), registered under /v2/admin/seo/share-cards. Write key.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorWith } from '../../shared/actor/route.js';
import { prisma } from '../../shared/database/client.js';
import { evaluateCards, itemOwner } from './reconcile.js';
import { requestShareCards, shareCardsMode } from './request.js';
import type { CardKind } from './plan.js';
import { accepts, data, documentRoutes, int, list, nullable, obj, oneOf, str, time } from '../../shared/http/route-docs.js';

const kind = z.enum(['page', 'post', 'collection_item']);
const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);

const listQuery = z.object({
  status: z.enum(['ready', 'skipped']).optional(),
  type: kind.optional(),
  page: z.coerce.number().int().positive().max(100_000).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
});

const redrawBody = z.union([z.object({ all: z.literal(true) }).strict(), z.object({ type: kind, id }).strict()]);

const fieldErrors = (e: z.ZodError) => {
  const flat = e.flatten();
  const fields = flat.fieldErrors as Record<string, string[]>;
  return Object.keys(fields).length ? fields : { body: flat.formErrors.length ? flat.formErrors : ['Send { "all": true } or { "type", "id" }'] };
};

const typeDoc = oneOf('page', 'post', 'collection_item');
const modeDoc = { ...oneOf('queue', 'inline', 'off'), description: 'How redraws run here: on the job queue, in the API process, or not at all (`SHARE_CARDS=off`)' };

documentRoutes({
  'GET /v2/admin/seo/share-cards/': {
    querystring: accepts(listQuery),
    response: {
      200: obj({
        data: list(
          obj({
            type: typeDoc,
            id: { ...str, description: "The item's id" },
            locale: str,
            status: oneOf('ready', 'skipped'),
            reason: { ...nullable(str), description: 'Why a card was skipped: `unsupported_characters`' },
            url: { ...nullable(str), description: 'The image, 1200x630 PNG; null when skipped' },
            updated_at: time,
          })
        ),
        meta: obj({ count: int, previous_page: nullable(int), next_page: nullable(int), counts: obj({ ready: int, skipped: int }), mode: modeDoc }),
      }),
    },
  },
  'GET /v2/admin/seo/share-cards/:type/:id/': {
    response: {
      200: data(
        obj({
          type: typeDoc,
          id: str,
          published: { type: 'boolean', description: 'False for a draft: it has no cards' },
          locales: list(
            obj({
              locale: str,
              status: {
                ...oneOf('ready', 'pending', 'skipped', 'none'),
                description: '`ready`: drawn from what the item says now. `pending`: to be drawn (an older card may still be served). `skipped`, `none`: see reason',
              },
              reason: { ...nullable(str), description: '`noindex`, `no_url`, `has_image` or `unsupported_characters`' },
              url: nullable(str),
              updated_at: nullable(time),
            })
          ),
          mode: modeDoc,
        })
      ),
    },
  },
  'POST /v2/admin/seo/share-cards/redraw/': {
    // One of two forms: { "all": true }, or { "type", "id" } for one item
    body: obj(
      {
        'all?': { type: 'boolean', enum: [true], description: 'Redraw every card of the environment. Not together with type and id' },
        'type?': typeDoc,
        'id?': { ...str, description: "The item's id, with `type`" },
      },
      'Either `all: true`, or `type` and `id`'
    ),
    response: {
      202: data(
        obj({
          queued: { type: 'boolean' },
          mode: oneOf('queue', 'inline'),
          scope: { description: '`all`, or the item', anyOf: [{ type: 'string', enum: ['all'] }, obj({ type: typeDoc, id: str })] },
        })
      ),
    },
  },
});

interface Row {
  kind: string;
  resourceId: string;
  locale: string;
  status: string;
  reason: string | null;
  url: string | null;
  updatedAt: Date;
}

const toApi = (row: Row) => ({
  type: row.kind,
  id: row.resourceId,
  locale: row.locale,
  status: row.status,
  reason: row.reason,
  url: row.url,
  updated_at: row.updatedAt.toISOString(),
});

export function shareCardRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Admin SEO'];

  fastify.get('/', { preHandler: adminAuth(), schema: { tags, summary: 'Generated share cards and their state' } }, async (request) => {
    actorWith(request, 'VIEWER', 'reading share cards');
    const parsed = listQuery.safeParse(request.query ?? {});
    if (!parsed.success) throw ApiError.validationError(fieldErrors(parsed.error));
    const { status, type, page, page_size: pageSize } = parsed.data;
    const organizationId = request.user.organizationId;
    const where = { organizationId, ...(status && { status }), ...(type && { kind: type }) };
    const [rows, count, grouped] = await Promise.all([
      prisma.shareCard.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      prisma.shareCard.count({ where }),
      prisma.shareCard.groupBy({ by: ['status'], where: { organizationId }, _count: { _all: true } }),
    ]);
    const counts = { ready: 0, skipped: 0 };
    for (const g of grouped) if (g.status === 'ready' || g.status === 'skipped') counts[g.status] = g._count._all;
    return {
      data: rows.map(toApi),
      meta: { count, previous_page: page > 1 ? page - 1 : null, next_page: page * pageSize < count ? page + 1 : null, counts, mode: shareCardsMode() },
    };
  });

  fastify.get<{ Params: { type: string; id: string } }>(
    '/:type/:id/',
    { preHandler: adminAuth(), schema: { tags, summary: "One item's share cards, per locale, or why it has none" } },
    async (request) => {
      actorWith(request, 'VIEWER', 'reading share cards');
      const params = z.object({ type: kind, id }).safeParse(request.params);
      if (!params.success) throw ApiError.notFound('Item');
      const organizationId = request.user.organizationId;
      const scope: { kind: CardKind; id: string } = { kind: params.data.type, id: params.data.id };
      if ((await itemOwner(scope.kind, scope.id)) !== organizationId) throw ApiError.notFound('Item');
      const [rows, evaluations] = await Promise.all([
        prisma.shareCard.findMany({ where: { organizationId, kind: scope.kind, resourceId: scope.id }, orderBy: { locale: 'asc' } }),
        evaluateCards(organizationId, scope),
      ]);
      const byLocale = new Map(rows.map((r) => [r.locale, r]));
      const locales = evaluations.map((e) => {
        const row = byLocale.get(e.locale);
        if (!e.plan) return { locale: e.locale, status: 'none', reason: e.reason ?? null, url: null, updated_at: null };
        // A row is current when it was drawn (or skipped) from what the item says now
        const current = row && row.inputHash === e.plan.hash;
        if (!e.plan.draw) return { locale: e.locale, status: 'skipped', reason: e.plan.reason, url: null, updated_at: current ? row.updatedAt.toISOString() : null };
        return {
          locale: e.locale,
          status: current && row.status === 'ready' ? 'ready' : 'pending',
          reason: null,
          url: row?.status === 'ready' ? row.url : null,
          updated_at: row ? row.updatedAt.toISOString() : null,
        };
      });
      return { data: { type: scope.kind, id: scope.id, published: evaluations.length > 0, locales, mode: shareCardsMode() } };
    }
  );

  fastify.post('/redraw/', { preHandler: adminAuth(), schema: { tags, summary: 'Redraw the share cards of one item, or all of them' } }, async (request, reply) => {
    const parsed = redrawBody.safeParse(request.body ?? {});
    if (!parsed.success) throw ApiError.validationError(fieldErrors(parsed.error));
    const organizationId = request.user.organizationId;
    // One item: anyone who may edit it. Everything: the people who run the environment.
    if ('id' in parsed.data) actorWith(request, 'EDITOR', 'redrawing a share card');
    else actorWith(request, 'ADMIN', 'redrawing every share card');
    if (shareCardsMode() === 'off') {
      throw new ApiError({ status: 409, code: 'SHARE_CARDS_OFF', message: 'Share cards are switched off in this installation (SHARE_CARDS=off).' });
    }
    let item: { kind: CardKind; id: string } | undefined;
    if ('id' in parsed.data) {
      item = { kind: parsed.data.type, id: parsed.data.id };
      if ((await itemOwner(item.kind, item.id)) !== organizationId) throw ApiError.notFound('Item');
    }
    const mode = await requestShareCards(organizationId, { ...(item && { item }), force: true });
    if (mode === 'off') {
      throw new ApiError({ status: 503, code: 'QUEUE_UNAVAILABLE', message: 'The job queue did not answer. Try again in a moment.' });
    }
    reply.status(202);
    return { data: { queued: true, mode, scope: item ? { type: item.kind, id: item.id } : 'all' } };
  });
  return Promise.resolve();
}

