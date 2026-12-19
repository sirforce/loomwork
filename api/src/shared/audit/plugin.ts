/**
 * Automatic audit events (spec 056). Every non-GET request under /v2/ (and the
 * public preview pages), every export GET, and every 401, 403 and 429 is
 * recorded once, after the response is sent, through the buffered writer.
 */
import fp from 'fastify-plugin';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import './request-augment.js';
import { resolveActor } from './actor.js';
import { describeBody, sanitizeMetadata } from './metadata.js';
import { isAuditScope, isAuditedRoute, resolveAuditRoute, resourceFor } from './route-map.js';
import { recordAuditEvent, getAuditWriter } from './writer.js';
import type { AuditEventInput, AuditOutcome } from './types.js';
import { routePattern } from '../http/route-pattern.js';
import { hasPathToken, redactUrl } from '../logging/redact.js';

const DENIED = new Set([401, 403, 429]);
const MAX_PARSED_PAYLOAD = 256 * 1024;

/** Anonymous 401/403: at most one row per IP + action per minute; metadata.count accumulates. */
const ANON_DENIAL_WINDOW_MS = 60_000;
const anonDenialBuckets = new Map<string, { count: number; resetAt: number; recorded: boolean }>();

function anonymousDenialKey(ip: string | undefined, action: string): string {
  return `${ip ?? 'unknown'}|${action}`;
}

/**
 * Whether to write an audit row for this anonymous denial. 429s are never written
 * individually (the rate limiter already throttles). 401/403 are sampled: one row
 * per IP and action per minute, with a count in metadata on later hits within the window.
 */
export function shouldRecordAnonymousDenial(
  status: number,
  ip: string | undefined,
  action: string,
  now = Date.now()
): { record: boolean; count: number } {
  if (status === 429) return { record: false, count: 0 };

  const key = anonymousDenialKey(ip, action);
  const entry = anonDenialBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    anonDenialBuckets.set(key, { count: 1, resetAt: now + ANON_DENIAL_WINDOW_MS, recorded: true });
    return { record: true, count: 1 };
  }
  entry.count += 1;
  // Already recorded one row this window: skip further writes; the next window starts fresh
  return { record: false, count: entry.count };
}

/** Clear anonymous denial buckets (tests). */
export function resetAnonymousDenialBuckets(): void {
  anonDenialBuckets.clear();
}

function stripQuery(url: string): string {
  const i = url.indexOf('?');
  return i === -1 ? url : url.slice(0, i);
}

/** Read the id (and version) of what a POST created from its JSON response. */
function responseInfo(payload: unknown): { id?: string; version?: number } | undefined {
  if (typeof payload !== 'string' || payload.length > MAX_PARSED_PAYLOAD || payload[0] !== '{') return undefined;
  try {
    const body = JSON.parse(payload) as Record<string, unknown>;
    const data = (body.data && typeof body.data === 'object' ? body.data : body) as Record<string, unknown>;
    const id = typeof data.id === 'string' || typeof data.id === 'number' ? String(data.id) : undefined;
    const version = typeof data.version === 'number' ? data.version : undefined;
    return { ...(id && { id }), ...(version !== undefined && { version }) };
  } catch {
    return undefined;
  }
}

export function buildRequestAuditEvent(request: FastifyRequest, reply: FastifyReply): AuditEventInput | null {
  const routeUrl = routePattern(request);
  const status = reply.statusCode;
  const denied = DENIED.has(status);
  const path = stripQuery(request.url);
  if (!isAuditScope(routeUrl ?? path)) return null;
  if (!denied && (!routeUrl || !isAuditedRoute(request.method, routeUrl))) return null;
  if (request.auditContext?.skip) return null;

  const spec = routeUrl ? resolveAuditRoute(request.method, routeUrl) : { action: `api.${request.method.toLowerCase()}` };
  const params = request.params as Record<string, string> | undefined;
  const resource = resourceFor(spec, params);
  const ctx = request.auditContext;
  const info = request.auditResponseInfo;

  const actor = resolveActor(request);
  const action = denied ? (status === 429 ? 'access.rate_limited' : 'access.denied') : spec.action;

  // Authenticated denials (API key or JWT user) are always recorded. Anonymous floods are sampled.
  if (denied && actor.actorType === 'anonymous') {
    const decision = shouldRecordAnonymousDenial(status, request.ip, action);
    if (!decision.record) return null;
  }

  const outcome: AuditOutcome = denied ? 'denied' : status >= 400 ? 'failure' : 'success';
  const versionParam = params?.versionNumber ? Number(params.versionNumber) : undefined;
  const metadata: Record<string, unknown> = {
    ...(request.method !== 'GET' && describeBody(request.body)),
    ...(versionParam !== undefined && Number.isFinite(versionParam) && { version: versionParam }),
    ...(info?.version !== undefined && { version: info.version }),
    ...(ctx?.metadata && sanitizeMetadata(ctx.metadata)),
    ...(denied && { attempted: spec.action }),
    // Unmapped routes keep their pattern, so the generic api.<method> action still says what was called
    ...(spec.action.startsWith('api.') && { route: routeUrl ?? 'unmatched' }),
  };

  const organizationId =
    ctx?.organizationId ?? request.organization?.id ?? (request as { user?: { organizationId?: string } }).user?.organizationId ?? null;

  return {
    organizationId,
    ...actor,
    action,
    outcome,
    resourceType: resource.resourceType ?? null,
    resourceId: ctx?.resourceId ?? resource.resourceId ?? (outcome === 'success' ? info?.id : undefined) ?? null,
    resourceName: ctx?.resourceName ?? null,
    method: request.method,
    // A preview link's token is its credential, and so is a draft's resume token: such a path is never
    // recorded as it is, whatever the method or outcome (denials of the public GETs included)
    path: (spec.sensitivePath || hasPathToken(path)) ? (routeUrl ?? redactUrl(path)) : path,
    status,
    requestId: request.id,
    ip: request.ip,
    userAgent: (request.headers['user-agent']) ?? null,
    metadata,
  };
}

export const auditPlugin = fp(async (fastify: FastifyInstance) => {
  const table: Array<{ method: string; url: string }> = [];
  fastify.decorate('auditRouteTable', table);

  fastify.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const method of methods) table.push({ method, url: route.url });
  });

  // Callback style on purpose: an async onSend would defer the send, and handlers that call
  // reply.send() without returning the reply would then answer twice.
  fastify.addHook('onSend', (request, reply, payload, done) => {
    if (request.method === 'POST' && reply.statusCode < 300) {
      const info = responseInfo(payload);
      if (info) request.auditResponseInfo = info;
    }
    done(null, payload);
  });

  // Write what is still buffered when the server shuts down
  fastify.addHook('onClose', async () => {
    await getAuditWriter().flush();
  });

  fastify.addHook('onResponse', async (request, reply) => {
    try {
      const event = buildRequestAuditEvent(request, reply);
      if (event) recordAuditEvent(event);
    } catch (error) {
      request.log.error({ err: error }, 'audit: failed to build event');
    }
  });
});
