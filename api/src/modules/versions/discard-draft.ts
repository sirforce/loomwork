/**
 * Discarding the draft that waits over a live item.
 *
 * A saved change to a published item is a draft version that is not on the site until Publish. Discarding it
 * makes the live text the newest version again: a new version, a copy of the live one, is written on top. Nothing
 * is deleted: the discarded draft stays in the history and can be restored from there.
 */
import type { ContentType, Prisma } from '@prisma/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith } from '../../shared/actor/route.js';
import { accepts, data, documentRoutes, int, list, obj, str } from '../../shared/http/route-docs.js';
import { parseContentType, requireContent } from '../content/by-id.js';
import { guarded, savedByNow } from './stale.js';

const bodySchema = z.object({ locale: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).optional() }).strict();

interface AnyVersion {
  id: string;
  locale: string;
  versionNumber: number;
  isDraft: boolean;
  status: string;
  createdAt: Date;
  savedBy?: unknown;
  changeSummary?: string | null;
  changedFields?: string[];
  [column: string]: unknown;
}

const PARENT = { PAGE: 'pageId', POST: 'postId', COLLECTION_ITEM: 'collectionItemId' } as const;
/** What a version says: the columns that are its text (everything but its own facts) */
const FACTS = new Set(['id', 'pageId', 'postId', 'collectionItemId', 'locale', 'versionNumber', 'status', 'isDraft', 'createdAt', 'savedBy', 'changeSummary', 'changedFields']);

const versionsOf = (type: ContentType, id: string, locale?: string): Promise<AnyVersion[]> => {
  const args = { where: { [PARENT[type]]: id, ...(locale && { locale }) }, orderBy: { versionNumber: 'desc' as const } };
  if (type === 'PAGE') return prisma.pageVersion.findMany(args as Prisma.PageVersionFindManyArgs);
  if (type === 'POST') return prisma.postVersion.findMany(args as Prisma.PostVersionFindManyArgs);
  return prisma.collectionItemVersion.findMany(args as Prisma.CollectionItemVersionFindManyArgs);
};

/** The names of what differs between two versions: top-level columns, and the keys of `fields` */
function differing(a: AnyVersion, b: AnyVersion): string[] {
  const out: string[] = [];
  const same = (x: unknown, y: unknown) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
  for (const column of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (FACTS.has(column)) continue;
    if (column === 'fields') {
      const fa = (a.fields ?? {}) as Record<string, unknown>;
      const fb = (b.fields ?? {}) as Record<string, unknown>;
      for (const key of new Set([...Object.keys(fa), ...Object.keys(fb)])) if (!same(fa[key], fb[key])) out.push(key);
    } else if (!same(a[column], b[column])) out.push(column);
  }
  return out;
}

/**
 * Discards the waiting draft of each locale that has one (or of the one named). Answers with what was discarded.
 * 409 when the item is not live, or has no draft waiting.
 */
export async function discardDraft(organizationId: string, type: ContentType, contentId: string, locale?: string): Promise<Array<{ locale: string; version: number; discarded_version: number; changed_fields: string[] }>> {
  const item = await requireContent(organizationId, type, contentId);
  if (item.status !== 'published') {
    throw new ApiError({ status: 409, code: 'NOT_PUBLISHED', message: 'This item is not published, so there is no live version to go back to. Edit the draft, or delete the item.' });
  }
  return guarded(async () => {
    const all = await versionsOf(type, item.id, locale);
    const done: Array<{ locale: string; version: number; discarded_version: number; changed_fields: string[] }> = [];
    for (const name of new Set(all.map((v) => v.locale))) {
      const ofLocale = all.filter((v) => v.locale === name);
      const newest = ofLocale[0]!;
      const live = ofLocale.find((v) => !v.isDraft);
      // Nothing waiting in this locale, or it was never live in it (a translation in the making is left alone)
      if (!newest.isDraft || !live) continue;
      const copy: Record<string, unknown> = {};
      for (const [column, value] of Object.entries(live)) if (!FACTS.has(column) && value !== null) copy[column] = value;
      const changed = differing(newest, live);
      const created = {
        ...copy,
        [PARENT[type]]: item.id,
        locale: name,
        versionNumber: newest.versionNumber + 1,
        status: 'PUBLISHED',
        isDraft: false,
        changeSummary: `Draft discarded (version ${newest.versionNumber}); the live text of version ${live.versionNumber} again`,
        changedFields: changed,
        ...savedByNow(),
      };
      if (type === 'PAGE') await prisma.pageVersion.create({ data: created as unknown as Prisma.PageVersionUncheckedCreateInput });
      else if (type === 'POST') await prisma.postVersion.create({ data: created as unknown as Prisma.PostVersionUncheckedCreateInput });
      else await prisma.collectionItemVersion.create({ data: created as unknown as Prisma.CollectionItemVersionUncheckedCreateInput });
      // (After the new one is in, as on a publish: a lost race leaves nothing behind)
      const superseded = { where: { id: live.id }, data: { status: 'SUPERSEDED' as const } };
      if (live.status === 'PUBLISHED') {
        if (type === 'PAGE') await prisma.pageVersion.update(superseded);
        else if (type === 'POST') await prisma.postVersion.update(superseded);
        else await prisma.collectionItemVersion.update(superseded);
      }
      done.push({ locale: name, version: newest.versionNumber + 1, discarded_version: newest.versionNumber, changed_fields: changed });
    }
    if (!done.length) throw new ApiError({ status: 409, code: 'NO_DRAFT', message: 'There is no unpublished draft to discard: what is live is the newest version.' });
    return done;
  });
}

documentRoutes({
  'POST /v2/content/:contentType/:contentId/draft/discard/': {
    body: accepts(bodySchema),
    response: { 200: data(obj({ discarded: list(obj({ locale: str, version: { ...int, description: 'The new newest version: the live text again' }, discarded_version: int, changed_fields: list(str) })) })) },
  },
});

/** Registered under /v2/content. */
export function contentDraftRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Params: { contentType: string; contentId: string } }>('/:contentType/:contentId/draft/discard/', {
    preHandler: adminAuth(),
    schema: {
      tags: ['Versions'],
      summary: 'Discard the unpublished draft of a live item',
      description:
        'Editor role. A saved change to a published item waits as a draft until it is published. This makes the live text the newest version again, in every locale that has a draft waiting (or in `locale` only). Nothing is deleted: the discarded draft stays in the version history. 409 `NOT_PUBLISHED` when the item is not live, 409 `NO_DRAFT` when nothing is waiting. The site does not change.',
      security: [{ bearerAuth: [] }],
      params: { type: 'object', required: ['contentType', 'contentId'], properties: { contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] }, contentId: { type: 'string', minLength: 1, maxLength: 64 } } },
    },
  }, async (request: FastifyRequest<{ Params: { contentType: string; contentId: string } }>) => {
    actorWith(request, 'EDITOR', 'discarding a draft');
    const parsed = bodySchema.safeParse(request.body ?? {});
    if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
    const discarded = await discardDraft(request.organization!.id, parseContentType(request.params.contentType), request.params.contentId, parsed.data.locale);
    request.auditContext = { ...request.auditContext, metadata: { locales: discarded.map((d) => d.locale), changed_fields: [...new Set(discarded.flatMap((d) => d.changed_fields))].slice(0, 100) } };
    return { data: { discarded } };
  });
  return Promise.resolve();
}
