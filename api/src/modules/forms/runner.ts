/**
 * Runs a submission's processing pipeline against the database (spec 053): builds the work item, executes the
 * steps with real email (Resend) and HTTP, and saves the changes, the execution state and the timeline.
 * In queue mode, runs, failed-step retries and delays go through BullMQ; otherwise they run inline.
 */
import { askAdminAboutReviewers, sendBackToRespondent } from './changes.js';
import { formsTokenSecret } from './tokens.js';
import { hookStepCaller } from './hooks.js';
import { adminBaseUrl, formEntryLink } from './admin-links.js';
import type { Prisma } from '@prisma/client';
import { CAPTURE_MAX_BYTES, type FormDefinition } from '@loomwork-cms/forms';
import { prisma } from '../../shared/database/client.js';
import { sendEmail } from './resend.js';
import { formsEnv, type FormsEnv } from './forms.service.js';
import { settingsOf, workflowOf } from './settings.js';
import { renderText } from './merge.js';
import {
  effectivePipeline,
  executePipeline,
  type PipelineDeps,
  type PipelineEvent,
  type PipelineState,
  type PipelineStep,
  type ReviewDecision,
  type RunResult,
  type WorkItem,
} from './pipeline.js';
import { PIPELINE_ACTOR } from './actor.js';
import { emitTimelineWebhooks } from './form-events.js';
import { addFormsJob, formsPipelineMode, STEP_RETRY_ATTEMPTS } from '../../jobs/forms/forms.queue.js';
import { outboundRequest } from '../../shared/net/index.js';
import { checkWebhookDestination } from '../../shared/net/webhook-policy.js';
import { tryPipelineLock } from './lock.js';

export { PIPELINE_ACTOR };

/** Test hooks: replace fetch and sleep (never send real email or HTTP from tests). */
export const runnerIo: { fetch: typeof fetch; sleep: (ms: number) => Promise<void>; env: () => FormsEnv } = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  env: () => formsEnv(),
};

interface OrgSettings {
  site?: { name?: string | null };
  forms?: { notify_to?: string | null };
}

type LoadedSubmission = NonNullable<Awaited<ReturnType<typeof load>>>;

async function load(submissionId: string) {
  return prisma.formSubmission.findUnique({
    where: { id: submissionId },
    include: { formRef: { include: { organization: { select: { name: true, settings: true, externalId: true } } } } },
  });
}

async function definitionFor(sub: LoadedSubmission): Promise<FormDefinition> {
  const form = sub.formRef!;
  if (sub.version) {
    const v = await prisma.formVersion.findUnique({ where: { formId_version: { formId: form.id, version: sub.version } } });
    if (v) return v.definition as unknown as FormDefinition;
  }
  return form.definition as unknown as FormDefinition;
}

export function workItemOf(sub: {
  id: string;
  form: string;
  createdAt: Date;
  formId: string | null;
  answers: unknown;
  hidden: unknown;
  meta: unknown;
  score: number | null;
  status: string;
  disposition: string | null;
  assignee: string | null;
  tags: string[];
  dueAt: Date | null;
  email: string | null;
}, formName: string): WorkItem {
  const meta = (sub.meta ?? {}) as Record<string, unknown>;
  return {
    id: sub.id,
    formId: sub.formId ?? '',
    formName,
    formKey: sub.form,
    createdAt: sub.createdAt.toISOString(),
    answers: (sub.answers ?? {}) as Record<string, unknown>,
    hidden: (sub.hidden ?? {}) as Record<string, string>,
    score: sub.score ?? 0,
    meta: Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)])),
    status: sub.status,
    disposition: sub.disposition,
    assignee: sub.assignee,
    tags: sub.tags,
    dueAt: sub.dueAt,
    respondentEmail: sub.email,
  };
}

export function stepsFor(form: { settings: unknown }, orgSettings: unknown, env: FormsEnv = runnerIo.env()): PipelineStep[] {
  const org = (orgSettings ?? {}) as OrgSettings;
  return effectivePipeline(settingsOf(form.settings), org.forms?.notify_to || env.notifyTo);
}

