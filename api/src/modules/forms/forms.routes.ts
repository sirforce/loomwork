/**
 * Forms (spec 052, 053).
 *
 * Public (read or write key):
 *   GET  /v2/forms/:key/                      published definition and public settings
 *   POST /v2/forms/:key/events/               view and start counters
 *   POST /v2/forms/:key/submissions/          answers (builder forms) or the plain contact body (spec 052)
 *   POST /v2/forms/:key/files/                upload a file for a file field
 *   POST /v2/forms/:key/drafts/               save and continue / partial entries
 *   GET  /v2/forms/:key/drafts/:token/        resume a saved draft
 *
 * Admin (write key): /v2/admin/forms/...      forms, versions, templates, inbox, pipeline, reports and exports
 */
import { isIP } from 'node:net';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { FORM_KEY, parseSubmission } from './forms.schemas.js';
import { verifyTurnstile } from './turnstile.js';
import { listSubmissions, submitForm } from './forms.service.js';
import { actorOf } from './actor.js';
import { MAX_UPLOAD_BYTES, storeUpload } from './uploads.js';
import { publicDefinition } from './definition.js';
import {
  findPublishedForm,
  getDraft,
  getPublicForm,
  isAnswersBody,
  legacyToAnswers,
  recordFunnelEvent,
  saveDraft,
  submitAnswers,
} from './public.service.js';
import {
  closeForm,
  createForm,
  createFromTemplate,
  deleteForm,
  duplicateForm,
  exportForm,
  formatForm,
  getFormOrThrow,
  importForm,
  listForms,
  listTemplates,
  listVersions,
  publishForm,
  updateForm,
} from './builder.service.js';
import {
  addNote,
  bulkUpdate,
  exportSubmissions,
  formReport,
  getSubmission,
  listEvents,
  listFormSubmissions,
  resendNotifications,
  reviewSubmission,
  rerunSubmission,
  testPipeline,
  updateSubmission,
} from './inbox.service.js';

export const FORMS_RATE_LIMIT = { max: 5, timeWindow: 10 * 60 * 1000 };
const EVENTS_RATE_LIMIT = { max: 120, timeWindow: 10 * 60 * 1000 };
const DRAFTS_RATE_LIMIT = { max: 30, timeWindow: 10 * 60 * 1000 };
const UPLOADS_RATE_LIMIT = { max: 20, timeWindow: 10 * 60 * 1000 };

const keyOf = (req: FastifyRequest) => {
  const q = req.query as Record<string, unknown> | undefined;
  return (q?.auth_token as string | undefined) ?? req.headers.authorization ?? '';
};

/**
 * The visitor's IP for public form endpoints. Sites submit server-to-server with their server-held key and forward
 * the visitor's address in X-Forwarded-For, so for a request that carries an API key the left-most valid IP in that
 * header is used (garbage falls back); otherwise, and without the header, `request.ip`. Used for the per-visitor
 * rate limits and Turnstile's remoteip. The global API rate limit is unchanged.
 */
export function clientIp(req: FastifyRequest): string {
  if (!keyOf(req)) return req.ip;
  const header = req.headers['x-forwarded-for'];
  const value = Array.isArray(header) ? header.join(',') : header;
  if (!value) return req.ip;
  for (const part of value.split(',')) {
    const candidate = part.trim().replace(/^\[(.*)\]$/, '$1');
    if (candidate && isIP(candidate)) return candidate;
  }
  return req.ip;
}

/** The header sites use to pass on the visitor's browser when they submit server-to-server. */
export const VISITOR_USER_AGENT_HEADER = 'x-loomwork-visitor-user-agent';

/**
 * The visitor's browser for stored submissions, drafts and partial entries. Sites submit server-to-server with
 * their server-held key, so the request's own User-Agent is the site server's (e.g. "node"); they pass on the
 * visitor's in X-Loomwork-Visitor-User-Agent, which counts only on requests that carry an API key (like
 * X-Forwarded-For). Up to 500 characters.
 */
export function clientUserAgent(req: FastifyRequest): string | undefined {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  const forwarded = keyOf(req) ? one(req.headers[VISITOR_USER_AGENT_HEADER]) : undefined;
  return (forwarded ?? one(req.headers['user-agent']))?.slice(0, 500);
}

