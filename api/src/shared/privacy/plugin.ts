/**
 * Masked responses for the read-only showcase visitor (spec 058 §2).
 *
 * The Admin UI's proxies send `X-Loomwork-Mask-Personal-Data: true` for demo
 * visitors. It is honoured only on requests authenticated with a write key or
 * the provisioning secret (both held only by the Admin server); with a read key
 * or no key it is ignored. When honoured:
 *   - form submissions, timelines and reports, orders and audit events are masked
 *     before serialization;
 *   - exports and package downloads are refused (403), before the handler runs.
 */
import fp from 'fastify-plugin';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler, RouteOptions } from 'fastify';
import { prisma } from '../database/client.js';
import { ApiError } from '../errors/api-error.js';
import '../audit/request-augment.js';
import { routePattern } from '../http/route-pattern.js';
import {
  maskAuditEvent,
  maskLegacySubmission,
  maskOrder,
  maskPeople,
  maskPresence,
  maskNotes,
  maskReport,
  maskSavedBy,
  maskVersionSavedBy,
  maskCreatedBy,
  maskSubmission,
  maskSubmissionEvent,
} from './mask.js';

export const MASK_HEADER = 'x-loomwork-mask-personal-data';

/** Whether this (authenticated) request asked for masking with a credential allowed to ask. */
export function wantsMasking(request: FastifyRequest): boolean {
  const header = request.headers[MASK_HEADER];
  const value = Array.isArray(header) ? header[0] : header;
  if (value?.toLowerCase() !== 'true') return false;
  return request.provisioning === true || request.tokenType === 'WRITE';
}

/** Routes that hand out personal data in bulk: refused when masking is on. */
export const MASKED_EXPORT_ROUTES = new Set([
  'GET /v2/admin/forms/:id/export.csv',
  'GET /v2/admin/forms/:id/export.csv/',
  'GET /v2/admin/forms/:id/export.json',
  'GET /v2/admin/forms/:id/export.json/',
  // Spec 082: a respondent's file is personal data that cannot be masked
  'GET /v2/admin/forms/:id/submissions/:submissionId/files/:field/',
  'GET /v2/admin/commerce/orders/export.csv',
  'GET /v2/admin/commerce/orders/export.csv/',
  'GET /v2/admin/audit/export.csv',
  'POST /v2/admin/export/',
  'GET /v2/admin/backups/:id/',
  'GET /v2/bulk/:bulkId/download/',
]);

type Obj = Record<string, unknown>;
type Masker = (request: FastifyRequest, payload: Obj) => Promise<Obj> | Obj;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Apply `fn` to `payload.data`, whether a list or a single record. */
function onData(payload: Obj, fn: (item: Obj) => Obj): Obj {
  const data = payload.data;
  if (Array.isArray(data)) return { ...payload, data: data.map((d) => (isObj(d) ? fn(d) : d)) };
  if (isObj(data)) return { ...payload, data: fn(data) };
  return payload;
}

/** Field key → type for forms of this organization (from each form's draft definition). */
async function fieldTypes(organizationId: string | undefined, formIds: string[]): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  const ids = [...new Set(formIds.filter(Boolean))];
  if (!organizationId || ids.length === 0) return out;
  const forms = await prisma.form.findMany({ where: { id: { in: ids }, organizationId }, select: { id: true, definition: true } });
  for (const form of forms) {
    const fields = ((form.definition as { fields?: Array<{ key?: string; type?: string }> } | null)?.fields ?? []);
    out.set(form.id, Object.fromEntries(fields.filter((f) => f.key && f.type).map((f) => [f.key!, f.type!])));
  }
  return out;
}

const submissions: Masker = async (request, payload) => {
  const data = payload.data;
  const items = (Array.isArray(data) ? data : [data]).filter(isObj);
  const params = request.params as { id?: string } | undefined;
  const types = await fieldTypes(
    request.organization?.id,
    items.map((s) => (typeof s.form_id === 'string' ? s.form_id : params?.id ?? ''))
  );
  return onData(payload, (s) => maskSubmission(s, types.get((s.form_id as string) ?? params?.id ?? '') ?? {}));
};