/** Real dependencies: Resend for email, fetch for webhooks. */
export function liveDeps(
  form: { id: string; settings: unknown; organizationId?: string; organization?: { externalId?: string | null } | null },
  orgSettings: unknown,
  env: FormsEnv = runnerIo.env(),
  /** The response the pipeline runs for (spec 068: sending it back to its respondent) */
  submission?: { id: string; email: string | null; pageUrl: string | null; answers: unknown; hidden: unknown }
): PipelineDeps {
  const org = (orgSettings ?? {}) as OrgSettings;
  const settings = settingsOf(form.settings);
  const defaultTo = settings.notify?.to?.length ? settings.notify.to : org.forms?.notify_to ? [org.forms.notify_to] : env.notifyTo ? [env.notifyTo] : [];
  return {
    now: () => new Date(),
    defaultTo,
    statuses: workflowOf(settings).statuses,
    sendEmail: async (m) => {
      if (!env.resendApiKey || !env.from) throw new Error('Email is not configured (RESEND_API_KEY and FORMS_FROM)');
      await sendEmail(
        {
          apiKey: env.resendApiKey,
          from: env.from,
          to: m.to,
          ...(m.cc?.length && { cc: m.cc }),
          ...(m.replyTo && { replyTo: m.replyTo }),
          subject: m.subject,
          text: m.text,
        },
        runnerIo.fetch
      );
    },
    postWebhook: async (url, body, headers) => {
      // SSRF guard (forms.md M5): same outbound helper as media-from-URL and webhook delivery.
      // Outside production the helper uses fetch (runnerIo.fetch so tests can stub it).
      checkWebhookDestination(url);
      const res = await outboundRequest(url, {
        method: 'POST',
        headers,
        body,
        timeoutMs: 15_000,
        // One byte past the capture limit, so "too large" can be told from "exactly the limit" (spec 066).
        // Nothing of the response is kept unless the step captures values from it.
        maxResponseBytes: CAPTURE_MAX_BYTES + 1,
        onOversize: 'truncate',
        maxRedirects: 0,
        fetch: runnerIo.fetch,
      });
      return { status: res.status, body: res.body.toString('utf8') };
    },
    sleep: (ms) => runnerIo.sleep(ms),
    // Spec 067: a `hook` step asks one of this environment's gates or code hooks
    ...(form.organizationId && { callHook: hookStepCaller(form.organizationId) }),
    roundRobinIndex: async () =>
      prisma.formSubmissionEvent.count({ where: { type: 'assigned', actor: PIPELINE_ACTOR, submission: { formId: form.id } } }),
    reviewLink: (id, action) => {
      const link = formEntryLink({ base: adminBaseUrl(), environmentId: form.organization?.externalId, formId: form.id, submissionId: id });
      // Spec 068: an action link preselects an outcome. Its token carries intent only.
      return link && action ? `${link}?decide=${encodeURIComponent(action.decide)}&t=${encodeURIComponent(action.t)}` : link;
    },
    ...(tokenSecretOrUndefined() && { tokenSecret: tokenSecretOrUndefined()! }),
    ...(form.organization?.externalId && { checkReviewers: (emails: string[]) => askAdminAboutReviewers(form.organization!.externalId!, emails) }),
    ...(form.organizationId && submission && {
      heldMailAllowed: async () =>
        (await prisma.formSubmissionEvent.count({
          where: { type: 'review_held', createdAt: { gt: new Date(Date.now() - 3_600_000) }, data: { path: ['mailed'], equals: true }, submission: { formId: form.id } },
        })) === 0,
      requestChanges: (input: { step: string; comment: string; by: string; days: number }) => sendBackToRespondent(form.organizationId!, { id: form.id, name: (form as { name?: string }).name ?? 'the form' }, submission, input, env),
    }),
  };
}

function tokenSecretOrUndefined(): string | undefined {
  try {
    return formsTokenSecret();
  } catch {
    return undefined;
  }
}

/** Save the result of a run: workflow fields, state and timeline. */
async function persist(sub: LoadedSubmission, result: RunResult, actor = PIPELINE_ACTOR) {
  const { item, state, events } = result;
  const notified = events.some((e) => e.type === 'email_sent' && !e.data.dry_run);
  const emailError = [...events].reverse().find((e) => e.type === 'email_failed');
  await prisma.$transaction([
    prisma.formSubmission.update({
      where: { id: sub.id },
      data: {
        status: item.status,
        disposition: item.disposition,
        assignee: item.assignee,
        tags: item.tags,
        dueAt: item.dueAt,
        pipeline: state as unknown as Prisma.InputJsonValue,
        ...(notified && !sub.notifiedAt && { notifiedAt: new Date() }),
        ...(emailError && { notifyError: String(emailError.data.error ?? '').slice(0, 500) }),
      },
    }),
    ...events.map((e) => recordEvent(sub.id, e, actor)),
  ]);
  const form = sub.formRef!;
  const fresh = await prisma.formSubmission.findUnique({ where: { id: sub.id } });
  if (fresh) await emitTimelineWebhooks(form.organizationId, form, fresh, events.filter((e) => !e.data.dry_run), actor);
}

export function recordEvent(submissionId: string, e: PipelineEvent, actor: string) {
  return prisma.formSubmissionEvent.create({
    data: { submissionId, type: e.type, actor, data: e.data as Prisma.InputJsonValue },
  });
}

