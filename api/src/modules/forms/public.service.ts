/**
 * Forms (spec 053), public side: the published form for sites, funnel events, submissions (validated with the
 * engine against the published version), and save and continue / partial entries.
 */
import { afterSubmissionCreate, beforeSubmissionCreate, refusalForVisitor } from './hooks.js';
import { HookRefusedError } from '../../shared/hooks/runner.js';
import type { Form, Prisma } from '@prisma/client';
import {
  endingFor,
  HIDDEN_MAX,
  score,
  validateAnswers,
  validatePartialAnswers,
  type Answers,
  type FormDefinition,
} from '@loomwork-cms/forms';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { closedState, publicSettings, settingsOf, turnstileEnabled } from './settings.js';
import { answerText, publicDefinition, respondentEmail, respondentName } from './definition.js';
import { hashResumeToken, newResumeToken, signStartedToken, verifyStartedToken, formsTokenSecret } from './tokens.js';
import { spamReason } from './spam.js';
import { renderEnding, type AnsweredEnding } from './merge.js';
import { resolveEndingPage } from './ending-page.js';
import { startPipeline, recordEvent, runnerIo, runPipelineNow } from './runner.js';
import type { PipelineState } from './pipeline.js';
import { sendEmail } from './resend.js';
import { checkFileAnswers, checkFileAnswerShapes } from './uploads.js';
import { emitFormWebhook } from './form-events.js';
import { RESPONDENT_ACTOR } from './actor.js';
import { assertStorable, isHttpUrl, sameOrigin } from './sanitize.js';
import { testAuthorPattern } from './pattern.js';
import { assertAutoreplyRecipient } from './autoreply-limit.js';
import { withPipelineLock } from './lock.js';

export const DRAFT_DAYS = 30;

const closedError = (message = 'This form is closed.') => new ApiError({ status: 409, code: 'FORM_CLOSED', message });

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((u) => isHttpUrl(u), { message: 'Must be an http(s) URL' });

const answersSchema = z
  .object({
    answers: z.record(z.string().max(40), z.unknown()).refine((a) => Object.keys(a).length <= 200, { message: 'Too many answers' }),
    hidden: z.record(z.string().max(40), z.string().max(HIDDEN_MAX)).optional(),
    page_url: httpUrl.optional(),
    referrer: z.string().trim().max(2000).optional(),
    started_token: z.string().max(200).optional(),
    turnstile_token: z.string().max(4096).optional(),
    website: z.string().max(2000).optional(),
    resume_token: z.string().max(200).optional(),
  })
  .refine((b) => JSON.stringify(b.answers).length <= 200_000, { message: 'Answers are too large', path: ['answers'] });

export type AnswersBody = z.infer<typeof answersSchema>;

/** The published, current form for a key, or null. */
export async function findPublishedForm(organizationId: string, key: string) {
  const form = await prisma.form.findUnique({ where: { organizationId_key: { organizationId, key } } });
  if (!form || form.publishedVersion === null) return null;
  const version = await prisma.formVersion.findUnique({ where: { formId_version: { formId: form.id, version: form.publishedVersion } } });
  if (!version) return null;
  return { form, definition: version.definition as unknown as FormDefinition, version: version.version };
}

const turnstileConfigured = () => Boolean(process.env.TURNSTILE_SECRET_KEY);

export async function getPublicForm(organizationId: string, key: string, now = new Date()) {
  const found = await findPublishedForm(organizationId, key);
  if (!found) throw ApiError.notFound('Form', key);
  const { form, definition } = found;
  return {
    data: {
      key: form.key,
      name: form.name,
      definition: publicDefinition(definition),
      settings: publicSettings(form, { turnstileConfigured: turnstileConfigured() }, now),
      started_token: signStartedToken(form.id, now.getTime(), formsTokenSecret()),
    },
  };
}

const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

async function bumpStat(formId: string, field: 'views' | 'starts' | 'submissions', now = new Date()) {
  const day = utcDay(now);
  await prisma.formStat.upsert({
    where: { formId_day: { formId, day } },
    create: { formId, day, [field]: 1 },
    update: { [field]: { increment: 1 } },
  });
}

export async function recordFunnelEvent(organizationId: string, key: string, body: unknown) {
  const type = (body as { type?: unknown } | null)?.type;
  if (type !== 'view' && type !== 'start') throw ApiError.validationError({ type: ['Must be "view" or "start"'] });
  const form = await prisma.form.findUnique({ where: { organizationId_key: { organizationId, key } }, select: { id: true, publishedVersion: true } });
  if (!form || form.publishedVersion === null) throw ApiError.notFound('Form', key);
  await bumpStat(form.id, type === 'view' ? 'views' : 'starts');
}

