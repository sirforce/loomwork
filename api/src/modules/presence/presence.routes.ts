/**
 * Presence and the edit lock on a content item (spec 076). Registered under /v2/content.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorWith } from '../../shared/actor/route.js';
import { accepts, bool, data, documentRoutes, int, list, nullable, obj, oneOf, str, time } from '../../shared/http/route-docs.js';
import { parseContentType } from '../content/by-id.js';
import { noteWriter } from '../notes/notes.routes.js';
import { heartbeatSchema, presenceService, sessionSchema, takeOverSchema } from './presence.service.js';

type ContentParams = { contentType: string; contentId: string };
const WHAT = 'seeing who is editing';
const tags = ['Presence'];
const security = [{ bearerAuth: [] }];
const contentParams = {
  type: 'object',
  required: ['contentType', 'contentId'],
  properties: { contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] }, contentId: { type: 'string', minLength: 1, maxLength: 64 } },
} as const;

/** A stream ends itself after this long; the client connects again */
const MAX_STREAM_MS = 30 * 60_000;
const MAX_STREAMS_PER_SESSION = 5;
const open = new Map<string, number>();

function parsed<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  throw ApiError.validationError(result.error.flatten().fieldErrors as Record<string, string[]>);
}
const sessionOf = (request: FastifyRequest): string => {
  const result = sessionSchema.safeParse((request.query as { session?: unknown }).session);
  if (!result.success) throw ApiError.validationError({ session: ['A session is 8 to 64 letters, digits, "-" or "_"'] });
  return result.data;
};

const who = obj({ type: oneOf('person', 'api_key', 'system'), 'id?': { ...str, description: 'A person\'s id' }, name: str });
const state = obj({
  present: list(obj({ who, you: { ...bool, description: 'The caller\'s own session' }, editing: bool, since: time })),
  lock: nullable(obj({ who, you: bool, since: time })),
  heartbeat_seconds: int,
  ttl_seconds: int,
});
documentRoutes({
  'GET /v2/content/:contentType/:contentId/presence/': { response: { 200: data(state) } },
  'POST /v2/content/:contentType/:contentId/presence/': { body: accepts(heartbeatSchema), response: { 200: data(state) } },
  'DELETE /v2/content/:contentType/:contentId/presence/': { response: { 200: obj({ left: bool }) } },
  'POST /v2/content/:contentType/:contentId/presence/take-over/': { body: accepts(takeOverSchema), response: { 200: data(state) } },
});

