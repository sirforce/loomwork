/**
 * Forms (spec 053), the inbox: submissions list with filters, detail, workflow changes (single and bulk), notes,
 * the timeline, review decisions, reruns, resending notifications, reports, exports and pipeline dry runs.
 * Every change is a timeline event with its actor.
 */
import { fileAnswers } from './upload-sweep.js';
import { decideReview, reviewInfo, type Decider, assertEnvironmentAdmin } from './review.service.js';
import { adminBaseUrl, formEntryLink } from './admin-links.js';
import type { Prisma, FormSubmission } from '@prisma/client';
import { cleanAnswers, score as scoreOf, type FormDefinition } from '@loomwork-cms/forms';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { emitFormWebhook, emitTimelineWebhooks, type FormRef } from './form-events.js';
import { getFormOrThrow } from './builder.service.js';
import { settingsOf, workflowOf } from './settings.js';
import { buildReport } from './report.js';
import { toCsv } from './csv.js';
import { respondentEmail } from './definition.js';
import {
  executePipeline,
  validatePipeline,
  type PipelineDeps,
  type PipelineEvent,
  type PipelineStep, pipelineVariables } from './pipeline.js';
import { liveDeps, recordEvent, runPipelineNow, runnerIo, stepsFor, workItemOf } from './runner.js';
import { sendEmail } from './resend.js';
import { withPipelineLock } from './lock.js';

/** The form a submission belongs to, for webhook envelopes (plain contact submissions have none). */
async function formRefOf(s: FormSubmission): Promise<FormRef> {
  const form = s.formId ? await prisma.form.findUnique({ where: { id: s.formId }, select: { id: true, key: true, name: true } }) : null;
  return form ?? { id: '', key: s.form, name: s.form };
}

/** Webhooks for an Admin change: form.submission.updated plus the specific events (status, disposition, ...). */
async function emitChange(organizationId: string, s: FormSubmission, events: PipelineEvent[], actor: string) {
  if (!events.length) return;
  const form = await formRefOf(s);
  const only = events.length === 1 ? events[0]! : null;
  const field: Record<string, string> = { status_changed: 'status', disposition_set: 'disposition', assigned: 'assignee', tagged: 'tags', due_set: 'due_at', marked_spam: 'spam', marked_not_spam: 'spam' };
  const change = only && field[only.type]
    ? { field: field[only.type]!, from: only.type === 'tagged' ? null : (only.data.from ?? (only.type === 'marked_spam' ? false : only.type === 'marked_not_spam' ? true : null)), to: only.type === 'tagged' ? s.tags : (only.data.to ?? only.type === 'marked_spam') }
    : null;
  await emitFormWebhook(organizationId, 'form.submission.updated', form, s, change, actor);
  await emitTimelineWebhooks(organizationId, form, s, events, actor);
}

export function formatSubmission(s: FormSubmission) {
  return {
    id: s.id,
    form: s.form,
    form_id: s.formId,
    version: s.version,
    answers: s.answers,
    hidden: s.hidden,
    meta: s.meta,
    score: s.score,
    name: s.name,
    email: s.email,
    status: s.status,
    disposition: s.disposition,
    assignee: s.assignee,
    tags: s.tags,
    due_at: s.dueAt?.toISOString() ?? null,
    spam: s.spam,
    spam_reason: s.spamReason,
    ending: s.ending,
    starred: s.starred,
    read: s.read,
    partial: s.partial,
    pipeline: s.pipeline,
    // Spec 052 (plain contact form) columns
    message: s.message || null,
    fields: s.fields,
    page_url: s.pageUrl,
    created_at: s.createdAt.toISOString(),
    updated_at: s.updatedAt.toISOString(),
    notified_at: s.notifiedAt?.toISOString() ?? null,
    notify_error: s.notifyError,
  };
}

const formatEvent = (e: { id: string; type: string; actor: string; data: unknown; createdAt: Date }) => ({
  id: e.id,
  type: e.type,
  actor: e.actor,
  data: e.data,
  created_at: e.createdAt.toISOString(),
});

// =============================================================================
// List and filters
// =============================================================================

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const date = z.string().refine((s) => !Number.isNaN(Date.parse(s)), { message: 'Must be a date' }).transform((s) => new Date(s));
const SORTS = { created_at: 'createdAt', updated_at: 'updatedAt', score: 'score', due_at: 'dueAt' } as const;