/** Queue mode: schedule what the run left for later (a delay, failed steps). */
async function scheduleFollowUps(submissionId: string, result: RunResult) {
  if (formsPipelineMode() !== 'queue') return;
  if (result.state.status === 'paused' && result.state.waiting === 'delay' && result.state.resume_at && result.state.current) {
    const delay = Math.max(0, new Date(result.state.resume_at).getTime() - Date.now());
    await addFormsJob('forms-run', { kind: 'run', submissionId, from: result.state.current }, { delay, jobId: `delay-${submissionId}-${result.state.resume_at}` });
  }
  for (const step of result.failed) {
    await addFormsJob('forms-retry-step', { kind: 'retry-step', submissionId, step, attempt: 1 }, { delay: 60_000 });
  }
}

export interface RunNowOptions {
  from?: string;
  decision?: ReviewDecision;
}

/** Run (or continue) the pipeline now, in this process. */
export async function runPipelineNow(submissionId: string, options: RunNowOptions = {}): Promise<RunResult | null> {
  const sub = await load(submissionId);
  if (!sub?.formRef || sub.spam || sub.partial) return null;
  const form = sub.formRef;
  const def = await definitionFor(sub);
  const steps = stepsFor(form, form.organization.settings);
  const state = (sub.pipeline ?? {}) as unknown as PipelineState;
  const result = await executePipeline(steps, def, workItemOf(sub, form.name), liveDeps(form, form.organization.settings, undefined, sub), {
    ...(options.from !== undefined && { from: options.from }),
    ...(options.decision && { decision: options.decision, state }),
    ...(!options.decision && state.history && { state }),
  });
  await persist(sub, result);
  await scheduleFollowUps(sub.id, result);
  return result;
}

/** Start the pipeline for a new submission: through the queue when available, else inline. */
export async function startPipeline(submissionId: string): Promise<void> {
  if (formsPipelineMode() === 'queue' && (await addFormsJob('forms-run', { kind: 'run', submissionId }))) {
    await prisma.formSubmission.update({ where: { id: submissionId }, data: { pipeline: { status: 'queued', current: null, history: [] } } });
    return;
  }
  await runPipelineNow(submissionId);
}

/** Queue retry of one failed step; schedules the next attempt while it keeps failing. */
export async function retryStepNow(submissionId: string, step: string, attempt: number): Promise<RunResult | null> {
  // The state is read and written back: not while a decision or another run has it (spec 068)
  const got = await tryPipelineLock(submissionId, () => retryStepLocked(submissionId, step, attempt));
  if (got.ran) return got.value;
  if (formsPipelineMode() === 'queue') await addFormsJob('forms-retry-step', { kind: 'retry-step', submissionId, step, attempt }, { delay: 30_000 });
  return null;
}

async function retryStepLocked(submissionId: string, step: string, attempt: number): Promise<RunResult | null> {
  const sub = await load(submissionId);
  if (!sub?.formRef) return null;
  const form = sub.formRef;
  const def = await definitionFor(sub);
  const steps = stepsFor(form, form.organization.settings);
  const state = (sub.pipeline ?? {}) as unknown as PipelineState;
  const result = await executePipeline(steps, def, workItemOf(sub, form.name), liveDeps(form, form.organization.settings), { from: step, only: step, state });
  // A single-step run must not change where the pipeline is
  // The retried step may have captured values: they belong to the state that goes on (spec 066)
  result.state = { ...state, history: result.state.history, ...(result.state.outputs && { outputs: result.state.outputs }), ...(result.state.reviews && { reviews: result.state.reviews }) };
  await persist(sub, result);
  if (result.failed.length && attempt < STEP_RETRY_ATTEMPTS && formsPipelineMode() === 'queue') {
    await addFormsJob('forms-retry-step', { kind: 'retry-step', submissionId, step, attempt: attempt + 1 }, { delay: 60_000 * 2 ** attempt });
  }
  return result;
}

/** Resume due delays and send review reminders. Called every minute by the worker (or the API in inline mode). */
/** Delete expired save-and-continue drafts (L12): always, even when submission retention is off. */
export async function purgeExpiredDrafts(now = new Date()): Promise<number> {
  const result = await prisma.formDraft.deleteMany({ where: { expiresAt: { lt: now } } });
  return result.count;
}