export function isAnswersBody(body: unknown): boolean {
  return Boolean(body && typeof body === 'object' && 'answers' in body);
}

/** A plain contact body (spec 052) mapped onto a builder form: name, email, message and extra fields as answers. */
export function legacyToAnswers(body: Record<string, unknown>): Record<string, unknown> {
  const fields = body.fields && typeof body.fields === 'object' ? (body.fields as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {
    ...fields,
    ...(body.name !== undefined && { name: body.name }),
    ...(body.email !== undefined && { email: body.email }),
    ...(body.message !== undefined && { message: body.message }),
  };
  const pick = (k: string) => (typeof body[k] === 'string' ? { [k]: body[k] } : {});
  return { answers: out, ...pick('page_url'), ...pick('turnstile_token'), ...pick('website'), ...pick('started_token') };
}

/** Only query-sourced hidden fields accept a visitor value; author-fixed ones are ignored here. */
function visitorHidden(definition: FormDefinition, raw: Record<string, string> | undefined): Record<string, string> {
  if (!raw) return {};
  const out: Record<string, string> = {};
  for (const f of definition.fields) {
    if (f.type !== 'hidden' || f.source !== 'query') continue;
    const v = raw[f.key];
    if (typeof v === 'string' && v !== '') out[f.key] = v.slice(0, HIDDEN_MAX);
  }
  return out;
}

/** Re-check author patterns with a timed Node runner (ReDoS defence). */
function patternErrors(def: FormDefinition, answers: Answers): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  for (const f of def.fields) {
    const pattern = f.validation?.pattern;
    if (!pattern || answers[f.key] === undefined) continue;
    const s = String(answers[f.key]);
    if (!testAuthorPattern(pattern, s)) errors[f.key] = ['Please match the requested format'];
  }
  return errors;
}

/** Metadata kept with a submission: page, referrer, UTM values, user agent and time taken. Never the IP. */
function metaFor(body: AnswersBody, hidden: Record<string, string>, ctx: { userAgent?: string | undefined }, startedAt: number | null, now: number) {
  const meta: Record<string, string | number> = {};
  if (body.page_url) meta.page_url = body.page_url;
  if (body.referrer && !hasControlOnly(body.referrer)) meta.referrer = body.referrer.slice(0, 2000);
  if (ctx.userAgent) meta.user_agent = ctx.userAgent.slice(0, 500);
  if (startedAt !== null) meta.duration_seconds = Math.max(0, Math.round((now - startedAt) / 1000));
  let query: URLSearchParams | null = null;
  try {
    query = body.page_url ? new URL(body.page_url).searchParams : null;
  } catch {
    query = null;
  }
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
    const v = hidden[k] ?? query?.get(k) ?? undefined;
    if (v) meta[k] = v.slice(0, 200);
  }
  return meta;
}

function hasControlOnly(s: string): boolean {
  return /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s);
}

export interface SubmitContext {
  ip: string;
  userAgent?: string | undefined;
}

