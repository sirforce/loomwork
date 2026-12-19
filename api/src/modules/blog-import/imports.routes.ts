/**
 * Importing a site from a blog export file (spec 074), registered under /v2/admin/imports. Write key; Admin.
 */
import type { FastifyInstance } from 'fastify';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorWith } from '../../shared/actor/route.js';
import { accepts, actor, bool, data, documentRoutes, int, nullable, obj, oneOf, page, str, time } from '../../shared/http/route-docs.js';
import { IMPORT_KINDS, importsService } from './imports.service.js';

const WHAT = 'importing content from another site';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const startBody = z
  .object({
    status: z.enum(['draft', 'keep']).default('draft'),
    // A login → the slug of an author here, or null: add this one as a new author, whoever is here
    authors: z.record(z.string().min(1).max(100), z.union([z.string().min(1).max(255).regex(SLUG, 'An author is named by slug'), z.null()])).default({}).refine((v) => Object.keys(v).length <= 500, 'At most 500 authors'),
    media: z.boolean().default(true),
    redirects: z.boolean().default(true),
  })
  .strict();

const listQuery = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1), page_size: z.coerce.number().int().min(1).max(100).default(25) });
const itemsQuery = listQuery.extend({ kind: z.enum(IMPORT_KINDS as [string, ...string[]]).optional(), status: z.enum(['pending', 'done', 'skipped', 'failed']).optional() });
const uploadQuery = z.object({ filename: z.string().max(255).optional() });
const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);

const fieldErrors = (e: z.ZodError) => {
  const flat = e.flatten();
  const fields = flat.fieldErrors as Record<string, string[]>;
  return Object.keys(fields).length ? fields : { body: flat.formErrors.length ? flat.formErrors : ['Not valid'] };
};
const loose = (description: string) => ({ type: 'object', additionalProperties: true, description });

const importDoc = obj({
  id: str,
  source: { ...str, description: '`blog_export`' },
  status: { ...oneOf('ready', 'queued', 'running', 'completed', 'cancelled', 'failed'), description: '`ready`: the report is there and nothing has been written. `cancelled` can be started again and carries on' },
  file_name: nullable(str),
  file_bytes: int,
  site: obj({ title: nullable(str), host: { ...str, description: 'The source site\'s host: files are fetched only from it' } }),
  report: loose('What would happen: counts per type, what is skipped and why, authors and who they match, slug conflicts, shortcodes, embeds removed, media, redirects, items that cannot be imported'),
  options: { ...loose('What was chosen at start'), type: ['object', 'null'] },
  progress: obj({ total: int, processed: int, percent: int, created: int, updated: int, skipped: int, failed: int, redirects: int }),
  error: nullable(str),
  created_by: actor,
  started_by: { ...actor, type: ['object', 'null'] },
  created_at: time,
  started_at: nullable(time),
  completed_at: nullable(time),
});
const itemDoc = obj({
  id: str,
  kind: oneOf('author', 'category', 'tag', 'media', 'post', 'page'),
  source_id: { ...str, description: 'The source\'s own id for it (an author\'s login, a term\'s slug)' },
  title: nullable(str),
  status: oneOf('pending', 'done', 'skipped', 'failed'),
  action: nullable(oneOf('created', 'updated')),
  message: { ...nullable(str), description: 'Why it was skipped or failed, or a note' },
  result: { ...loose('What it became: slug, path, url'), type: ['object', 'null'] },
});

documentRoutes({
  'POST /v2/admin/imports/blog/': { querystring: accepts(uploadQuery), response: { 201: data(importDoc) } },
  'GET /v2/admin/imports/': { querystring: accepts(listQuery), response: { 200: page(importDoc) } },
  'GET /v2/admin/imports/:importId/': { response: { 200: data(importDoc) } },
  'GET /v2/admin/imports/:importId/items/': { querystring: accepts(itemsQuery), response: { 200: page(itemDoc) } },
  'POST /v2/admin/imports/:importId/start/': { body: accepts(startBody), response: { 202: data(importDoc) } },
  'POST /v2/admin/imports/:importId/cancel/': { response: { 200: data(importDoc) } },
  'DELETE /v2/admin/imports/:importId/': { response: { 200: obj({ deleted: bool }) } },
});

/**
 * Lets the rest of a refused upload arrive and throws it away, so that the refusal can be read by the sender.
 * Bounded: the size an upload may have, and twenty seconds.
 */
function discardRest(body: Readable): Promise<void> {
  if (body.readableEnded || body.destroyed) return Promise.resolve();
  return new Promise((resolve) => {
    let seen = 0;
    const done = () => {
      clearTimeout(timer);
      body.off('data', count);
      resolve();
    };
    const count = (chunk: Buffer) => {
      seen += chunk.length;
      if (seen > 110 * 1024 * 1024) done();
    };
    const timer = setTimeout(done, 20_000);
    timer.unref();
    body.on('data', count);
    body.once('end', done);
    body.once('close', done);
    body.once('error', done);
    body.resume();
  });
}

