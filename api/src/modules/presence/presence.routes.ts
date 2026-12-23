/**
 * Presence and the edit lock (spec 076): on a content item under /v2/content, and on a page type, a collection or
 * a component under their own routes (spec 079 §6). One set of routes, registered for each.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ActorRole } from '../../shared/actor/index.js';
import { maskPresence } from '../../shared/privacy/mask.js';
import { wantsMasking } from '../../shared/privacy/plugin.js';
import type { ModelKind } from '../content-model/history-store.js';
import type { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorWith } from '../../shared/actor/route.js';
import { accepts, bool, data, documentRoutes, int, list, nullable, obj, oneOf, str, time } from '../../shared/http/route-docs.js';
import { parseContentType } from '../content/by-id.js';
import { noteWriter } from '../notes/notes.routes.js';
import { heartbeatSchema, presenceService, sessionSchema, takeOverSchema, type PresenceType } from './presence.service.js';

type ContentParams = { contentType: string; contentId: string };
type Params = Record<string, string>;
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
const DOCS = (at: string) => ({
  [`GET ${at}/`]: { response: { 200: data(state) } },
  [`POST ${at}/`]: { body: accepts(heartbeatSchema), response: { 200: data(state) } },
  [`DELETE ${at}/`]: { response: { 200: obj({ left: bool }) } },
  [`POST ${at}/take-over/`]: { body: accepts(takeOverSchema), response: { 200: data(state) } },
});
documentRoutes(DOCS('/v2/content/:contentType/:contentId/presence'));

/** Where the content model's presence is, as the other routes of each kind name the thing */
const MODEL: Record<ModelKind, { base: string; name: 'id' | 'key'; type: PresenceType; one: string }> = {
  page_type: { base: '/v2/admin/page-types', name: 'id', type: 'PAGE_TYPE', one: 'a page type' },
  collection: { base: '/v2/admin/collections', name: 'id', type: 'COLLECTION', one: 'a collection' },
  component: { base: '/v2/admin/components', name: 'key', type: 'COMPONENT', one: 'a component' },
};
for (const { base, name } of Object.values(MODEL)) documentRoutes(DOCS(`${base}/:${name}/presence`));

interface Where {
  /** The routes' address under the plugin's prefix, without the last slash */
  at: string;
  params: object;
  /** What the address names */
  target: (params: Params) => { type: PresenceType; id: string };
  /** "an item", "a page type" */
  one: string;
  /** Who may hold the lock and take it over: whoever may change the thing */
  holder: ActorRole;
  holders: string;
  /** What the lock does not do, and what protects instead */
  soft: string;
  saved: string;
}

/** A person's name is their address: hidden from the read-only demo visitor, on the stream as in the answers */
const shown = (request: FastifyRequest) => (wantsMasking(request) ? maskPresence : <T>(value: T): T => value);