export async function sweepPipelines(now: Date): Promise<{ resumed: number; reminded: number; drafts: number }> {
  const drafts = await purgeExpiredDrafts(now);
  const waiting = await prisma.$queryRaw<Array<{ id: string; state: string | null; resume_at: string | null }>>`
    SELECT id, pipeline->>'waiting' AS state, pipeline->>'resume_at' AS resume_at
    FROM "FormSubmission"
    WHERE "formId" IS NOT NULL AND pipeline->>'status' = 'paused'
    LIMIT 500`;
  let resumed = 0;
  let reminded = 0;
  for (const w of waiting) {
    if (w.state === 'delay' && w.resume_at && new Date(w.resume_at) <= now) {
      if (await resumeDelayNow(w.id, undefined, now)) resumed++;
    } else if (w.state === 'review') {
      const got = await tryPipelineLock(w.id, () => remindReviewers(w.id, now));
      if (got.ran && got.value) reminded++;
    } else if (w.state === 'changes') {
      await tryPipelineLock(w.id, () => expireChanges(w.id, now));
    }
  }
  return { resumed, reminded, drafts };
}

/**
 * Continue a response whose delay is over. Only when it still waits at that delay (and, for a queued job, at
 * the step the job was made for): the sweep and a delayed job both come here, and a response that was rerun
 * since must not be carried on from where it used to be. False when there was nothing to do, or it is busy.
 */
export async function resumeDelayNow(submissionId: string, from?: string, now = new Date()): Promise<boolean> {
  const got = await tryPipelineLock(submissionId, async () => {
    const sub = await load(submissionId);
    const state = (sub?.pipeline ?? {}) as unknown as PipelineState;
    if (!sub || state.status !== 'paused' || state.waiting !== 'delay' || !state.current) return false;
    if (from !== undefined && state.current !== from) return false;
    if (!state.resume_at || new Date(state.resume_at) > now) return false;
    await runPipelineNow(sub.id, { from: state.current });
    return true;
  });
  return got.ran && got.value;
}

/**
 * A response that was sent back and never came in again: when its link has run out, it returns to the review
 * step that asked (a new round for the reviewers), so that it does not wait for ever.
 */
async function expireChanges(submissionId: string, now: Date): Promise<boolean> {
  const sub = await load(submissionId);
  const state = (sub?.pipeline ?? {}) as unknown as PipelineState;
  const changes = state.changes;
  if (!sub || state.status !== 'paused' || state.waiting !== 'changes' || !changes?.expires_at || new Date(changes.expires_at) > now) return false;
  await recordEvent(submissionId, { type: 'changes_expired', data: { step: changes.step, round: changes.round } }, PIPELINE_ACTOR);
  await runPipelineNow(submissionId, { from: changes.step });
  return true;
}

/** Called holding the response's lease (see sweepPipelines) */
async function remindReviewers(submissionId: string, now: Date): Promise<boolean> {
  const sub = await load(submissionId);
  const state = (sub?.pipeline ?? {}) as unknown as PipelineState;
  const review = state.review;
  if (!sub?.formRef || !review?.reminder_hours) return false;
  const last = new Date(review.reminded_at ?? review.requested_at);
  if (now.getTime() - last.getTime() < review.reminder_hours * 3_600_000) return false;
  const form = sub.formRef;
  const deps = liveDeps(form, form.organization.settings);
  const def = await definitionFor(sub);
  const link = deps.reviewLink?.(sub.id);
  const decided = new Set((review.decisions ?? []).map((d) => d.by.toLowerCase()));
  const waitingFor = review.reviewers.filter((r) => !decided.has(r.toLowerCase()));
  if (state.waiting !== 'review' || waitingFor.length === 0) return false;
  let event: PipelineEvent;
  try {
    // Spec 068: only those who have not decided yet (in a chain, some already have), one email each
    for (const to of waitingFor) {
      await deps.sendEmail({
        to: [to],
        subject: renderText('[{form_name}] Reminder: a response is waiting for your review', def, { answers: (sub.answers ?? {}) as Record<string, unknown>, formName: form.name }, true),
        text: ['A response is still waiting for your review.', ...(link ? ['', link] : [])].join('\n'),
      });
    }
    event = { type: 'review_reminder', data: { step: review.step, to: waitingFor } };
  } catch (e) {
    event = { type: 'email_failed', data: { step: review.step, to: waitingFor, error: (e instanceof Error ? e.message : String(e)).slice(0, 500) } };
  }
  await prisma.$transaction([
    prisma.formSubmission.update({
      where: { id: sub.id },
      data: { pipeline: { ...state, review: { ...review, reminded_at: now.toISOString() } } as unknown as Prisma.InputJsonValue },
    }),
    recordEvent(sub.id, event, PIPELINE_ACTOR),
  ]);
  return true;
}

/** Inline mode: run the sweep on a timer in the API process. */
export function startInlineSweep(intervalMs = 60_000): NodeJS.Timeout | null {
  if (formsPipelineMode() !== 'inline') return null;
  const t = setInterval(() => {
    sweepPipelines(new Date()).catch(() => {});
  }, intervalMs);
  t.unref();
  return t;
}