export function importsRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Admin'];
  const org = (request: { user: { organizationId: string } }) => request.user.organizationId;
  const importId = (params: unknown) => {
    const parsed = id.safeParse((params as { importId?: unknown }).importId);
    if (!parsed.success) throw ApiError.notFound('Import');
    return parsed.data;
  };

  // The export is the request body, handed to the parser as a stream: it is never held whole and never stored
  for (const type of ['application/xml', 'text/xml', 'application/rss+xml', 'application/octet-stream']) {
    fastify.addContentTypeParser(type, (_request, payload, done) => done(null, payload));
  }

  fastify.post('/blog/', {
    preHandler: adminAuth(),
    // No `bodyLimit` here: it would not bound the export (a stream, bounded by the parser as it is read), and
    // it would let a JSON body of that size be read whole before the key is checked
    schema: {
      tags,
      summary: 'Upload a blog export file and get the report of what an import would do',
      description:
        'The body is the export file itself (`Content-Type: application/xml`), up to 100 MB. It is read as a stream and not stored. Nothing is written to content: the answer is an import in status `ready` with its `report`. Start it with `POST /v2/admin/imports/{id}/start/`. `422` when the file is not an export, is not well-formed, or has a document type declaration; `413` when it is too large.',
      consumes: ['application/xml'],
    },
  }, async (request, reply) => {
    const who = actorWith(request, 'ADMIN', WHAT);
    const query = uploadQuery.safeParse(request.query ?? {});
    if (!query.success) throw ApiError.validationError(fieldErrors(query.error));
    const body = request.body as Readable | undefined;
    if (!body || typeof (body).on !== 'function') {
      throw new ApiError({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send the export file as the request body, with Content-Type: application/xml' });
    }
    // Read without tearing the request down when the read stops early: a file that is refused halfway is
    // still being sent, and an answer on a connection that was cut is a network error to whoever sent it
    try {
      const made = await importsService.createFromStream(org(request), who, body.iterator({ destroyOnReturn: false }), { name: query.data.filename });
      return await reply.code(201).send({ data: made });
    } catch (error) {
      await discardRest(body);
      throw error;
    }
  });

  fastify.get('/', { preHandler: adminAuth(), schema: { tags, summary: 'Imports, newest first' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    const q = listQuery.safeParse(request.query ?? {});
    if (!q.success) throw ApiError.validationError(fieldErrors(q.error));
    const { data: rows, count } = await importsService.list(org(request), q.data.page, q.data.page_size);
    const pages = Math.ceil(count / q.data.page_size);
    return { data: rows, meta: { count, previous_page: q.data.page > 1 ? q.data.page - 1 : null, next_page: q.data.page < pages ? q.data.page + 1 : null } };
  });

  fastify.get('/:importId/', { preHandler: adminAuth(), schema: { tags, summary: 'An import: its report, and its progress once started' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    return { data: await importsService.get(org(request), importId(request.params)) };
  });

  fastify.get('/:importId/items/', { preHandler: adminAuth(), schema: { tags, summary: 'What became of each item of an import' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    const q = itemsQuery.safeParse(request.query ?? {});
    if (!q.success) throw ApiError.validationError(fieldErrors(q.error));
    const { data: rows, count } = await importsService.items(org(request), importId(request.params), { kind: q.data.kind, status: q.data.status, page: q.data.page, pageSize: q.data.page_size });
    const pages = Math.ceil(count / q.data.page_size);
    return { data: rows, meta: { count, previous_page: q.data.page > 1 ? q.data.page - 1 : null, next_page: q.data.page < pages ? q.data.page + 1 : null } };
  });

  fastify.post('/:importId/start/', {
    preHandler: adminAuth(),
    schema: { tags, summary: 'Start an import', description: 'Queues the import. Content arrives as drafts unless `status` is `keep`. `409` when it was already started. A cancelled import can be started again and carries on with what was left.' },
  }, async (request, reply) => {
    const who = actorWith(request, 'ADMIN', WHAT);
    const parsed = startBody.safeParse(request.body ?? {});
    if (!parsed.success) throw ApiError.validationError(fieldErrors(parsed.error));
    return reply.code(202).send({ data: await importsService.start(org(request), importId(request.params), who, parsed.data) });
  });

  fastify.post('/:importId/cancel/', { preHandler: adminAuth(), schema: { tags, summary: 'Cancel a running import', description: 'It stops after the item in hand. What was imported stays.' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    return { data: await importsService.cancel(org(request), importId(request.params)) };
  });

  fastify.delete('/:importId/', { preHandler: adminAuth(), schema: { tags, summary: 'Delete an import and its report', description: 'Not while it runs. Content that was imported is not touched.' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    await importsService.remove(org(request), importId(request.params));
    return { deleted: true };
  });

  return Promise.resolve();
}
