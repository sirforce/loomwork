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
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { FORM_KEY, parseSubmission } from './forms.schemas.js';
import { verifyTurnstile } from './turnstile.js';
import { listSubmissions, submitForm } from './forms.service.js';
import { actorOf } from './actor.js';
import { actorHasRole, requestActor } from '../../shared/actor/index.js';
import { checkReviewLink, type Decider } from './review.service.js';
import { MAX_UPLOAD_BYTES, storeUpload } from './uploads.js';
import { DEFAULT_SWEEP_LIMIT, MAX_SWEEP_LIMIT, graceHours, sweepFormUploads } from './upload-sweep.js';
import { DOWNLOAD_HEADERS, openSubmissionFile } from './upload-download.js';
import { readRetention } from '../retention/retention.service.js';
import { sweepSchedule } from '../../jobs/form-upload-sweep/index.js';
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
  formatFormFull,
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
  formPipelineVariables,
  updateSubmission,
} from './inbox.service.js';
import {
  assertVisitorLimits,
  clientIp,
  clientUserAgent,
  DRAFTS_SHARED_LIMIT,
  DRAFTS_VISITOR_LIMIT,
  EVENTS_SHARED_LIMIT,
  EVENTS_VISITOR_LIMIT,
  FORMS_SHARED_LIMIT,
  FORMS_VISITOR_LIMIT,
  shouldRefundLimit,
  UPLOADS_SHARED_LIMIT,
  UPLOADS_VISITOR_LIMIT,
} from './visitor.js';

export {
  clientIp,
  clientUserAgent,
  VISITOR_USER_AGENT_HEADER,
  resetVisitorLimits,
  FORMS_VISITOR_LIMIT as FORMS_RATE_LIMIT,
} from './visitor.js';

const publicSecurity = [{ apiKeyQuery: [] }, { bearerAuth: [] }];
const adminSecurity = [{ bearerAuth: [] }, { apiKeyQuery: [] }];

