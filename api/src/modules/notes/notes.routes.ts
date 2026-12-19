/**
 * Review notes on content (spec 071).
 *
 * Every route needs a write key: notes are about unpublished work, so a read key never sees them, and no
 * delivery route returns them. The Admin UI's proxy calls with the environment's write key and names the
 * signed-in person; the role each route needs is checked here from that signed role.
 */
import './notes.docs.js';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { parseContentType } from '../content/by-id.js';
import { mentionable, notesService } from './notes.service.js';
import { createNoteSchema, emptySchema, listNotesQuery, replySchema, summaryQuery, updateNoteSchema, updateReplySchema } from './notes.types.js';

type ContentParams = { contentType: string; contentId: string };
type NoteParams = ContentParams & { noteId: string };
type ReplyParams = NoteParams & { replyId: string };

const tags = ['Review notes'];
const security = [{ bearerAuth: [] }];
const anyObject = { type: 'object', additionalProperties: true } as const;
const id = { type: 'string', minLength: 1, maxLength: 64 } as const;
const contentParams = {
  type: 'object',
  required: ['contentType', 'contentId'],
  properties: { contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] }, contentId: id },
} as const;
const noteParams = { ...contentParams, required: [...contentParams.required, 'noteId'], properties: { ...contentParams.properties, noteId: id } } as const;
const replyParams = { ...noteParams, required: [...noteParams.required, 'replyId'], properties: { ...noteParams.properties, replyId: id } } as const;
/**
 * Who a write is counted against: the key, and the person the Admin UI names with it. Without this the count
 * would be per address, and every person behind the Admin UI's proxy comes from the proxy's one address: sixty
 * notes by one of them would lock out all of them.
 */
export function noteWriter(request: { headers: Record<string, unknown>; ip: string }): string {
  const header = (name: string): string => {
    const value = request.headers[name];
    return typeof value === 'string' ? value : '';
  };
  return createHash('sha256').update(`${header('authorization')}|${header('x-loomwork-actor-id').slice(0, 100)}`).digest('hex');
}

/** Writes by one caller on one route (adding, replying, ...): enough for a review session, too few to flood one */
const writes = { rateLimit: { max: 60, timeWindow: 10 * 60_000, keyGenerator: noteWriter } };