export async function submitAnswers(
  organizationId: string,
  found: NonNullable<Awaited<ReturnType<typeof findPublishedForm>>>,
  rawBody: unknown,
  ctx: SubmitContext,
  now = new Date()
): Promise<{ received: true; ending: AnsweredEnding }> {
  const { form, definition, version } = found;
  const settings = settingsOf(form.settings);
  const parsed = answersSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const errors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (errors[i.path.join('.') || 'body'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  const body = parsed.data;
  assertStorable(body.answers, 'answers');
  if (body.hidden) assertStorable(body.hidden, 'hidden');
  if (body.page_url) assertStorable(body.page_url, 'page_url');
  if (body.referrer) assertStorable(body.referrer, 'referrer');

  const pubDef = publicDefinition(definition);
  const hidden = visitorHidden(definition, body.hidden);

  // Turnstile (when on for this form and configured on the server)
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (secret && turnstileEnabled(settings, true)) {
    const { verifyTurnstile } = await import('./turnstile.js');
    const base = await siteBaseUrl(organizationId);
    let expectedHostname: string | undefined;
    try {
      expectedHostname = base ? new URL(base).hostname : undefined;
    } catch {
      expectedHostname = undefined;
    }
    const turnstileOk = await verifyTurnstile({
      secret,
      token: body.turnstile_token,
      ip: ctx.ip,
      ...(expectedHostname ? { expectedHostname } : {}),
    });
    if (!turnstileOk) {
      throw new ApiError({ status: 403, code: 'TURNSTILE_FAILED', message: 'The spam check did not pass. Please try again.' });
    }
  }

  const data = (answers: Answers, s = 0) => ({ answers, hidden, score: s, formName: form.name });
  // Every path that answers an ending answers it whole, page included, so that none can be told from another.
  // A respondent who is redirected goes nowhere else: no page then.
  const endingOf = async (answers: Answers, s: number): Promise<AnsweredEnding> => {
    const chosen = endingFor(pubDef, answers, hidden);
    const rendered = renderEnding(chosen, pubDef, data(answers, s), settings.confirmation?.redirect_url);
    return { ...rendered, page: rendered.redirect_url ? null : await resolveEndingPage(organizationId, chosen.page) };
  };

  // Honeypot: accepted, never stored or processed
  if (body.website && body.website.trim()) return { received: true, ending: await endingOf({}, 0) };

  const draft = body.resume_token
    ? await prisma.formDraft.findUnique({ where: { tokenHash: hashResumeToken(body.resume_token) } })
    : null;
  const usableDraft = draft && draft.formId === form.id ? draft : null;
  // What the draft belongs to: nothing, a partial entry (it becomes the response), or (spec 068) a response a
  // reviewer sent back. A draft of the last kind is only ever the answer to that request: it never creates a
  // response and never replaces one that is not waiting for it.
  const linked = usableDraft?.submissionId
    ? await prisma.formSubmission.findFirst({ where: { id: usableDraft.submissionId, organizationId, formId: form.id }, select: { id: true, partial: true } })
    : null;
  const partialEntryId = linked?.partial ? linked.id : null;
  const forChanges = linked && !linked.partial ? linked.id : null;
  const resubmitted = forChanges ? await waitingForChanges(organizationId, form.id, forChanges) : null;
  if (forChanges && usableDraft!.expiresAt < now) throw new ApiError({ status: 410, code: 'LINK_EXPIRED', message: 'This link has expired. Ask the person who wrote to you for a new one.' });
  if (forChanges && !resubmitted) throw notWaitingForChanges();

  // Open, scheduled and limits. Not for an answer to a request for changes: that response already exists.
  const closed = closedState(form, now);
  if (closed.closed && !resubmitted) throw closedError(settings.limits?.closed_message ?? undefined);

  // Validate with the engine against the published version (admin-only fields are never accepted from sites)
  const result = validateAnswers(pubDef, body.answers, hidden);
  if (!result.ok) {
    throw ApiError.validationError(Object.fromEntries(Object.entries(result.errors).map(([k, m]) => [k, [m]])));
  }
  let answers = result.answers;
  const rePattern = patternErrors(pubDef, answers);
  if (Object.keys(rePattern).length) throw ApiError.validationError(rePattern);
  const fileErrors = await checkFileAnswers(organizationId, form.id, pubDef, answers);
  if (Object.keys(fileErrors).length) throw ApiError.validationError(fileErrors);
  let total = score(pubDef, body.answers, hidden);
  let email = respondentEmail(pubDef, answers);

  // One response per email: same ending as a success so the visitor learns nothing (L9)
  if (settings.limits?.one_per_email && email && !resubmitted) {
    const dup = await prisma.formSubmission.findFirst({ where: { formId: form.id, email, spam: false, partial: false }, select: { id: true } });
    if (dup) return { received: true, ending: await endingOf(answers, total) };
  }

  // Started token is required for builder forms (L1): missing, forged or expired → spam, normal ending
  const verified = body.started_token ? verifyStartedToken(body.started_token, form.id, formsTokenSecret(), now.getTime()) : null;
  const startedAt: number | null | 'invalid' = body.started_token ? (verified ?? 'invalid') : 'invalid';
  // A resubmission arrives through a link only its respondent has: the timing and content heuristics do not apply
  const spam = resubmitted ? null : spamReason(settings.spam, { email, text: answerText(answers), startedAt, now: now.getTime() });

  // Spec 067: hooks see a response that passed validation and is not spam, before anything is stored. A gate may
  // refuse it (422 with its message); a transform may change the answers, which are then validated again.
  if (!spam) {
    const changed = await beforeSubmissionCreate(organizationId, form, answers, hidden, (candidate) => {
      assertStorable(candidate, 'answers');
      const again = validateAnswers(pubDef, candidate, hidden);
      if (!again.ok) throw new Error('The changed answers are not valid for this form');
      if (Object.keys(patternErrors(pubDef, again.answers)).length || Object.keys(checkFileAnswerShapes(organizationId, form.id, pubDef, again.answers)).length) throw new Error('The changed answers are not valid for this form');
      return again.answers;
    }).catch((error: unknown) => {
      throw error instanceof HookRefusedError ? refusalForVisitor(error) : error;
    });
    if (changed !== answers) {
      // (The revalidation inside the hook run cannot wait for storage: a file a hook put in is checked here)
      const changedFiles = await checkFileAnswers(organizationId, form.id, pubDef, changed);
      if (Object.keys(changedFiles).length) throw ApiError.validationError(changedFiles);
      answers = changed;
      total = score(pubDef, answers, hidden);
      email = respondentEmail(pubDef, answers);
    }
  }

  const ending = endingFor(pubDef, answers, hidden);
  const meta = metaFor(body, hidden, ctx, typeof startedAt === 'number' ? startedAt : null, now.getTime());
  assertStorable(meta, 'meta');
  // Spec 068: a response that a reviewer sent back comes in again. The same response gets the new answers and
  // goes back to the review step that asked; it is not a new response.
  if (resubmitted) {
    // One writer at a time (lock.ts), and the link is used once: two sends of the same form are one resubmission
    await withPipelineLock(resubmitted.id, async () => {
      const waiting = await waitingForChanges(organizationId, form.id, resubmitted.id);
      const claimed = waiting ? await prisma.formDraft.deleteMany({ where: { id: usableDraft!.id } }) : { count: 0 };
      if (!waiting || claimed.count !== 1) throw notWaitingForChanges();
      const { changes } = waiting.pipeline as unknown as PipelineState;
      const emailChanged = (waiting.email ?? null) !== (email ?? null);
      await prisma.$transaction(async (tx) => {
        await tx.formSubmission.update({
          where: { id: waiting.id },
          // The answers were checked against the version that is published now: the response is of that version
          data: { answers: answers as Prisma.InputJsonValue, name: respondentName(pubDef, answers), email, score: total, ending: ending.id, version },
        });
        await tx.formDraft.deleteMany({ where: { submissionId: waiting.id } });
        await tx.formSubmissionEvent.create({ data: { submissionId: waiting.id, type: 'resubmitted', actor: RESPONDENT_ACTOR, data: { step: changes!.step, round: changes!.round, ...(emailChanged && { email_changed: true }) } } });
      });
      try {
        await runPipelineNow(waiting.id, { from: changes!.step });
      } catch (e) {
        await recordEvent(waiting.id, { type: 'step_failed', data: { error: (e instanceof Error ? e.message : String(e)).slice(0, 500) } }, 'pipeline').catch(() => {});
      }
    });
    const fresh = await prisma.formSubmission.findUnique({ where: { id: resubmitted.id } });
    if (fresh) await emitFormWebhook(organizationId, 'form.submission.updated', form, fresh, null, RESPONDENT_ACTOR);
    return { received: true, ending: await endingOf(answers, total) };
  }

  const row = {
    organizationId,
    form: form.key,
    formId: form.id,
    version,
    name: respondentName(pubDef, answers),
    email,
    message: '',
    answers: answers as Prisma.InputJsonValue,
    hidden: hidden as Prisma.InputJsonValue,
    meta: meta as Prisma.InputJsonValue,
    score: total,
    ending: ending.id,
    pageUrl: body.page_url ?? null,
    userAgent: ctx.userAgent?.slice(0, 500) ?? null,
    status: settingsOf(form.settings).workflow?.statuses?.[0] ?? 'new',
    assignee: settings.workflow?.default_assignee ?? null,
    spam: spam !== null,
    spamReason: spam,
    partial: false,
  };

  const saved = await prisma.$transaction(async (tx) => {
    // Only a partial entry becomes the response; anything else a draft points at is left alone
    const sub = partialEntryId
      ? await tx.formSubmission.update({ where: { id: partialEntryId }, data: { ...row, createdAt: now } })
      : await tx.formSubmission.create({ data: row });
    if (usableDraft) await tx.formDraft.delete({ where: { id: usableDraft.id } });
    await tx.formSubmissionEvent.create({
      data: { submissionId: sub.id, type: 'created', actor: RESPONDENT_ACTOR, data: { version, ...(spam && { spam: true }) } },
    });
    if (spam) {
      await tx.formSubmissionEvent.create({ data: { submissionId: sub.id, type: 'marked_spam', actor: 'system', data: { reason: spam } } });
    } else {
      await tx.form.update({ where: { id: form.id }, data: { responseCount: { increment: 1 }, lastResponseAt: now } });
    }
    return sub;
  });

  if (!spam) {
    await bumpStat(form.id, 'submissions', now);
    try {
      await startPipeline(saved.id);
    } catch (e) {
      // A pipeline problem never fails the respondent's submission; it is on the timeline
      await recordEvent(saved.id, { type: 'step_failed', data: { error: (e instanceof Error ? e.message : String(e)).slice(0, 500) } }, 'pipeline').catch(() => {});
    }
    const fresh = await prisma.formSubmission.findUnique({ where: { id: saved.id } });
    if (fresh) await emitFormWebhook(organizationId, 'form.submission.created', form, fresh, null, RESPONDENT_ACTOR);
    afterSubmissionCreate(organizationId, form, { id: saved.id, status: fresh?.status ?? saved.status }, answers, hidden);
  }

  return { received: true, ending: await endingOf(answers, total) };
}

// =============================================================================
// Save and continue, partial entries
// =============================================================================

const draftSchema = z.object({
  answers: z.record(z.string().max(40), z.unknown()).refine((a) => JSON.stringify(a).length <= 200_000, { message: 'Answers are too large' }),
  hidden: z.record(z.string().max(40), z.string().max(HIDDEN_MAX)).optional(),
  step: z.string().max(40).optional(),
  resume_token: z.string().max(200).optional(),
  /** Email the resume link to this address (with the respondent's consent). */
  email: z.string().trim().email().max(320).optional(),
  consent: z.boolean().optional(),
  /** The page to resume on; must match the environment site base URL. The token is added as `?resume=`. */
  resume_url: httpUrl.optional(),
});

/** The response a draft belongs to, when a reviewer sent it back and it is waiting for its respondent (spec 068) */
/** A link for changes whose response does not wait for them (any more): decided, run again, marked as spam, used */
const notWaitingForChanges = () => new ApiError({ status: 409, code: 'CHANGES_NOT_WAITING', message: 'This response is not waiting for changes any more. Nothing was changed.' });

async function waitingForChanges(organizationId: string, formId: string, submissionId: string) {
  const sub = await prisma.formSubmission.findFirst({ where: { id: submissionId, organizationId, formId, partial: false, spam: false } });
  const state = (sub?.pipeline ?? {}) as unknown as PipelineState;
  return sub && state.status === 'paused' && state.waiting === 'changes' && state.changes ? sub : null;
}

function draftsAllowed(form: Form) {
  const s = settingsOf(form.settings);
  return s.save_and_continue === true || s.partial_entries === true;
}

async function siteBaseUrl(organizationId: string): Promise<string | null> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { settings: true } });
  const settings = (org?.settings ?? {}) as { site?: { base_url?: string | null } };
  const base = settings.site?.base_url?.trim();
  return base && isHttpUrl(base) ? base.replace(/\/+$/, '') : null;
}