const dual = (visitor: { max: number; timeWindow: number }, shared: { max: number; timeWindow: number }) => ({
  visitorMax: visitor.max,
  sharedMax: shared.max,
  timeWindow: visitor.timeWindow,
});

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
          'The published definition (admin-only fields removed), public settings (turnstile, closed, closed_message, save_and_continue, partial_entries) and a signed `started_token` to send back on submit. Each ending carries its `title`, `message`, `body` (rich content, before variables are filled in), `button` and `page` (a reference, `/v2/pages/<page type>/<slug>/`, as stored). 404 when the form was never published. Never includes addresses, routing, rules or secrets.',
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
      schema: { tags, security: publicSecurity, summary: 'Count a form view or start', description: 'Body `{ "type": "view" | "start" }`. Increments today\'s counters; nothing personal is stored. Returns 202.' },
    },
    async (request, reply) => {
      checkKey(request.params.form);
      const ticket = await assertVisitorLimits(request, `form-events:${request.params.form}`, dual(EVENTS_VISITOR_LIMIT, EVENTS_SHARED_LIMIT));
      try {
        await recordFunnelEvent(request.organization!.id, request.params.form, request.body);
      } catch (err) {
        if (shouldRefundLimit(err)) ticket.refund();
        throw err;
      }
      return reply.status(202).send({ data: { received: true } });
    }
  );

  fastify.post<{ Params: { form: string } }>(
    '/:form/submissions/',
    {
      preHandler: apiAuth('READ'),
      schema: {
        tags,
        security: publicSecurity,
        summary: 'Submit a form',
        description:
          'Builder forms: `{ answers, hidden?, page_url?, started_token?, turnstile_token?, website?, resume_token? }`, validated against the published version; 202 `{ received, ending: { id, title, message, redirect_url, body_html, button, page } }`: the ending to show. `page` is `{ path, title }` when the ending goes to a page of the site (the page\'s address in the site\'s default language, a path that starts with one `/`; `title` is empty for a members-only page), and null when it names none, the page is not published, or its address cannot be worked out: show the ending in place then. `body_html` is the ending\'s rich content with the variables filled in (values HTML-escaped; only p, br, strong, b, em, i, u, a[href], ul, ol, li, h3, h4, blockquote) and `button` is `{ label, url }`; both are null when the ending has none, and a site shows `body_html` instead of `message` when there is one. Errors: 422 VALIDATION_ERROR (details.errors by field; a file answer whose file is not in storage answers "Please upload the file again"), 503 STORAGE_UNAVAILABLE (storage could not be asked about a file: nothing is stored, send again), 403 TURNSTILE_FAILED, 409 FORM_CLOSED, 429 RATE_LIMITED (5 per visitor per 10 minutes, and 60 per form per key). For a key with no published form, only the built-in `contact` key accepts the plain contact body of spec 052. Sites submitting server-to-server should send the visitor\'s address in `X-Loomwork-Visitor-IP` (one IP; preferred) or `X-Forwarded-For`, and the browser in `X-Loomwork-Visitor-User-Agent`.',
      },
    },
    async (request, reply) => {
      const { form } = request.params;
      checkKey(form);
      const ticket = await assertVisitorLimits(request, `forms:${form}`, dual(FORMS_VISITOR_LIMIT, FORMS_SHARED_LIMIT));
      try {
        const orgId = request.organization!.id;
        const ctx = { ip: clientIp(request), userAgent: clientUserAgent(request) };
        const found = await findPublishedForm(orgId, form);

        if (found) {
          const body = isAnswersBody(request.body) ? request.body : legacyToAnswers((request.body ?? {}) as Record<string, unknown>);
          const result = await submitAnswers(orgId, found, body, ctx);
          return reply.status(202).send({ data: result });
        }
        if (isAnswersBody(request.body)) throw ApiError.notFound('Form', form);

        // Spec 052: the plain contact body, only for the built-in `contact` key with no published form (L7)
        if (form !== 'contact') throw ApiError.notFound('Form', form);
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
      } catch (err) {
        if (shouldRefundLimit(err)) ticket.refund();
        throw err;
      }
    }
  );

  await fastify.register(import('@fastify/multipart'), { limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1, fields: 5 } });

  fastify.post<{ Params: { form: string }; Querystring: { field?: string } }>(
    '/:form/files/',
    {
      preHandler: apiAuth('READ'),
      schema: {
        tags,
        security: publicSecurity,
        consumes: ['multipart/form-data'],
        summary: 'Upload a file for a file field',
        description:
          'Multipart upload of one file (`file`) for the file field named by `?field=`. Images (PNG, JPEG, GIF, WebP) and PDF up to 10 MB, limited further by the field\'s `accept`; the content is checked, not just the declared type. Returns 201 `{ id, name, size, type, url }`: submit that object as the field\'s answer. 20 per visitor per 10 minutes, and 80 per form per key.',
      },
    },
    async (request, reply) => {
      checkKey(request.params.form);
      const ticket = await assertVisitorLimits(request, `form-files:${request.params.form}`, dual(UPLOADS_VISITOR_LIMIT, UPLOADS_SHARED_LIMIT));
      try {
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
      } catch (err) {
        if (shouldRefundLimit(err)) ticket.refund();
        throw err;
      }
    }
  );

  fastify.post<{ Params: { form: string } }>(
    '/:form/drafts/',
    {
      preHandler: apiAuth('READ'),
      schema: {
        tags,
        security: publicSecurity,
        summary: 'Save answers to continue later',
        description:
          'Body `{ answers, hidden?, step?, resume_token?, email?, consent?, resume_url? }`. Returns `{ resume_token, expires_at }` (30 days); 201 for a new draft, 200 when `resume_token` updated one. With partial entries on, progress is also kept as a partial entry editors can see. With `email`, `consent: true` and a same-origin `resume_url` (matching the environment site base URL), the resume link is emailed. Needs save_and_continue or partial_entries in the form settings.',
      },
    },
    async (request, reply) => {
      checkKey(request.params.form);
      const ticket = await assertVisitorLimits(request, `form-drafts:${request.params.form}`, dual(DRAFTS_VISITOR_LIMIT, DRAFTS_SHARED_LIMIT));
      try {
        const found = await findPublishedForm(request.organization!.id, request.params.form);
        if (!found) throw ApiError.notFound('Form', request.params.form);
        const r = await saveDraft(request.organization!.id, found, request.body, { ip: clientIp(request), userAgent: clientUserAgent(request) });
        return reply.status(r.created ? 201 : 200).send({ data: r.data });
      } catch (err) {
        if (shouldRefundLimit(err)) ticket.refund();
        throw err;
      }
    }
  );

  fastify.get<{ Params: { form: string; token: string } }>(
    '/:form/drafts/:token/',
    {
      preHandler: apiAuth('READ'),
      schema: { tags, security: publicSecurity, summary: 'Resume a saved draft', description: 'Returns `{ answers, hidden, step, expires_at }`, or 404 when the token is unknown or expired.' },
    },
    async (request) => {
      checkKey(request.params.form);
      await assertVisitorLimits(request, `form-drafts-get:${request.params.form}`, dual(DRAFTS_VISITOR_LIMIT, DRAFTS_SHARED_LIMIT));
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
  /** Who is deciding: the verified person the Admin UI named (403 when the name does not verify), else the key */
  const deciderOf = (request: FastifyRequest): Decider => ({ label: actorOf(request), actor: requestActor(request), writeKey: request.tokenType === 'WRITE' });

  // --- Spec 082: the life of a form upload ----------------------------------------------
  fastify.get('/uploads/policy/', { preHandler: write, schema: s('What happens to uploaded files here', 'Read-only: `{ grace_hours, form_uploads_days, form_submissions_days, sweep_schedule }`. A file no response or draft uses is removed `grace_hours` after it was uploaded; with `form_uploads_days`, the files of older responses are removed and the responses stay; with `form_submissions_days`, older responses are removed with their files. The installation sets the first and the schedule; the days are the environment\'s retention settings.') }, async (request) => {
    const retention = await readRetention(org(request));
    return { data: { grace_hours: graceHours(), form_uploads_days: retention.form_uploads_days, form_submissions_days: retention.form_submissions_days, sweep_schedule: sweepSchedule() } };
  });

  fastify.post(
    '/uploads/reconcile/',
    {
      preHandler: write,
      schema: s(
        'Reconcile uploaded files with storage',
        `Runs the sweep of form uploads for this environment now. Body \`{ dry_run?, limit? }\`: \`dry_run\` is true unless it is exactly \`false\`, and then nothing is changed; \`limit\` is the most removals in the run (default ${DEFAULT_SWEEP_LIMIT}, at most ${MAX_SWEEP_LIMIT}). Answers counts and bytes: \`unused_deleted\`, \`expired\`, \`objects_without_record_deleted\`, \`objects_without_record_adopted\`, \`records_without_object_removed\` (each \`{ count, bytes }\`), \`answers_marked_missing\`, \`failed\`, \`stopped_early\`, and \`skipped\` (\`busy\` when a sweep of this environment is already running, \`no_storage\`). Needs the Owner role, or the write key on its own (403 \`OWNER_REQUIRED\`). Removed files cannot be recovered.`
      ),
    },
    async (request) => {
      const decider = deciderOf(request);
      const actor = decider.actor;
      const owner = !!actor && (actor.type === 'api_key' ? decider.writeKey : actor.type === 'admin_user' && (actor.super_admin === true || actorHasRole(actor, 'OWNER')));
      if (!owner) throw new ApiError({ status: 403, code: 'OWNER_REQUIRED', message: 'Reconciling uploaded files needs the Owner role in this environment' });
      const body = (request.body ?? {}) as { dry_run?: unknown; limit?: unknown };
      if (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((k) => k !== 'dry_run' && k !== 'limit')) throw ApiError.validationError({ body: ['Send { dry_run?, limit? }'] });
      if (body.dry_run !== undefined && typeof body.dry_run !== 'boolean') throw ApiError.validationError({ dry_run: ['Must be true or false'] });
      if (body.limit !== undefined && (typeof body.limit !== 'number' || !Number.isInteger(body.limit) || body.limit < 1 || body.limit > MAX_SWEEP_LIMIT)) throw ApiError.validationError({ limit: [`Must be a whole number from 1 to ${MAX_SWEEP_LIMIT}`] });
      const data = await sweepFormUploads(org(request), { dryRun: body.dry_run !== false, ...(typeof body.limit === 'number' && { limit: body.limit }) });
      // Counts only: never the name of a file
      request.auditContext = {
        ...request.auditContext,
        metadata: {
          dry_run: data.dry_run,
          unused_deleted: data.unused_deleted.count,
          expired: data.expired.count,
          objects_without_record_deleted: data.objects_without_record_deleted.count,
          objects_without_record_adopted: data.objects_without_record_adopted.count,
          records_without_object_removed: data.records_without_object_removed.count,
          answers_marked_missing: data.answers_marked_missing,
          failed: data.failed,
          stopped_early: data.stopped_early,
          ...(data.skipped && { skipped: data.skipped }),
        },
      };
      return { data };
    }
  );

  fastify.get<{ Params: { id: string; submissionId: string; field: string } }>(
    '/:id/submissions/:submissionId/files/:field/',
    {
      preHandler: write,
      schema: s(
        'Download the file of a response',
        'The file a respondent uploaded for the file field `field`, as a download (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, a sandbox policy, `Cache-Control: private, no-store`). 404 `FILE_EXPIRED` or `FILE_MISSING` (with a message for people) when the response no longer has the file, 404 `NOT_FOUND` for anything that is not a file of this response of this form, 503 `STORAGE_UNAVAILABLE`. Refused (403) with masked personal data.'
      ),
    },
    async (request, reply) => {
      // The person the Admin UI named must verify (403 otherwise); any role may read a response's file
      requestActor(request);
      const file = await openSubmissionFile(org(request), request.params.id, request.params.submissionId, request.params.field);
      for (const [name, value] of Object.entries(DOWNLOAD_HEADERS)) reply.header(name, value);
      reply.header('content-disposition', `attachment; filename="${file.filename}"`);
      reply.header('content-length', file.size);
      reply.type(file.type);
      return reply.send(file.body);
    }
  );

  fastify.get('/', { preHandler: write, schema: s('List forms', 'Filters: `status` (draft, published, closed), `q` (name or key).') }, async (request) => {
    const q = request.query as { status?: string; q?: string };
    return listForms(org(request), { status: q.status, q: q.q });
  });

  fastify.post('/', { preHandler: write, schema: s('Create a form', 'Body `{ key, name, description?, definition?, settings? }`. Settings (including the pipeline) are validated on save. An ending\'s `body` outside the allowlist of spec 080 is refused (422, `details.errors.definition` names the ending and the tag or attribute).') }, async (request, reply) => {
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

  fastify.get<Id>('/:id/', { preHandler: write, schema: s('Get a form', 'The draft definition, settings and the draft\'s validation result: `validation: { ok, errors, warnings }`. Warnings stop nothing (an ending whose page is missing or not published is one).') }, async (request) => ({
    data: await formatFormFull(await getFormOrThrow(org(request), request.params.id)),
  }));

  fastify.patch<Id>('/:id/', { preHandler: write, schema: s('Update a form', 'Any of `key`, `name`, `description`, `definition` (the draft), `settings`. An ending\'s `body` outside the allowlist of spec 080 is refused (422, `details.errors.definition`). Changing the steps of a pipeline that has, or had, a review step needs the Admin role or above, or the write key on its own (403 `ADMIN_REQUIRED`).') }, async (request) => ({
    data: await updateForm(org(request), request.params.id, request.body, deciderOf(request)),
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

  fastify.get<Id>(
    '/:id/pipeline/variables/',
    { preHandler: write, schema: s('Variables each pipeline step may use', 'For every step of the saved pipeline: the variables valid at that step (`variable` as written in a template, `condition` as written in a condition, `label`, `group`). A step is offered the form\'s fields, the response, values captured by webhook steps that can have run before it, and decisions of reviews that can have run before it. To get the same for steps that are not saved yet, send them to the dry run, which returns `variables` too.') },
    async (request) => ({ data: await formPipelineVariables(org(request), request.params.id) })
  );

  fastify.post<Id>(
    '/:id/pipeline/test/',
    { preHandler: write, schema: s('Dry-run the pipeline', 'Body `{ answers, hidden?, meta?, steps?, decision?, sample_outputs? }` (`sample_outputs`: what steps that capture values "received", by step id and name). Returns `resolved` (what every field of each step resolved to; credential headers hidden) and `variables` (what each step may use). Runs the saved pipeline (or `steps`) for a sample entry: no email or webhook is sent and nothing is saved. Returns validation errors, the path taken, the timeline events and the resulting workflow fields.') },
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

  fastify.post<Sid>('/submissions/:sid/review/', {
    preHandler: write,
    schema: s(
      'Decide a review',
      'Body `{ decision, comment?, token? }` for a submission waiting at a review step (409 `ALREADY_DECIDED` otherwise). `decision` is an outcome id: `approve`, `reject`, `request_changes` (when the step allows it) or one of the step\'s own; `GET` the submission for the outcomes offered now (`review.outcomes`). A person must be one of the step\'s reviewers **and** hold Editor or above here (403 `NOT_A_REVIEWER` otherwise); a write key on its own may decide and is recorded as the key. In a chain (`mode` `all` or a quorum) the step ends when the decisions add up; every decision is on the timeline. `token` is the token of an email action link: it must fit this person, round and outcome (409 `LINK_NOT_VALID`), and it authorizes nothing. Fires `form.submission.decided` (and `approved` or `rejected`) when the step ends.'
    ),
  }, async (request) => ({
    data: await reviewSubmission(org(request), request.params.sid, request.body, deciderOf(request)),
  }));

  fastify.post<Sid>('/submissions/:sid/review/link/', {
    preHandler: write,
    config: { rateLimit: { max: 60, timeWindow: 60_000 } },
    schema: s(
      'Check an email action link without deciding',
      'Body `{ decision, token }`. Answers `state`: `ok` (with the outcome to confirm), `wrong_person` (with a masked `for`), `expired`, `invalid`, `decided` (with who decided what) or `cannot_decide` (with the reason). Changes nothing: this is what the page behind a link asks before it shows a confirmation.'
    ),
  }, async (request) => ({
    data: await checkReviewLink(org(request), request.params.sid, request.body, deciderOf(request)),
  }));

  fastify.post<Sid>('/submissions/:sid/rerun/', { preHandler: write, schema: s('Run the pipeline again', 'Body `{ from_step? }` (default: the first step). A pending review or delay is dropped. While a review waits, or from part way through a pipeline that has a review step, this needs the Admin role or above, or the write key on its own (403 `ADMIN_REQUIRED`). 409 `BUSY` when the response is being processed: send it again.') }, async (request) => ({
    data: await rerunSubmission(org(request), request.params.sid, request.body, actorOf(request), deciderOf(request)),
  }));

  fastify.post<Sid>('/submissions/:sid/resend/', { preHandler: write, schema: s('Send the notifications again', 'Runs the pipeline\'s notify steps only (their conditions still apply).') }, async (request) => ({
    data: await resendNotifications(org(request), request.params.sid, actorOf(request)),
  }));
}