/** Rate-limit key: the visitor's IP and the environment's key (so environments don't share a budget). */
const perIpAndKey = (prefix: string) => (req: FastifyRequest) => `${prefix}:${clientIp(req)}:${keyOf(req).slice(-16)}`;

const publicSecurity = [{ apiKeyQuery: [] }, { bearerAuth: [] }];
const adminSecurity = [{ bearerAuth: [] }, { apiKeyQuery: [] }];

function checkKey(key: string) {
  if (!FORM_KEY.test(key)) throw ApiError.badRequest('Form key must be 1-40 lowercase letters, digits or dashes');
}

export async function formsPublicRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Forms'];

  fastify.get<{ Params: { form: string } }>(
    '/:form/',
    {
      preHandler: apiAuth('READ'),
      schema: {
        tags,
        security: publicSecurity,
        summary: 'Get a published form',
        description:
          'The published definition (admin-only fields removed), public settings (turnstile, closed, closed_message, save_and_continue, partial_entries) and a signed `started_token` to send back on submit. 404 when the form was never published. Never includes addresses, routing, rules or secrets.',
      },
    },
    async (request) => {
      checkKey(request.params.form);
      return getPublicForm(request.organization!.id, request.params.form);
    }
  );

  fastify.post<{ Params: { form: string } }>(
    '/:form/events/',
    {
      preHandler: apiAuth('READ'),
      config: { rateLimit: { ...EVENTS_RATE_LIMIT, keyGenerator: perIpAndKey('form-events') } },
      schema: { tags, security: publicSecurity, summary: 'Count a form view or start', description: 'Body `{ "type": "view" | "start" }`. Increments today\'s counters; nothing personal is stored. Returns 202.' },
    },
    async (request, reply) => {
      checkKey(request.params.form);
      await recordFunnelEvent(request.organization!.id, request.params.form, request.body);
      return reply.status(202).send({ data: { received: true } });
    }
  );

  fastify.post<{ Params: { form: string } }>(
    '/:form/submissions/',
    {
      preHandler: apiAuth('READ'),
      config: { rateLimit: { ...FORMS_RATE_LIMIT, keyGenerator: perIpAndKey('forms') } },
      schema: {
        tags,
        security: publicSecurity,
        summary: 'Submit a form',
        description:
          'Builder forms: `{ answers, hidden?, page_url?, started_token?, turnstile_token?, website?, resume_token? }`, validated against the published version; 202 with the ending to show. Errors: 422 VALIDATION_ERROR (details.errors by field), 403 TURNSTILE_FAILED, 409 FORM_CLOSED, 429 RATE_LIMITED (5 per visitor per 10 minutes). For a key with no published form, the plain contact body of spec 052 (`name`, `email`, `message`, `fields`) is accepted. Sites submitting server-to-server should forward the visitor\'s address in `X-Forwarded-For` and browser in `X-Loomwork-Visitor-User-Agent`: for requests with an API key, the left-most valid IP is the visitor (for the rate limit and Turnstile\'s remoteip) and that browser is stored with the entry; otherwise the connection\'s address and User-Agent are used.',
      },
    },
    async (request, reply) => {
      const { form } = request.params;
      checkKey(form);
      const orgId = request.organization!.id;
      const ctx = { ip: clientIp(request), userAgent: clientUserAgent(request) };
      const found = await findPublishedForm(orgId, form);

      if (found) {
        const body = isAnswersBody(request.body) ? request.body : legacyToAnswers((request.body ?? {}) as Record<string, unknown>);
        const result = await submitAnswers(orgId, found, body, ctx);
        return reply.status(202).send({ data: result });
      }
      if (isAnswersBody(request.body)) throw ApiError.notFound('Form', form);

      // Spec 052: the plain contact body, for a key with no published form
      const parsed = parseSubmission(request.body);
      if (!parsed.success) throw ApiError.validationError(parsed.errors);
      if (parsed.honeypot) return reply.status(202).send({ data: { received: true } });
      const secret = process.env.TURNSTILE_SECRET_KEY;
      if (secret) {
        const human = await verifyTurnstile({ secret, token: parsed.data.turnstile_token, ip: clientIp(request) });
        if (!human) {
          throw new ApiError({ status: 403, code: 'TURNSTILE_FAILED', message: 'The spam check did not pass. Please try again.' });
        }
      }
      await submitForm(orgId, form, parsed.data, { userAgent: clientUserAgent(request) });
      return reply.status(202).send({ data: { received: true } });
    }
  );

  await fastify.register(import('@fastify/multipart'), { limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1, fields: 5 } });

  fastify.post<{ Params: { form: string }; Querystring: { field?: string } }>(
    '/:form/files/',
    {
      preHandler: apiAuth('READ'),
      config: { rateLimit: { ...UPLOADS_RATE_LIMIT, keyGenerator: perIpAndKey('form-files') } },
      schema: {
        tags,
        security: publicSecurity,
        consumes: ['multipart/form-data'],
        summary: 'Upload a file for a file field',
        description:
          'Multipart upload of one file (`file`) for the file field named by `?field=`. Images (PNG, JPEG, GIF, WebP) and PDF up to 10 MB, limited further by the field\'s `accept`; the content is checked, not just the declared type. Returns 201 `{ id, name, size, type, url }`: submit that object as the field\'s answer.',
      },
    },
    async (request, reply) => {
      checkKey(request.params.form);
      const found = await findPublishedForm(request.organization!.id, request.params.form);
      if (!found) throw ApiError.notFound('Form', request.params.form);
      if (!request.isMultipart()) throw ApiError.badRequest('Send the file as multipart/form-data');
      const data = await request.file();
      if (!data) throw ApiError.validationError({ file: ['No file'] });
      const buffer = await data.toBuffer().catch(() => {
        throw ApiError.validationError({ file: ['Files can be up to 10 MB'] });
      });
      const fieldValue = (data.fields.field as { value?: string } | undefined)?.value;
      const uploaded = await storeUpload(request.organization!.id, found.form.id, publicDefinition(found.definition), request.query.field ?? fieldValue, {
        filename: data.filename,
        buffer,
      });
      return reply.status(201).send({ data: uploaded });
    }
  );

  fastify.post<{ Params: { form: string } }>(
    '/:form/drafts/',
    {
      preHandler: apiAuth('READ'),
      config: { rateLimit: { ...DRAFTS_RATE_LIMIT, keyGenerator: perIpAndKey('form-drafts') } },
      schema: {
        tags,
        security: publicSecurity,
        summary: 'Save answers to continue later',
        description:
          'Body `{ answers, hidden?, step?, resume_token?, email?, consent?, resume_url? }`. Returns `{ resume_token, expires_at }` (30 days); 201 for a new draft, 200 when `resume_token` updated one. With partial entries on, progress is also kept as a partial entry editors can see. With `email`, `consent: true` and `resume_url`, the resume link is emailed. Needs save_and_continue or partial_entries in the form settings.',
      },
    },
    async (request, reply) => {
      checkKey(request.params.form);
      const found = await findPublishedForm(request.organization!.id, request.params.form);
      if (!found) throw ApiError.notFound('Form', request.params.form);
      const r = await saveDraft(request.organization!.id, found, request.body, { ip: clientIp(request), userAgent: clientUserAgent(request) });
      return reply.status(r.created ? 201 : 200).send({ data: r.data });
    }
  );

  fastify.get<{ Params: { form: string; token: string } }>(
    '/:form/drafts/:token/',
    {
      preHandler: apiAuth('READ'),
      config: { rateLimit: { ...DRAFTS_RATE_LIMIT, keyGenerator: perIpAndKey('form-drafts-get') } },
      schema: { tags, security: publicSecurity, summary: 'Resume a saved draft', description: 'Returns `{ answers, hidden, step, expires_at }`, or 404 when the token is unknown or expired.' },
    },
    async (request) => {
      checkKey(request.params.form);
      return getDraft(request.organization!.id, request.params.form, request.params.token);
    }
  );
}