export async function saveDraft(
  organizationId: string,
  found: NonNullable<Awaited<ReturnType<typeof findPublishedForm>>>,
  rawBody: unknown,
  ctx: SubmitContext,
  now = new Date()
): Promise<{ created: boolean; data: { resume_token: string; expires_at: string } }> {
  const { form, definition, version } = found;
  if (!draftsAllowed(form)) throw ApiError.badRequest('Save and continue is not enabled for this form');
  if (closedState(form, now).closed) throw closedError(settingsOf(form.settings).limits?.closed_message ?? undefined);
  const parsed = draftSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const errors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (errors[i.path.join('.') || 'body'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  const body = parsed.data;
  assertStorable(body.answers, 'answers');
  if (body.hidden) assertStorable(body.hidden, 'hidden');
  const pubDef = publicDefinition(definition);
  const hidden = visitorHidden(definition, body.hidden);
  const partial = validatePartialAnswers(pubDef, body.answers, hidden);
  if (!partial.ok) {
    throw ApiError.validationError(Object.fromEntries(Object.entries(partial.errors).map(([k, m]) => [k, [m]])));
  }
  const answers = partial.answers;
  const fileErrors = await checkFileAnswers(organizationId, form.id, pubDef, answers);
  if (Object.keys(fileErrors).length) throw ApiError.validationError(fileErrors);
  const expiresAt = new Date(now.getTime() + DRAFT_DAYS * 86_400_000);
  const settings = settingsOf(form.settings);

  let tokenValue = body.resume_token;
  let existing = tokenValue ? await prisma.formDraft.findUnique({ where: { tokenHash: hashResumeToken(tokenValue) } }) : null;
  if (existing && (existing.formId !== form.id || existing.expiresAt < now)) existing = null;
  if (!existing) tokenValue = newResumeToken();

  // Spec 068: a link a reviewer sent for changes. Saving along the way keeps the answers in the draft only: the
  // response itself changes when the form is sent, not before, and the link does not last longer for being used.
  const owner = existing?.submissionId ? await prisma.formSubmission.findUnique({ where: { id: existing.submissionId }, select: { partial: true } }) : null;
  if (existing && owner && !owner.partial) {
    await prisma.formDraft.update({ where: { id: existing.id }, data: { answers: answers as Prisma.InputJsonValue, hidden: hidden, step: body.step ?? null } });
    return { created: false, data: { resume_token: tokenValue!, expires_at: existing.expiresAt.toISOString() } };
  }

  // Cap open partial entries per form (M3 flooding)
  let submissionId = existing?.submissionId ?? null;
  if (settings.partial_entries) {
    if (!submissionId) {
      const open = await prisma.formSubmission.count({ where: { formId: form.id, partial: true } });
      if (open >= 500) throw ApiError.rateLimited(600);
    }
    const partialRow = {
      answers: answers as Prisma.InputJsonValue,
      hidden: hidden as Prisma.InputJsonValue,
      email: respondentEmail(pubDef, answers),
      name: respondentName(pubDef, answers),
      meta: { ...(body.step && { last_step: body.step }), ...(ctx.userAgent && { user_agent: ctx.userAgent.slice(0, 500) }) } as Prisma.InputJsonValue,
    };
    if (submissionId) {
      await prisma.formSubmission.update({ where: { id: submissionId }, data: partialRow });
    } else {
      const sub = await prisma.formSubmission.create({
        data: { ...partialRow, organizationId, form: form.key, formId: form.id, version, message: '', partial: true, status: 'partial' },
      });
      submissionId = sub.id;
    }
  }

  if (existing) {
    await prisma.formDraft.update({
      where: { id: existing.id },
      data: { answers: answers as Prisma.InputJsonValue, hidden: hidden, step: body.step ?? null, expiresAt, submissionId },
    });
  } else {
    await prisma.formDraft.create({
      data: {
        formId: form.id,
        tokenHash: hashResumeToken(tokenValue!),
        answers: answers as Prisma.InputJsonValue,
        hidden: hidden,
        step: body.step ?? null,
        expiresAt,
        submissionId,
      },
    });
  }

  // Resume email: only when resume_url matches the environment's site base URL (M2)
  if (body.email && body.consent === true && body.resume_url) {
    const base = await siteBaseUrl(organizationId);
    if (base && sameOrigin(base, body.resume_url)) {
      assertAutoreplyRecipient(body.email);
      const env = runnerIo.env();
      if (env.resendApiKey && env.from) {
        const url = new URL(body.resume_url);
        url.searchParams.set('resume', tokenValue!);
        await sendEmail(
          {
            apiKey: env.resendApiKey,
            from: env.from,
            to: body.email,
            subject: `Continue your ${form.name.slice(0, 100)} response`,
            text: `You saved your answers. Continue where you left off (the link works for ${DRAFT_DAYS} days):\n\n${url.toString()}\n`,
          },
          runnerIo.fetch
        ).catch(() => {});
      }
    }
  }

  return { created: !existing, data: { resume_token: tokenValue!, expires_at: expiresAt.toISOString() } };
}

export async function getDraft(organizationId: string, key: string, tokenValue: string, now = new Date()) {
  const form = await prisma.form.findUnique({ where: { organizationId_key: { organizationId, key } }, select: { id: true } });
  const draft = form ? await prisma.formDraft.findUnique({ where: { tokenHash: hashResumeToken(tokenValue) } }) : null;
  if (!form || !draft || draft.formId !== form.id || draft.expiresAt < now) throw ApiError.notFound('Draft');
  return { data: { answers: draft.answers, hidden: draft.hidden, step: draft.step, expires_at: draft.expiresAt.toISOString() } };
}