/** Registered under /v2/content. */
export function contentNotesRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();
  const base = '/:contentType/:contentId/notes';
  const org = (request: { organization?: { id: string } }) => request.organization!.id;

  fastify.get<{ Params: ContentParams }>(`${base}/`, { preHandler, schema: { tags, summary: "An item's review notes, newest first, with their replies", description: 'Viewer role.', security, params: contentParams } }, async (request) => {
    actorWith(request, 'VIEWER', 'reading review notes');
    const { contentType, contentId } = request.params;
    return { data: await notesService.list(org(request), parseContentType(contentType), contentId, parsed(listNotesQuery, request.query, 'query')) };
  });

  fastify.post<{ Params: ContentParams }>(`${base}/`, { preHandler, config: writes, schema: { tags, summary: 'Add a review note', description: 'Viewer role. Mentions must be members of the environment.', security, params: contentParams, body: anyObject } }, async (request, reply) => {
    const actor = actorWith(request, 'VIEWER', 'adding a review note');
    const { contentType, contentId } = request.params;
    const result = await notesService.create(org(request), parseContentType(contentType), contentId, actor, parsed(createNoteSchema, request.body), request.log);
    reply.status(201);
    return { data: result.note, mail: result.mail };
  });

  fastify.get<{ Params: NoteParams }>(`${base}/:noteId/`, { preHandler, schema: { tags, summary: 'One review note', description: 'Viewer role.', security, params: noteParams } }, async (request) => {
    actorWith(request, 'VIEWER', 'reading review notes');
    const { contentType, contentId, noteId } = request.params;
    return { data: await notesService.get(org(request), parseContentType(contentType), contentId, noteId) };
  });

  fastify.patch<{ Params: NoteParams }>(`${base}/:noteId/`, { preHandler, config: writes, schema: { tags, summary: "Edit one's own note", description: 'The author only.', security, params: noteParams, body: anyObject } }, async (request) => {
    const actor = actorWith(request, 'VIEWER', 'editing a review note');
    const { contentType, contentId, noteId } = request.params;
    return { data: await notesService.update(org(request), parseContentType(contentType), contentId, noteId, actor, parsed(updateNoteSchema, request.body)) };
  });

  for (const [action, status] of [['resolve', 'resolved'], ['reopen', 'open']] as const) {
    fastify.post<{ Params: NoteParams }>(`${base}/:noteId/${action}/`, { preHandler, config: writes, schema: { tags, summary: action === 'resolve' ? 'Resolve a note' : 'Reopen a note', description: 'Editor role.', security, params: noteParams, body: anyObject } }, async (request) => {
      const actor = actorWith(request, 'EDITOR', action === 'resolve' ? 'resolving a review note' : 'reopening a review note');
      const { contentType, contentId, noteId } = request.params;
      parsed(emptySchema, request.body);
      return { data: (await notesService.setStatus(org(request), parseContentType(contentType), contentId, noteId, actor, status, request.log)).note };
    });
  }

  fastify.delete<{ Params: NoteParams }>(`${base}/:noteId/`, { preHandler, config: writes, schema: { tags, summary: 'Delete a note and its replies', description: 'Admin role.', security, params: noteParams } }, async (request, reply) => {
    actorWith(request, 'ADMIN', 'deleting a review note');
    const { contentType, contentId, noteId } = request.params;
    await notesService.remove(org(request), parseContentType(contentType), contentId, noteId);
    reply.status(204).send();
  });

  fastify.post<{ Params: NoteParams }>(`${base}/:noteId/replies/`, { preHandler, config: writes, schema: { tags, summary: 'Reply to a note', description: 'Viewer role. Not on a resolved note.', security, params: noteParams, body: anyObject } }, async (request, reply) => {
    const actor = actorWith(request, 'VIEWER', 'replying to a review note');
    const { contentType, contentId, noteId } = request.params;
    const result = await notesService.reply(org(request), parseContentType(contentType), contentId, noteId, actor, parsed(replySchema, request.body), request.log);
    reply.status(201);
    return { data: result.note, reply_id: result.reply_id, mail: result.mail };
  });

  fastify.patch<{ Params: ReplyParams }>(`${base}/:noteId/replies/:replyId/`, { preHandler, config: writes, schema: { tags, summary: "Edit one's own reply", description: 'The author only.', security, params: replyParams, body: anyObject } }, async (request) => {
    const actor = actorWith(request, 'VIEWER', 'editing a reply');
    const { contentType, contentId, noteId, replyId } = request.params;
    return { data: await notesService.updateReply(org(request), parseContentType(contentType), contentId, noteId, replyId, actor, parsed(updateReplySchema, request.body).body) };
  });

  fastify.delete<{ Params: ReplyParams }>(`${base}/:noteId/replies/:replyId/`, { preHandler, config: writes, schema: { tags, summary: 'Delete a reply', description: 'Admin role.', security, params: replyParams } }, async (request, reply) => {
    actorWith(request, 'ADMIN', 'deleting a reply');
    const { contentType, contentId, noteId, replyId } = request.params;
    await notesService.removeReply(org(request), parseContentType(contentType), contentId, noteId, replyId);
    reply.status(204).send();
  });

  return Promise.resolve();
}

/** Registered under /v2/admin/content-notes. */
export function adminContentNotesRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();

  fastify.get('/summary/', { preHandler, schema: { tags, summary: 'Open notes and open bugs per item, for lists', description: 'Viewer role. Only items that have open notes.', security } }, async (request) => {
    actorWith(request, 'VIEWER', 'reading review notes');
    return { data: await notesService.summary(request.organization!.id, parsed(summaryQuery, request.query, 'query').type) };
  });

  fastify.get('/mentionable/', { preHandler, schema: { tags, summary: 'Who can be mentioned in a note', description: 'Viewer role. The members of this environment with at least Viewer.', security } }, async (request) => {
    actorWith(request, 'VIEWER', 'listing who can be mentioned');
    return { data: await mentionable(request.organization!.id) };
  });

  return Promise.resolve();
}