function presenceRoutes(fastify: FastifyInstance, where: Where): void {
  const preHandler = adminAuth();
  const org = (request: FastifyRequest) => request.organization!.id;
  const base = where.at;
  const { one, params } = where;
  const beats = { rateLimit: { max: 120, timeWindow: 60_000, keyGenerator: noteWriter } };
  const of = (request: FastifyRequest) => where.target(request.params as Params);
  const held = where.holder === 'EDITOR' ? 'Editor' : 'Admin';

  fastify.get<{ Params: Params }>(`${base}/`, { preHandler, schema: { tags, summary: `Who has ${one} open, and who holds its edit lock`, description: 'Viewer role. `?session=` marks the caller\'s own session in the answer.', security, params } }, async (request) => {
    const actor = actorWith(request, 'VIEWER', WHAT);
    const { type, id } = of(request);
    const raw = (request.query as { session?: unknown }).session;
    return { data: await presenceService.state(org(request), type, id, actor, raw === undefined ? null : sessionOf(request)) };
  });

  fastify.post<{ Params: Params }>(`${base}/`, {
    preHandler,
    config: beats,
    schema: {
      tags,
      summary: `Heartbeat: be present on ${one}`,
      description:
        `Viewer role. Send one every 10 seconds; a session is present for 30 seconds after its last. \`editing: true\` from ${where.holders} takes the edit lock when nobody holds it and renews it when this session does. The lock is soft: it tells editors to wait and refuses no save (${where.soft}). 503 \`PRESENCE_UNAVAILABLE\` when presence cannot be reached; editing goes on without it.`,
      security,
      params,
    },
  }, async (request) => {
    const actor = actorWith(request, 'VIEWER', WHAT);
    const { type, id } = of(request);
    return { data: await presenceService.heartbeat(org(request), type, id, actor, parsed(heartbeatSchema, request.body)) };
  });

  fastify.delete<{ Params: Params }>(`${base}/`, { preHandler, config: beats, schema: { tags, summary: `Leave ${one}`, description: 'Viewer role. `?session=`. Releases the lock if this session holds it.', security, params } }, async (request) => {
    const actor = actorWith(request, 'VIEWER', WHAT);
    const { type, id } = of(request);
    await presenceService.leave(org(request), type, id, actor, sessionOf(request));
    return { left: true };
  });

  fastify.post<{ Params: Params }>(`${base}/take-over/`, {
    preHandler,
    schema: { tags, summary: `Take over the edit lock of ${one}`, description: `${held} role. The lock moves to this session; the previous holder's stream is told (\`lock\`). Audited.`, security, params },
  }, async (request) => {
    const actor = actorWith(request, where.holder, 'taking over editing');
    const { type, id } = of(request);
    const result = await presenceService.takeOver(org(request), type, id, actor, parsed(takeOverSchema, request.body).session);
    // Who it was taken from, for the audit entry (a name; never a session)
    request.auditContext = { ...request.auditContext, metadata: { taken_from: result.from?.name ?? null } };
    return { data: result.state };
  });

  fastify.get<{ Params: Params }>(`${base}/stream/`, {
    preHandler,
    schema: {
      tags,
      summary: `Follow ${one} live (server-sent events)`,
      description:
        `Viewer role. \`?session=\` of a session that is present (send a heartbeat first). Events: \`state\` (on connect and after every change), \`saved\` (${where.saved}), \`lock\` (the lock was taken over: \`by\`, \`from\`, \`you_lost_it\`), \`closed\` (the server is ending the stream: the session expired or left, or its role changed; connect again after a heartbeat). The stream ends itself after 30 minutes.`,
      security,
      params,
    },
  }, async (request, reply) => {
    const actor = actorWith(request, 'VIEWER', WHAT);
    const { type, id } = of(request);
    const session = sessionOf(request);
    const mask = shown(request);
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
    const send = (event: string, payload: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(mask(payload))}\n\n`);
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
      stop = await presenceService.follow(org(request), type, id, actor, session, send, close);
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
}

export function contentPresenceRoutes(fastify: FastifyInstance): Promise<void> {
  presenceRoutes(fastify, {
    at: '/:contentType/:contentId/presence',
    params: contentParams,
    target: (params) => ({ type: parseContentType((params as ContentParams).contentType), id: (params as ContentParams).contentId }),
    one: 'an item',
    holder: 'EDITOR',
    holders: 'an Editor or above',
    soft: 'see `base_version` on the write routes',
    saved: 'someone saved the item: `version`, `locale`, `saved_by`',
  });
  return Promise.resolve();
}

/** Registered with the routes of each kind of the content model (spec 079 §6), like their history */
export function modelPresenceRoutes(fastify: FastifyInstance, kind: ModelKind): void {
  const { name, type, one } = MODEL[kind];
  presenceRoutes(fastify, {
    at: `/:${name}/presence`,
    params: { type: 'object', required: [name], properties: { [name]: { type: 'string', minLength: 1, maxLength: 100 } } },
    target: (params) => ({ type, id: params[name]! }),
    one,
    // Whoever may change the content model
    holder: 'ADMIN',
    holders: 'an Admin or Owner',
    soft: 'a change made to an older version is refused with 409 `STALE_MODEL`: send `base_version`',
    saved: 'it has a new version, by a save, a restore, an import or a sync: `version`, `saved_by`',
  });
}