export const listQuerySchema = z.object({
  status: z.string().max(40).optional(),
  disposition: z.string().max(40).optional(),
  assignee: z.string().max(320).optional(),
  tag: z.string().max(60).optional(),
  spam: bool.optional(),
  partial: bool.optional(),
  starred: bool.optional(),
  read: bool.optional(),
  q: z.string().trim().max(200).optional(),
  from: date.optional(),
  to: date.optional(),
  sort: z
    .string()
    .regex(/^-?(created_at|updated_at|score|due_at)$/)
    .optional(),
  page: z.coerce.number().int().min(1).optional(),
  page_size: z.coerce.number().int().min(1).max(100).optional(),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

export function parseListQuery(query: unknown): ListQuery {
  const r = listQuerySchema.safeParse(query ?? {});
  if (!r.success) {
    const errors: Record<string, string[]> = {};
    for (const i of r.error.issues) (errors[i.path.join('.') || 'query'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  return r.data;
}

async function whereFor(formId: string, q: ListQuery): Promise<Prisma.FormSubmissionWhereInput> {
  const where: Prisma.FormSubmissionWhereInput = {
    formId,
    spam: q.spam ?? false,
    partial: q.partial ?? false,
    ...(q.status && { status: q.status }),
    ...(q.disposition && { disposition: q.disposition === 'none' ? null : q.disposition }),
    ...(q.assignee && { assignee: q.assignee === 'none' ? null : q.assignee }),
    ...(q.tag && { tags: { has: q.tag } }),
    ...(q.starred !== undefined && { starred: q.starred }),
    ...(q.read !== undefined && { read: q.read }),
    ...((q.from || q.to) && { createdAt: { ...(q.from && { gte: q.from }), ...(q.to && { lte: q.to }) } }),
  };
  if (q.q) {
    const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const ids = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "FormSubmission"
      WHERE "formId" = ${formId}
        AND (answers::text ILIKE ${like} OR coalesce(email, '') ILIKE ${like} OR coalesce(name, '') ILIKE ${like})
      LIMIT 10000`;
    where.id = { in: ids.map((r) => r.id) };
  }
  return where;
}

function orderFor(sort: string | undefined): Prisma.FormSubmissionOrderByWithRelationInput[] {
  const s = sort ?? '-created_at';
  const desc = s.startsWith('-');
  const key = SORTS[(desc ? s.slice(1) : s) as keyof typeof SORTS];
  const dir = desc ? 'desc' : 'asc';
  const nullable = key === 'score' || key === 'dueAt';
  return [{ [key]: nullable ? { sort: dir, nulls: 'last' } : dir }, { id: 'asc' }];
}

export async function listFormSubmissions(organizationId: string, formId: string, query: unknown) {
  await getFormOrThrow(organizationId, formId);
  const q = parseListQuery(query);
  const page = q.page ?? 1;
  const pageSize = q.page_size ?? 20;
  const where = await whereFor(formId, q);
  const [rows, count] = await Promise.all([
    prisma.formSubmission.findMany({ where, orderBy: orderFor(q.sort), skip: (page - 1) * pageSize, take: pageSize }),
    prisma.formSubmission.count({ where }),
  ]);
  return {
    data: rows.map(formatSubmission),
    meta: { count, previous_page: page > 1 ? page - 1 : null, next_page: page * pageSize < count ? page + 1 : null },
  };
}

async function getSubmissionOrThrow(organizationId: string, id: string) {
  const s = await prisma.formSubmission.findFirst({ where: { id, organizationId } });
  if (!s) throw ApiError.notFound('Submission', id);
  return s;
}

export async function getSubmission(organizationId: string, id: string) {
  // Spec 068: with what can be decided on it now (the outcomes, who was asked, who has decided)
  return { ...formatSubmission(await getSubmissionOrThrow(organizationId, id)), review: await reviewInfo(organizationId, id) };
}

// =============================================================================
// Changes
// =============================================================================

const email = z.string().trim().email().max(320);
export const changeSchema = z
  .object({
    status: z.string().max(40).optional(),
    disposition: z.string().max(40).nullable().optional(),
    assignee: email.nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
    due_at: date.nullable().optional(),
    spam: z.boolean().optional(),
    starred: z.boolean().optional(),
    read: z.boolean().optional(),
    /** Admin-only fields (internal notes) only. */
    answers: z.record(z.string().max(40), z.unknown()).optional(),
  })
  .strict();
export type Change = z.infer<typeof changeSchema>;

function parseChange(body: unknown): Change {
  const r = changeSchema.safeParse(body ?? {});
  if (!r.success) {
    const errors: Record<string, string[]> = {};
    for (const i of r.error.issues) (errors[i.path.join('.') || 'body'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  return r.data;
}

async function definitionOf(formId: string, version: number | null): Promise<FormDefinition> {
  if (version) {
    const v = await prisma.formVersion.findUnique({ where: { formId_version: { formId, version } } });
    if (v) return v.definition as unknown as FormDefinition;
  }
  const f = await prisma.form.findUniqueOrThrow({ where: { id: formId } });
  return f.definition as unknown as FormDefinition;
}

/** Apply a change to one submission: the update data and its timeline events. */
async function planChange(s: FormSubmission, change: Change) {
  const form = s.formId ? await prisma.form.findUnique({ where: { id: s.formId } }) : null;
  const wf = workflowOf(settingsOf(form?.settings));
  const errors: Record<string, string[]> = {};
  if (change.status !== undefined && s.formId && !wf.statuses.includes(change.status) && change.status !== 'partial') {
    errors.status = [`Must be one of: ${wf.statuses.join(', ')}`];
  }
  if (change.disposition && s.formId && !wf.dispositions.includes(change.disposition)) {
    errors.disposition = [`Must be one of: ${wf.dispositions.join(', ')}`];
  }
  let answers: Record<string, unknown> | undefined;
  if (change.answers) {
    const def = s.formId ? await definitionOf(s.formId, s.version) : { fields: [] };
    const internal = new Set(def.fields.filter((f) => f.admin_only).map((f) => f.key));
    const bad = Object.keys(change.answers).filter((k) => !internal.has(k));
    if (bad.length) errors.answers = [`Only admin-only fields can be edited: ${bad.join(', ')}`];
    answers = { ...((s.answers ?? {}) as Record<string, unknown>), ...change.answers };
  }
  if (Object.keys(errors).length) throw ApiError.validationError(errors);

  const data: Prisma.FormSubmissionUpdateInput = {};
  const events: PipelineEvent[] = [];
  if (change.status !== undefined && change.status !== s.status) {
    data.status = change.status;
    events.push({ type: 'status_changed', data: { from: s.status, to: change.status } });
  }
  if (change.disposition !== undefined && change.disposition !== s.disposition) {
    data.disposition = change.disposition;
    events.push({ type: 'disposition_set', data: { from: s.disposition, to: change.disposition } });
  }
  if (change.assignee !== undefined && change.assignee !== s.assignee) {
    data.assignee = change.assignee;
    events.push({ type: 'assigned', data: { from: s.assignee, to: change.assignee } });
  }
  if (change.tags) {
    const tags = [...new Set(change.tags)];
    const added = tags.filter((t) => !s.tags.includes(t));
    const removed = s.tags.filter((t) => !tags.includes(t));
    if (added.length || removed.length) {
      data.tags = tags;
      events.push({ type: 'tagged', data: { added, removed } });
    }
  }
  if (change.due_at !== undefined && (change.due_at?.getTime() ?? null) !== (s.dueAt?.getTime() ?? null)) {
    data.dueAt = change.due_at;
    events.push({ type: 'due_set', data: { from: s.dueAt?.toISOString() ?? null, to: change.due_at?.toISOString() ?? null } });
  }
  if (change.spam !== undefined && change.spam !== s.spam) {
    data.spam = change.spam;
    events.push({ type: change.spam ? 'marked_spam' : 'marked_not_spam', data: {} });
  }
  if (change.starred !== undefined && change.starred !== s.starred) data.starred = change.starred;
  if (change.read !== undefined && change.read !== s.read) data.read = change.read;
  if (answers) {
    data.answers = answers as Prisma.InputJsonValue;
    events.push({ type: 'answers_edited', data: { fields: Object.keys(change.answers!) } });
  }
  return { data, events };
}

export async function updateSubmission(organizationId: string, id: string, body: unknown, actor: string) {
  const s = await getSubmissionOrThrow(organizationId, id);
  const { data, events } = await planChange(s, parseChange(body));
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.formSubmission.update({ where: { id }, data });
    for (const e of events) await tx.formSubmissionEvent.create({ data: { submissionId: id, type: e.type, actor, data: e.data as Prisma.InputJsonValue } });
    return u;
  });
  await emitChange(organizationId, updated, events, actor);
  return formatSubmission(updated);
}

export async function bulkUpdate(organizationId: string, formId: string, body: unknown, actor: string) {
  await getFormOrThrow(organizationId, formId);
  const b = z
    .object({ ids: z.array(z.string().min(1)).min(1).max(500), set: changeSchema.omit({ answers: true }) })
    .strict()
    .safeParse(body ?? {});
  if (!b.success) {
    const errors: Record<string, string[]> = {};
    for (const i of b.error.issues) (errors[i.path.join('.') || 'body'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  const rows = await prisma.formSubmission.findMany({ where: { id: { in: b.data.ids }, formId, organizationId } });
  let updated = 0;
  for (const s of rows) {
    const { data, events } = await planChange(s, b.data.set);
    if (!Object.keys(data).length) continue;
    const u = await prisma.$transaction(async (tx) => {
      const x = await tx.formSubmission.update({ where: { id: s.id }, data });
      for (const e of events) await tx.formSubmissionEvent.create({ data: { submissionId: s.id, type: e.type, actor, data: e.data as Prisma.InputJsonValue } });
      return x;
    });
    updated++;
    await emitChange(organizationId, u, events, actor);
  }
  return { updated };
}

const MENTION = /@([^\s@]+@[^\s@]+\.[a-z]{2,})/gi;

export async function addNote(organizationId: string, id: string, body: unknown, actor: string) {
  const s = await getSubmissionOrThrow(organizationId, id);
  const b = z.object({ body: z.string().trim().min(1).max(10_000) }).strict().safeParse(body ?? {});
  if (!b.success) throw ApiError.validationError({ body: ['A note needs a body (up to 10,000 characters)'] });
  const mentions = [...new Set([...b.data.body.matchAll(MENTION)].map((m) => m[1]!.toLowerCase().replace(/[.,;:!?)]+$/, '')))].slice(0, 20);
  const event = await prisma.formSubmissionEvent.create({ data: { submissionId: id, type: 'note', actor, data: { body: b.data.body, mentions } } });
  await emitTimelineWebhooks(organizationId, await formRefOf(s), s, [{ type: 'note', data: { mentions } }], actor);
  const env = runnerIo.env();
  if (mentions.length && env.resendApiKey && env.from) {
    const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true } });
    const link = formEntryLink({ base: adminBaseUrl(), environmentId: org?.externalId, formId: s.formId, submissionId: id });
    await sendEmail(
      {
        apiKey: env.resendApiKey,
        from: env.from,
        to: mentions,
        subject: `${actor} mentioned you on a ${s.form} response`,
        text: [b.data.body, ...(link ? ['', link] : [])].join('\n'),
      },
      runnerIo.fetch
    ).catch(async (e) => {
      await recordEvent(id, { type: 'email_failed', data: { to: mentions, error: String(e instanceof Error ? e.message : e).slice(0, 500) } }, actor);
    });
  }
  return formatEvent(event);
}

export async function listEvents(organizationId: string, id: string) {
  await getSubmissionOrThrow(organizationId, id);
  const events = await prisma.formSubmissionEvent.findMany({ where: { submissionId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  return { data: events.map(formatEvent), meta: { count: events.length } };
}

// =============================================================================
// Pipeline actions
// =============================================================================

/** Decide a review (spec 068): see review.service.ts for who may and what they may choose. */
export async function reviewSubmission(organizationId: string, id: string, body: unknown, decider: Decider) {
  return formatSubmission(await decideReview(organizationId, id, body, decider));
}

async function loadForPipeline(organizationId: string, id: string) {
  const s = await getSubmissionOrThrow(organizationId, id);
  if (!s.formId) throw ApiError.conflict('Plain contact submissions have no pipeline');
  const form = await prisma.form.findUniqueOrThrow({ where: { id: s.formId }, include: { organization: { select: { settings: true, externalId: true } } } });
  return { s, form, steps: stepsFor(form, form.organization.settings) };
}

export async function rerunSubmission(organizationId: string, id: string, body: unknown, actor: string, decider?: Decider) {
  const first = await loadForPipeline(organizationId, id);
  const from = (body as { from_step?: unknown } | null)?.from_step;
  if (from !== undefined && (typeof from !== 'string' || !first.steps.some((x) => x.id === from))) {
    throw ApiError.validationError({ from_step: [`Not a step of this pipeline: ${String(from)}`] });
  }
  return withPipelineLock(id, async () => {
    // Read holding the lease: a decision may just have been recorded
    const { s, steps } = await loadForPipeline(organizationId, id);
    const before = (s.pipeline ?? {}) as { status?: string; waiting?: string; outputs?: unknown; reviews?: unknown; rounds?: unknown; history?: unknown[] };
    const partWay = typeof from === 'string' && from !== steps[0]?.id;
    // Spec 068: a rerun can take a response past a review without anyone deciding it (dropping a review that
    // waits, or starting after one). That is for the environment's Admins, not for every Editor.
    const waitingOnPeople = before.status === 'paused' && (before.waiting === 'review' || before.waiting === 'changes');
    if (decider && (waitingOnPeople || (partWay && steps.some((x) => x.type === 'review')))) {
      assertEnvironmentAdmin(decider, waitingOnPeople ? 'Running the pipeline again while a review waits' : 'Running a pipeline that has a review step from part way');
    }
    await recordEvent(s.id, { type: 'rerun', data: { from_step: from ?? steps[0]?.id ?? null } }, actor);
    // A rerun starts fresh: a pending review or delay is dropped. Started part way, it keeps what earlier steps
    // captured and decided, since those steps do not run again (spec 066); from the top, they produce it anew.
    // How often each review step has sent the response back is always kept: a rerun is not a way round the limit.
    const kept = {
      ...(partWay && before.outputs !== undefined && { outputs: before.outputs }),
      ...(partWay && before.reviews !== undefined && { reviews: before.reviews }),
      ...(before.rounds !== undefined && { rounds: before.rounds }),
    };
    // A link that was sent to the respondent for changes stays until it runs out: used now, it says that the
    // response is not waiting for changes any more (public.service.ts), which a link that is gone could not.
    await prisma.formSubmission.update({ where: { id }, data: { pipeline: { status: 'running', current: null, history: before.history ?? [], ...kept } as Prisma.InputJsonValue } });
    await runPipelineNow(id, typeof from === 'string' ? { from } : {});
    return formatSubmission(await getSubmissionOrThrow(organizationId, id));
  });
}

/** Send the notify steps again (conditions still apply); nothing else runs. */
export async function resendNotifications(organizationId: string, id: string, actor: string) {
  const { s, form, steps } = await loadForPipeline(organizationId, id);
  const notify = steps.filter((x) => x.type === 'notify').map(({ next: _next, ...rest }) => rest as PipelineStep);
  const def = await definitionOf(form.id, s.version);
  const result = await executePipeline(notify, def, workItemOf(s, form.name), liveDeps(form, form.organization.settings));
  await prisma.$transaction([
    ...(result.events.some((e) => e.type === 'email_sent') ? [prisma.formSubmission.update({ where: { id }, data: { notifiedAt: new Date() } })] : []),
    recordEvent(id, { type: 'notifications_resent', data: { steps: notify.map((x) => x.id) } }, actor),
    ...result.events.map((e) => recordEvent(id, e, actor)),
  ]);
  return { sent: result.events.filter((e) => e.type === 'email_sent').length, failed: result.events.filter((e) => e.type === 'email_failed').length };
}

/** Spec 066: the variables each step of the saved pipeline may use. */
export async function formPipelineVariables(organizationId: string, formId: string) {
  const form = await getFormOrThrow(organizationId, formId);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true } });
  const def = form.definition as unknown as FormDefinition;
  const steps = stepsFor(form, org.settings);
  return { steps: steps.map((s) => ({ id: s.id, name: s.name ?? null, type: s.type })), variables: pipelineVariables(steps, def) };
}

/** A dry run of the pipeline (saved, or the steps given) for a sample entry: nothing is sent or saved. */
export async function testPipeline(organizationId: string, formId: string, body: unknown) {
  const form = await getFormOrThrow(organizationId, formId);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { settings: true, externalId: true } });
  const b = z
    .object({
      answers: z.record(z.string(), z.unknown()).default({}),
      hidden: z.record(z.string(), z.string()).optional(),
      meta: z.record(z.string(), z.string()).optional(),
      steps: z.array(z.record(z.string(), z.unknown())).max(50).optional(),
      decision: z.enum(['approve', 'reject']).optional(),
      /** Spec 068: the outcome each review step ends with, by step id (`approve`, `reject`, `request_changes` or one of the step's own) */
      decisions: z.record(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/i), z.string().regex(/^[a-z][a-z0-9_]{0,39}$/i)).optional(),
      /** Spec 066: what steps that capture values "received", by step id, so later steps can be tried */
      sample_outputs: z
        .record(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/i), z.record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/i), z.union([z.string().max(2048), z.number(), z.boolean()])))
        .optional(),
    })
    .strict()
    .safeParse(body ?? {});
  if (!b.success) throw ApiError.validationError({ body: b.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
  const def = form.definition as unknown as FormDefinition;
  const steps = (b.data.steps as unknown as PipelineStep[] | undefined) ?? stepsFor(form, org.settings);
  const errors = validatePipeline(steps, def);
  const hidden = b.data.hidden ?? {};
  const answers = cleanAnswers(def, b.data.answers, hidden);
  const deps: PipelineDeps = {
    ...liveDeps({ ...form, organization: org }, org.settings),
    dryRun: true,
    ...(b.data.sample_outputs && { sampleOutputs: b.data.sample_outputs }),
    sendEmail: async () => {},
    postWebhook: async () => ({ status: 200 }),
    roundRobinIndex: async () => 0,
  };
  const wf = workflowOf(settingsOf(form.settings));
  const result = errors.length
    ? null
    : await executePipeline(
        steps,
        def,
        {
          id: 'test',
          formId: form.id,
          formName: form.name,
          answers,
          hidden,
          score: scoreOf(def, b.data.answers, hidden),
          meta: b.data.meta ?? {},
          status: wf.statuses[0] ?? 'new',
          disposition: null,
          assignee: wf.default_assignee,
          tags: [],
          dueAt: null,
          respondentEmail: respondentEmail(def, answers),
        },
        deps,
        { ...(b.data.decision && { decision: { decision: b.data.decision, actor: 'reviewer@example.com' } }), ...(b.data.decisions && { decisions: b.data.decisions }) }
      );
  return {
    valid: errors.length === 0,
    errors,
    path: result?.path ?? [],
    events: result?.events ?? [],
    /** Spec 066: what every template of each step resolved to (credential headers hidden) */
    resolved: result?.resolved ?? [],
    /** Spec 066: the variables each step may use (for `steps` that are not saved yet, too) */
    variables: errors.length && !Array.isArray(steps) ? {} : pipelineVariables(steps, def),
    result: result
      ? {
          pipeline: result.state.status,
          status: result.item.status,
          disposition: result.item.disposition,
          assignee: result.item.assignee,
          tags: result.item.tags,
          due_at: result.item.dueAt?.toISOString() ?? null,
          score: result.item.score,
        }
      : null,
  };
}

// =============================================================================
// Report and exports
// =============================================================================

export async function formReport(organizationId: string, formId: string, query: unknown) {
  const form = await getFormOrThrow(organizationId, formId);
  const q = (query ?? {}) as { from?: string; to?: string };
  const to = q.to && !Number.isNaN(Date.parse(q.to)) ? new Date(q.to) : new Date();
  const from = q.from && !Number.isNaN(Date.parse(q.from)) ? new Date(q.from) : new Date(to.getTime() - 29 * 86_400_000);
  if (from > to) throw ApiError.validationError({ from: ['Must be before "to"'] });
  const [rows, stats] = await Promise.all([
    prisma.formSubmission.findMany({
      where: { formId, createdAt: { gte: from, lte: to } },
      select: { createdAt: true, status: true, disposition: true, spam: true, partial: true, answers: true },
    }),
    prisma.formStat.findMany({ where: { formId, day: { gte: new Date(from.toISOString().slice(0, 10)), lte: to } } }),
  ]);
  const def = form.definition as unknown as FormDefinition;
  return buildReport(def, rows, stats, { from, to });
}

const EXPORT_LIMIT = 10_000;

/** The answers with every file answer's `url` left out (it keeps id, name, type, size and its marks). */
export function withoutFileAddresses(answers: unknown): unknown {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return answers;
  const files = new Set(fileAnswers(answers).map((f) => f.field));
  return Object.fromEntries(Object.entries(answers as Record<string, unknown>).map(([k, v]) => (files.has(k) ? [k, Object.fromEntries(Object.entries(v as object).filter(([p]) => p !== 'url'))] : [k, v])));
}

export async function exportSubmissions(organizationId: string, formId: string, query: unknown, format: 'csv' | 'json') {
  const form = await getFormOrThrow(organizationId, formId);
  const q = parseListQuery(query);
  const rows = await prisma.formSubmission.findMany({ where: await whereFor(formId, q), orderBy: orderFor(q.sort), take: EXPORT_LIMIT });
  // Spec 082: an export is for people, and people are not given a file's storage address: the file is named
  if (format === 'json') return { filename: `${form.key}-submissions.json`, body: { data: rows.map((r) => ({ ...formatSubmission(r), answers: withoutFileAddresses(r.answers) })), meta: { count: rows.length } } };
  const def = form.definition as unknown as FormDefinition;
  return { filename: `${form.key}-submissions.csv`, body: toCsv(def, rows) };
}