export const MASKERS: Record<string, Masker> = {
  'GET /v2/admin/forms/submissions/': (_r, p) => onData(p, maskLegacySubmission),
  'GET /v2/admin/forms/:id/submissions/': submissions,
  'GET /v2/admin/forms/submissions/:sid/': submissions,
  'PATCH /v2/admin/forms/submissions/:sid/': submissions,
  'GET /v2/admin/forms/submissions/:sid/events/': (_r, p) => onData(p, maskSubmissionEvent),
  'POST /v2/admin/forms/submissions/:sid/notes/': (_r, p) => onData(p, maskSubmissionEvent),
  'GET /v2/admin/forms/:id/report/': (_r, p) => onData(p, maskReport),
  'GET /v2/admin/commerce/orders/': (_r, p) => onData(p, maskOrder),
  'GET /v2/admin/commerce/orders/:id/': (_r, p) => onData(p, maskOrder),
  'PATCH /v2/admin/commerce/orders/:id/': (_r, p) => onData(p, maskOrder),
  'GET /v2/admin/audit/': (_r, p) => onData(p, maskAuditEvent),
  // Spec 051: people in workflow, bulk operation and preview link responses
  'GET /v2/workflows/my-assignments/': (_r, p) => maskPeople(p),
  'GET /v2/content/:contentType/:contentId/workflow/': (_r, p) => maskPeople(p),
  'POST /v2/content/:contentType/:contentId/workflow/start/': (_r, p) => maskPeople(p),
  'POST /v2/content/:contentType/:contentId/workflow/reassign/': (_r, p) => maskPeople(p),
  'GET /v2/bulk/': (_r, p) => maskPeople(p),
  'GET /v2/bulk/:bulkId/': (_r, p) => maskPeople(p),
  'POST /v2/bulk/': (_r, p) => maskPeople(p),
  'GET /v2/content/:contentType/:contentId/preview/': (_r, p) => maskPeople(p),
  'POST /v2/content/:contentType/:contentId/preview/': (_r, p) => maskPeople(p),
  'GET /v2/preview/:previewId/': (_r, p) => maskPeople(p),
  // Spec 071: review notes and who can be mentioned
  'GET /v2/content/:contentType/:contentId/notes/': (_r, p) => maskNotes(p),
  'POST /v2/content/:contentType/:contentId/notes/': (_r, p) => maskNotes(p),
  'GET /v2/content/:contentType/:contentId/notes/:noteId/': (_r, p) => maskNotes(p),
  'PATCH /v2/content/:contentType/:contentId/notes/:noteId/': (_r, p) => maskNotes(p),
  'POST /v2/content/:contentType/:contentId/notes/:noteId/resolve/': (_r, p) => maskNotes(p),
  'POST /v2/content/:contentType/:contentId/notes/:noteId/reopen/': (_r, p) => maskNotes(p),
  'POST /v2/content/:contentType/:contentId/notes/:noteId/replies/': (_r, p) => maskNotes(p),
  'PATCH /v2/content/:contentType/:contentId/notes/:noteId/replies/:replyId/': (_r, p) => maskNotes(p),
  'GET /v2/admin/content-notes/mentionable/': (_r, p) => maskNotes(p),
  // Specs 076 and 079: who has an item, a page type, a collection or a component open (their streams mask themselves)
  ...Object.fromEntries(['content/:contentType/:contentId', 'admin/page-types/:id', 'admin/collections/:id', 'admin/components/:key'].flatMap((of) => [`GET /v2/${of}/presence/`, `POST /v2/${of}/presence/`, `POST /v2/${of}/presence/take-over/`].map((route) => [route, (_r: FastifyRequest, p: Obj) => maskPresence(p)]))),
  // Spec 079: who saved a version of the content model
  ...Object.fromEntries(['page-types/:id', 'collections/:id', 'components/:key'].flatMap((of) => ['', 'compare/', ':number/'].map((rest) => [`GET /v2/admin/${of}/versions/${rest}`, (_r: FastifyRequest, p: Obj) => maskSavedBy(p)]))),
  // Spec 083, step 2: who made a schedule (`created_by` on one schedule, on each of a list, and in the answer to making one)
  'GET /v2/content/:contentType/:contentId/schedule/': (_r, p) => onData(p, maskCreatedBy),
  'POST /v2/content/:contentType/:contentId/schedule/': (_r, p) => onData(p, maskCreatedBy),
  'GET /v2/schedules/': (_r, p) => onData(p, maskCreatedBy),
  // Spec 083: who saved a version of a page, post or collection item (a comparison names no one)
  'GET /v2/content/:contentType/:contentId/versions/': (_r, p) => onData(p, maskVersionSavedBy),
  'GET /v2/content/:contentType/:contentId/versions/:versionNumber/': (_r, p) => onData(p, maskVersionSavedBy),
};

/** The masker for a route, with or without its trailing slash (a `/` route under a prefix answers at both). */
export function maskerFor(method: string, pattern: string): Masker | undefined {
  return MASKERS[`${method} ${pattern}`] ?? MASKERS[`${method} ${pattern.endsWith('/') ? pattern.slice(0, -1) : `${pattern}/`}`];
}

const refuseMaskedExport: preHandlerHookHandler = async (request) => {
  if (wantsMasking(request)) throw ApiError.forbidden('Exports are not available with masked personal data');
};

export const privacyPlugin = fp(async (fastify: FastifyInstance) => {
  // Runs after the route's own auth preHandlers, so the credential is known
  fastify.addHook('onRoute', (route: RouteOptions) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    if (!methods.some((m) => MASKED_EXPORT_ROUTES.has(`${m} ${route.url}`))) return;
    const existing = route.preHandler ? (Array.isArray(route.preHandler) ? route.preHandler : [route.preHandler]) : [];
    route.preHandler = [...existing, refuseMaskedExport];
  });

  fastify.addHook('preSerialization', async (request: FastifyRequest, _reply, payload: unknown) => {
    if (!isObj(payload) || !wantsMasking(request)) return payload;
    const masker = maskerFor(request.method, routePattern(request) ?? '');
    return masker ? masker(request, payload) : payload;
  });
});