export async function adminFormsRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Admin Forms'];
  const write = apiAuth('WRITE');
  type Id = { Params: { id: string } };
  type Sid = { Params: { sid: string } };
  const org = (r: FastifyRequest) => r.organization!.id;
  const s = (summary: string, description?: string) => ({ tags, security: adminSecurity, summary, ...(description && { description }) });
  const actorNote = ' The change is recorded on the timeline with the actor (X-Loomwork-Actor from the Admin UI, else the API key).';

  // --- Spec 052: every submission, newest first ---------------------------------------
  fastify.get('/submissions/', { preHandler: write, schema: s('List submissions across forms (spec 052)', 'Newest first; filter with `form`, page with `page` and `page_size`.') }, async (request) => {
    const q = request.query as { form?: string; page?: string; page_size?: string };
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 20));
    return listSubmissions(org(request), { ...(q.form && { form: q.form }), page, pageSize });
  });

  // --- Forms ----------------------------------------------------------------------------
  fastify.get('/', { preHandler: write, schema: s('List forms', 'Filters: `status` (draft, published, closed), `q` (name or key).') }, async (request) => {
    const q = request.query as { status?: string; q?: string };
    return listForms(org(request), { status: q.status, q: q.q });
  });

  fastify.post('/', { preHandler: write, schema: s('Create a form', 'Body `{ key, name, description?, definition?, settings? }`. Settings (including the pipeline) are validated on save.') }, async (request, reply) => {
    reply.status(201);
    return { data: await createForm(org(request), request.body) };
  });

  fastify.get('/templates/', { preHandler: write, schema: s('List the built-in form templates') }, async () => listTemplates());

  fastify.post('/from-template/', { preHandler: write, schema: s('Create a form from a template', 'Body `{ template, key?, name? }`.') }, async (request, reply) => {
    reply.status(201);
    return { data: await createFromTemplate(org(request), request.body) };
  });

  fastify.post('/import/', { preHandler: write, schema: s('Import a form', 'Body: a single-form export (format "loomwork-form", version 1). Created as a draft; a taken key gets a suffix.') }, async (request, reply) => {
    reply.status(201);
    return { data: await importForm(org(request), request.body) };
  });

  fastify.get<Id>('/:id/', { preHandler: write, schema: s('Get a form', 'The draft definition, settings and the draft\'s validation result.') }, async (request) => ({
    data: formatForm(await getFormOrThrow(org(request), request.params.id)),
  }));

  fastify.patch<Id>('/:id/', { preHandler: write, schema: s('Update a form', 'Any of `key`, `name`, `description`, `definition` (the draft), `settings`.') }, async (request) => ({
    data: await updateForm(org(request), request.params.id, request.body),
  }));

  fastify.delete<Id>('/:id/', { preHandler: write, schema: s('Delete a form and its responses') }, async (request, reply) => {
    await deleteForm(org(request), request.params.id);
    return reply.status(204).send();
  });

  fastify.post<Id>('/:id/publish/', { preHandler: write, schema: s('Publish a form', 'Validates the draft and the pipeline (422 with details.errors.definition / pipeline), then snapshots it as a new version (none when unchanged). Fires `form.published`.') }, async (request) => ({
    data: await publishForm(org(request), request.params.id, actorOf(request)),
  }));

  fastify.post<Id>('/:id/close/', { preHandler: write, schema: s('Close a form to new responses', 'Fires `form.closed`. Publish again to reopen.') }, async (request) => ({
    data: await closeForm(org(request), request.params.id, actorOf(request)),
  }));

  fastify.get<Id>('/:id/versions/', { preHandler: write, schema: s('List published versions, newest first') }, async (request) => listVersions(org(request), request.params.id));

  fastify.post<Id>('/:id/duplicate/', { preHandler: write, schema: s('Duplicate a form as a new draft', 'Body `{ key?, name? }`.') }, async (request, reply) => {
    reply.status(201);
    return { data: await duplicateForm(org(request), request.params.id, request.body) };
  });

  fastify.get<Id>('/:id/export-form/', { preHandler: write, schema: s('Export a form (definition and settings) as JSON') }, async (request) => exportForm(org(request), request.params.id));

  fastify.post<Id>(
    '/:id/pipeline/test/',
    { preHandler: write, schema: s('Dry-run the pipeline', 'Body `{ answers, hidden?, meta?, steps?, decision? }`. Runs the saved pipeline (or `steps`) for a sample entry: no email or webhook is sent and nothing is saved. Returns validation errors, the path taken, the timeline events and the resulting workflow fields.') },
    async (request) => ({ data: await testPipeline(org(request), request.params.id, request.body) })
  );

  // --- Submissions ------------------------------------------------------------------------
  fastify.get<Id>(
    '/:id/submissions/',
    { preHandler: write, schema: s('List a form\'s submissions', 'Filters: status, disposition (`none` for unset), assignee (`none`), tag, spam (default false), partial (default false), starred, read, q (search), from, to. Sort: created_at, updated_at, score, due_at (prefix `-` for descending; default -created_at). Pages: page, page_size.') },
    async (request) => listFormSubmissions(org(request), request.params.id, request.query)
  );

  fastify.patch<Id>('/:id/submissions/', { preHandler: write, schema: s('Bulk update submissions', `Body \`{ ids, set }\`; \`set\` takes the same fields as a single update (except answers).${actorNote}`) }, async (request) => ({
    data: await bulkUpdate(org(request), request.params.id, request.body, actorOf(request)),
  }));

  fastify.get<Id>('/:id/report/', { preHandler: write, schema: s('Form report', 'Query `from`, `to` (default: the last 30 days). Totals by status and disposition, a daily series, the views/starts/submissions funnel and completion rate, and a summary per field (choice counts, average, median, distribution, NPS score, recent text answers).') }, async (request) => ({
    data: await formReport(org(request), request.params.id, request.query),
  }));

  for (const format of ['csv', 'json'] as const) {
    for (const path of [`/:id/export.${format}`, `/:id/export.${format}/`]) {
      fastify.get<Id>(
        path,
        {
          preHandler: write,
          schema: {
            ...s(`Export submissions as ${format.toUpperCase()}`, `Same filters and sort as the list (up to 10,000 rows).${format === 'csv' ? ' Cells a spreadsheet would run as a formula are prefixed with a single quote.' : ''}`),
            ...(path.endsWith('/') && { hide: true }),
          },
        },
        async (request, reply) => {
          const out = await exportSubmissions(org(request), request.params.id, request.query, format);
          reply.header('content-disposition', `attachment; filename="${out.filename}"`);
          if (format === 'csv') reply.type('text/csv; charset=utf-8');
          return out.body;
        }
      );
    }
  }

  fastify.get<Sid>('/submissions/:sid/', { preHandler: write, schema: s('Get a submission') }, async (request) => ({
    data: await getSubmission(org(request), request.params.sid),
  }));

  fastify.patch<Sid>(
    '/submissions/:sid/',
    { preHandler: write, schema: s('Update a submission', `Any of status, disposition, assignee, tags, due_at, spam, starred, read, and answers for admin-only fields. Fires \`form.submission.updated\` (and the specific status, disposition and assignment events).${actorNote}`) },
    async (request) => ({ data: await updateSubmission(org(request), request.params.sid, request.body, actorOf(request)) })
  );

  fastify.post<Sid>('/submissions/:sid/notes/', { preHandler: write, schema: s('Add a note', 'Body `{ body }`. People mentioned as @email are emailed. Fires `form.submission.note_added`.') }, async (request, reply) => {
    reply.status(201);
    return { data: await addNote(org(request), request.params.sid, request.body, actorOf(request)) };
  });

  fastify.get<Sid>('/submissions/:sid/events/', { preHandler: write, schema: s('Get a submission\'s timeline') }, async (request) => listEvents(org(request), request.params.sid));

  fastify.post<Sid>('/submissions/:sid/review/', { preHandler: write, schema: s('Approve or reject a submission', 'Body `{ decision: "approve" | "reject", comment? }` for a submission waiting at a review step (409 otherwise); the pipeline continues at on_approve or on_reject. Fires `form.submission.approved` or `form.submission.rejected`.') }, async (request) => ({
    data: await reviewSubmission(org(request), request.params.sid, request.body, actorOf(request)),
  }));

  fastify.post<Sid>('/submissions/:sid/rerun/', { preHandler: write, schema: s('Run the pipeline again', 'Body `{ from_step? }` (default: the first step). A pending review or delay is dropped.') }, async (request) => ({
    data: await rerunSubmission(org(request), request.params.sid, request.body, actorOf(request)),
  }));

  fastify.post<Sid>('/submissions/:sid/resend/', { preHandler: write, schema: s('Send the notifications again', 'Runs the pipeline\'s notify steps only (their conditions still apply).') }, async (request) => ({
    data: await resendNotifications(org(request), request.params.sid, actorOf(request)),
  }));
}