export function contentPresenceRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();
  const org = (request: FastifyRequest) => request.organization!.id;
  const base = '/:contentType/:contentId/presence';
  const beats = { rateLimit: { max: 120, timeWindow: 60_000, keyGenerator: noteWriter } };

  fastify.get<{ Params: ContentParams }>(`${base}/`, { preHandler, schema: { tags, summary: 'Who has an item open, and who holds its edit lock', description: 'Viewer role. `?session=` marks the caller\'s own session in the answer.', security, params: contentParams } }, async (request) => {
    const actor = actorWith(request, 'VIEWER', WHAT);
    const { contentType, contentId } = request.params;
    const raw = (request.query as { session?: unknown }).session;
    return { data: await presenceService.state(org(request), parseContentType(contentType), contentId, actor, raw === undefined ? null : sessionOf(request)) };
  });

  fastify.post<{ Params: ContentParams }>(`${base}/`, {
    preHandler,
    config: beats,
    schema: {
      tags,
      summary: 'Heartbeat: be present on an item',
      description:
        'Viewer role. Send one every 10 seconds; a session is present for 30 seconds after its last. `editing: true` from an Editor or above takes the edit lock when nobody holds it and renews it when this session does. The lock is soft: it tells editors to wait and refuses no save (see `base_version` on the write routes). 503 `PRESENCE_UNAVAILABLE` when presence cannot be reached; editing goes on without it.',
      security,
      params: contentParams,
    },
  }, async (request) => {
    const actor = actorWith(request, 'VIEWER', WHAT);
    const { contentType, contentId } = request.params;
    return { data: await presenceService.heartbeat(org(request), parseContentType(contentType), contentId, actor, parsed(heartbeatSchema, request.body)) };
  });

  fastify.delete<{ Params: ContentParams }>(`${base}/`, { preHandler, config: beats, schema: { tags, summary: 'Leave an item', description: 'Viewer role. `?session=`. Releases the lock if this session holds it.', security, params: contentParams } }, async (request) => {
    const actor = actorWith(request, 'VIEWER', WHAT);
    const { contentType, contentId } = request.params;
    await presenceService.leave(org(request), parseContentType(contentType), contentId, actor, sessionOf(request));
    return { left: true };
  });

  fastify.post<{ Params: ContentParams }>(`${base}/take-over/`, {
    preHandler,
    schema: { tags, summary: 'Take over the edit lock', description: 'Editor role. The lock moves to this session; the previous holder\'s stream is told (`lock`). Audited.', security, params: contentParams },
  }, async (request) => {
    const actor = actorWith(request, 'EDITOR', 'taking over editing');
    const { contentType, contentId } = request.params;
    const result = await presenceService.takeOver(org(request), parseContentType(contentType), contentId, actor, parsed(takeOverSchema, request.body).session);
    // Who it was taken from, for the audit entry (a name; never a session)
    request.auditContext = { ...request.auditContext, metadata: { taken_from: result.from?.name ?? null } };
    return { data: result.state };
  });

  fastify.get<{ Params: ContentParams }>(`${base}/stream/`, {
    preHandler,
    schema: {
      tags,
      summary: 'Follow an item live (server-sent events)',
      description:
        'Viewer role. `?session=` of a session that is present (send a heartbeat first). Events: `state` (on connect and after every change), `saved` (someone saved the item: `version`, `locale`, `saved_by`), `lock` (the lock was taken over: `by`, `from`, `you_lost_it`), `closed` (the server is ending the stream: the session expired or left, or its role changed; connect again after a heartbeat). The stream ends itself after 30 minutes.',
      security,
      params: contentParams,
    },
  }, async (request, reply) => {
    const actor = actorWith(request, 'VIEWER', WHAT);
    const { contentType, contentId } = request.params;
    const session = sessionOf(request);
    const slot = `${org(request)}:${session}`;
    if ((open.get(slot) ?? 0) >= MAX_STREAMS_PER_SESSION) throw new ApiError({ status: 429, code: 'PRESENCE_FULL', message: 'This session has too many streams open' });

    const raw = reply.raw;
    let started = false;
    let ended = false;
    let stop: (() => void) | null = null;
    const timers: { lifetime?: NodeJS.Timeout; ping?: NodeJS.Timeout } = {};
    let release: () => void = () => undefined;
    const write = (text: string) => {
      if (ended || raw.destroyed) return;
      if (!started) {
        started = true;
        reply.hijack();
        raw.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      }
      raw.write(text);
    };
    const send = (event: string, payload: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    const close = (reason: string) => {
      if (ended) return;
      send('closed', { reason });
      ended = true;
      release();
      if (started && !raw.destroyed) raw.end();
    };

    // The slot is taken before anything can end the stream, and given back exactly once
    open.set(slot, (open.get(slot) ?? 0) + 1);
    let released = false;
    release = () => {
      if (released) return;
      released = true;
      clearTimeout(timers.lifetime);
      clearInterval(timers.ping);
      stop?.();
      const left = (open.get(slot) ?? 1) - 1;
      if (left > 0) open.set(slot, left);
      else open.delete(slot);
    };
    // The client may go away at any moment, also while the stream is still being set up. (The response's own
    // `close`: the request's fires as soon as the request has been read.)
    let gone = false;
    raw.on('close', () => {
      gone = true;
      ended = true;
      release();
    });

    // Refusals (not present, not found, unavailable) answer as JSON, before anything is streamed
    try {
      stop = await presenceService.follow(org(request), parseContentType(contentType), contentId, actor, session, send, close);
    } catch (error) {
      release();
      throw error;
    }
    if (gone || raw.destroyed) {
      release();
      return reply;
    }
    // (An end that came while it was being set up has been sent and has released the slot already)
    if (ended) {
      stop();
      return reply;
    }
    write(': connected\n\n');
    timers.lifetime = setTimeout(() => close('lifetime'), MAX_STREAM_MS);
    timers.ping = setInterval(() => write(': ping\n\n'), 15_000);
    timers.lifetime.unref();
    timers.ping.unref();
    return reply;
  });

  return Promise.resolve();
}
