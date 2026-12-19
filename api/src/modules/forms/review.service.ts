/**
 * Deciding a review (spec 068): who may, what they may choose, and one outcome however many people try at once.
 *
 * A person must be one of the step's reviewers for this round **and** hold Editor or above in this environment;
 * both come from the signed identity (spec 051), never from the request body. An email link's token carries
 * intent only: it is checked when it is sent along, and it authorizes nothing.
 */
import type { FormSubmission } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorHasRole, type Actor } from '../../shared/actor/index.js';
import { isHttpUrl } from './sanitize.js';
import { afterReviewDecide, beforeReviewDecide } from './hooks.js';
import { emitFormWebhook, type FormRef } from './form-events.js';
import type { PipelineState, PipelineStep } from './pipeline.js';
import { maskEmail, reviewConfig, sameEmail, verifyReviewToken, type Outcome, type ReviewConfig } from './review.js';
import { runPipelineNow, stepsFor } from './runner.js';
import { withPipelineLock } from './lock.js';
import { formsTokenSecret } from './tokens.js';

/** Who is deciding, as the API knows them: a verified person, or the environment's write key on its own */
export interface Decider {
  /** What is written down: the person's email, or `api_key:<prefix>` */
  label: string;
  actor: Actor | null;
  /** The request came with the environment's write key (a read key never decides, whatever route it reaches) */
  writeKey: boolean;
}

/** Whether this is the environment's Admin: the write key on its own, an Admin or Owner, or a super admin */
function isEnvironmentAdmin(decider: Decider): boolean {
  const actor = decider.actor;
  if (!actor) return false;
  if (actor.type === 'api_key') return decider.writeKey;
  return actor.type === 'admin_user' && (actor.super_admin === true || actorHasRole(actor, 'ADMIN'));
}

/**
 * Things that get a response past a review without deciding it (running the pipeline again from a later step,
 * changing or removing a review step) are for the environment's Admins: an Editor who is not a reviewer must
 * not have another way to the same end.
 */
export function assertEnvironmentAdmin(decider: Decider, what: string): void {
  if (!isEnvironmentAdmin(decider)) {
    throw new ApiError({ status: 403, code: 'ADMIN_REQUIRED', message: `${what} needs the Admin role or above in this environment` });
  }
}

const body = z.object({ decision: z.string().min(1).max(40), comment: z.string().max(5000).optional(), token: z.string().max(200).optional() }).strict();
const linkBody = z.object({ decision: z.string().min(1).max(40), token: z.string().min(1).max(200) }).strict();

async function loadReview(organizationId: string, id: string) {
  const submission = await prisma.formSubmission.findFirst({ where: { id, organizationId } });
  if (!submission) throw ApiError.notFound('Submission', id);
  const form = submission.formId ? await prisma.form.findFirst({ where: { id: submission.formId, organizationId }, include: { organization: { select: { settings: true } } } }) : null;
  const state = (submission.pipeline ?? {}) as unknown as PipelineState;
  const round = state.status === 'paused' && state.waiting === 'review' ? state.review : undefined;
  const steps = form ? stepsFor(form, form.organization.settings) : [];
  const step = round ? steps.find((s) => s.id === round.step && s.type === 'review') : undefined;
  // A round is decided by the settings it started with (PipelineState.review.config)
  return { submission, form, state, round, step, config: step ? reviewConfig(round?.config ?? step.config) : null };
}

/** Why a response cannot be sent back to its respondent, or null when it can */
export async function changesUnavailable(organizationId: string, submission: Pick<FormSubmission, 'email' | 'pageUrl'>): Promise<string | null> {
  if (!submission.email) return 'the response has no email address to write to';
  if (!submission.pageUrl || !isHttpUrl(submission.pageUrl)) return 'the page the response came from is not known';
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { settings: true } });
  const base = ((org?.settings ?? {}) as { site?: { base_url?: string | null } }).site?.base_url?.trim().replace(/\/+$/, '');
  if (!base || !isHttpUrl(base)) return 'the environment has no site address (Settings → SEO)';
  if (submission.pageUrl !== base && !submission.pageUrl.startsWith(`${base}/`) && !submission.pageUrl.startsWith(`${base}?`)) return 'the page the response came from is not on this environment\'s site';
  return null;
}

/**
 * Whether this decider may decide this round. Throws 403 with the reason; returns how the decision is recorded.
 */
function authorize(decider: Decider, round: NonNullable<PipelineState['review']>): { by: string; superAdmin: boolean; email: string | null; override: boolean } {
  const actor = decider.actor;
  const refused = () => ApiError.forbidden('Only a signed-in person or the environment\'s write key can decide a review');
  if (!actor) throw refused();
  // Someone the round did not ask does not vote: their decision ends the step, recorded as an override
  const asked = round.reviewers.length > 0;
  // The environment's write key on its own is the environment's Admin (spec 051); it is recorded as the key
  if (actor.type === 'api_key') {
    if (!decider.writeKey) throw refused();
    return { by: decider.label, superAdmin: false, email: null, override: asked };
  }
  if (actor.type !== 'admin_user') throw refused();
  if (!actorHasRole(actor, 'EDITOR')) throw new ApiError({ status: 403, code: 'FORBIDDEN', message: 'Deciding a review needs the Editor role or above in this environment' });
  const email = actor.email.trim().toLowerCase();
  const named = round.reviewers.some((r) => sameEmail(r, email));
  if (actor.super_admin) return { by: email, superAdmin: true, email, override: asked && !named };
  // Nobody was asked (every address came from a field that had no value): any Editor can decide, or it would wait for ever
  if (!asked) return { by: email, superAdmin: false, email, override: false };
  if (!named) throw new ApiError({ status: 403, code: 'NOT_A_REVIEWER', message: 'Only the reviewers of this step can decide it' });
  return { by: email, superAdmin: false, email, override: false };
}

const alreadyDecided = (state: PipelineState, stepId?: string) => {
  const done = stepId ? state.reviews?.[stepId] : undefined;
  return new ApiError({
    status: 409,
    code: 'ALREADY_DECIDED',
    message: done ? `This review was already decided (${done.decision}) by ${done.by}` : 'This response is not waiting for a review',
    ...(done && { details: { decision: done.decision, by: done.by } }),
  });
};

function publicOutcome(o: Outcome) {
  return { id: o.id, label: o.label, comment: o.comment, style: o.style };
}

/** What can be decided on a response now (null when it is not waiting for a review) */
export async function reviewInfo(organizationId: string, id: string) {
  const { submission, state, round, step, config } = await loadReview(organizationId, id);
  if (state.status === 'paused' && state.waiting === 'changes' && state.changes) {
    return { waiting: 'changes' as const, step: state.changes.step, round: state.changes.round, requested_at: state.changes.requested_at, requested_by: state.changes.by, comment: state.changes.comment };
  }
  if (!round || !step || !config) return null;
  const unavailable = config.changes ? await changesUnavailable(organizationId, submission) : null;
  const used = state.rounds?.[step.id] ?? 0;
  return {
    waiting: 'review' as const,
    step: step.id,
    name: step.name ?? null,
    mode: config.mode.kind === 'quorum' ? { quorum: config.mode.quorum } : config.mode.kind,
    reviewers: round.reviewers,
    decisions: round.decisions ?? [],
    requested_at: round.requested_at,
    expires_at: round.expires_at ?? null,
    ...(round.held && { held: round.held }),
    ...(config.changes && { changes: { round: used + 1, max_rounds: config.changes.maxRounds, at_limit: used >= config.changes.maxRounds, ...(unavailable && { unavailable }) } }),
    outcomes: config.outcomes.filter((o) => o.kind !== 'request_changes' || !unavailable).map(publicOutcome),
  };
}

function checkComment(outcome: Outcome, comment: string | undefined): void {
  const text = comment?.trim() ?? '';
  if (outcome.comment === 'required' && !text) throw ApiError.validationError({ comment: [`"${outcome.label}" needs a comment`] });
  if (outcome.comment === 'none' && text) throw ApiError.validationError({ comment: [`"${outcome.label}" does not take a comment`] });
}

function chosenOutcome(config: ReviewConfig, id: string): Outcome {
  const outcome = config.outcomes.find((o) => o.id === id);
  if (!outcome) throw ApiError.validationError({ decision: [`Must be one of: ${config.outcomes.map((o) => o.id).join(', ')}`] });
  return outcome;
}

/**
 * Check an email link without deciding anything: is it for the person who is signed in, for this round, in date?
 * The page that a link opens asks this, then shows a confirmation or says why there is nothing to confirm.
 */
export async function checkReviewLink(organizationId: string, id: string, raw: unknown, decider: Decider) {
  const parsed = linkBody.safeParse(raw ?? {});
  if (!parsed.success) throw ApiError.validationError({ token: ['A decision and its token are required'] });
  const { submission, state, round, step, config } = await loadReview(organizationId, id);
  const decided = (stepId?: string) => {
    const done = stepId ? state.reviews?.[stepId] : undefined;
    return { state: 'decided' as const, ...(done && { decision: done.decision, by: done.by }) };
  };
  if (!round || !step || !config || !round.run) return decided(Object.keys(state.reviews ?? {}).pop());
  const outcome = config.outcomes.find((o) => o.id === parsed.data.decision);
  if (!outcome) return { state: 'invalid' as const };
  const secret = formsTokenSecret();
  const link = (email: string) => ({ submissionId: submission.id, step: step.id, run: round.run!, email, outcome: outcome.id });
  const me = decider.actor?.type === 'admin_user' ? decider.actor.email.trim().toLowerCase() : null;
  // Whose link is it? The token names nobody: it is tried against each person who was asked.
  const owner = round.reviewers.find((r) => verifyReviewToken(parsed.data.token, link(r), secret) !== 'invalid');
  if (!owner) return { state: 'invalid' as const };
  if (verifyReviewToken(parsed.data.token, link(owner), secret) === 'expired') return { state: 'expired' as const };
  if (!me || !sameEmail(owner, me)) return { state: 'wrong_person' as const, for: maskEmail(owner) };
  if ((round.decisions ?? []).some((d) => sameEmail(d.by, me))) return { state: 'decided' as const, decision: round.decisions!.find((d) => sameEmail(d.by, me))!.outcome, by: me };
  try {
    authorize(decider, round);
  } catch (error) {
    return { state: 'cannot_decide' as const, reason: error instanceof ApiError ? error.message : 'You cannot decide this review' };
  }
  const unavailable = outcome.kind === 'request_changes' ? await changesUnavailable(organizationId, submission) : null;
  if (unavailable) return { state: 'cannot_decide' as const, reason: `This response cannot be sent back: ${unavailable}` };
  return { state: 'ok' as const, step: step.id, name: step.name ?? null, outcome: publicOutcome(outcome) };
}

export async function decideReview(organizationId: string, id: string, raw: unknown, decider: Decider) {
  const parsed = body.safeParse(raw ?? {});
  if (!parsed.success) {
    // Say which part is wrong: "give a decision" alone does not help someone whose comment is too long
    const errors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (errors[String(issue.path[0] ?? 'decision')] ??= []).push(issue.path.length ? issue.message : 'Give a decision (an outcome id), and optionally a comment');
    throw ApiError.validationError(errors);
  }
  const input = parsed.data;

  // 404 before anything else; then one writer at a time for this response (lock.ts)
  await loadReview(organizationId, id);
  return withPipelineLock(id, async () => {
    // Read holding the lease: whoever was first has already changed the state
    const { submission, form, state, round, step, config } = await loadReview(organizationId, id);
    if (!round || !step || !config) throw alreadyDecided(state, Object.keys(state.reviews ?? {}).pop());
    const who = authorize(decider, round);
    if (who.email && (round.decisions ?? []).some((d) => sameEmail(d.by, who.email!))) {
      throw new ApiError({ status: 409, code: 'ALREADY_DECIDED', message: 'You have already decided this review' });
    }
    const outcome = chosenOutcome(config, input.decision);
    checkComment(outcome, input.comment);
    if (input.token !== undefined) {
      // A link's token must be for exactly this person, round and outcome. It adds nothing to what they may do.
      const ok = who.email && round.run ? verifyReviewToken(input.token, { submissionId: submission.id, step: step.id, run: round.run, email: who.email, outcome: outcome.id }, formsTokenSecret()) : 'invalid';
      if (ok !== 'ok') throw new ApiError({ status: 409, code: 'LINK_NOT_VALID', message: ok === 'expired' ? 'This link has expired. Open the response to decide.' : 'This link is not valid for you, or for this review. Open the response to decide.' });
    }
    if (outcome.kind === 'request_changes') {
      const used = state.rounds?.[step.id] ?? 0;
      const unavailable = used >= config.changes!.maxRounds ? null : await changesUnavailable(organizationId, submission);
      if (unavailable) throw new ApiError({ status: 409, code: 'CHANGES_UNAVAILABLE', message: `This response cannot be sent back: ${unavailable}` });
    }

    // Spec 067: a gate may refuse the decision; a transform may change the comment, never the decision
    const hookTarget = { form: submission.form, form_id: submission.formId, submission_id: id, step: step.id };
    const decided = await beforeReviewDecide(organizationId, hookTarget, { decision: outcome.id, ...(input.comment?.trim() && { comment: input.comment.trim() }) });
    checkComment(outcome, decided.comment);

    const ran = await runPipelineNow(id, { decision: { decision: outcome.id, actor: who.by, ...(decided.comment && { comment: decided.comment }), ...(who.superAdmin && { super_admin: true }), ...(who.override && { override: true }) } });
    // Nothing was decided: say so, and tell no hook that something was
    if (!ran) throw new ApiError({ status: 409, code: 'ALREADY_DECIDED', message: 'This response is not waiting for a review' });
    if (ran.refused) throw new ApiError({ status: 409, code: ran.refused.code, message: `The response was not sent back, and the review still waits: ${ran.refused.reason}` });
    afterReviewDecide(organizationId, hookTarget, decided);

    const updated = await prisma.formSubmission.findFirstOrThrow({ where: { id, organizationId } });
    const ref: FormRef = form ? { id: form.id, key: form.key, name: form.name } : { id: '', key: submission.form, name: submission.form };
    await emitFormWebhook(organizationId, 'form.submission.updated', ref, updated, null, who.by);
    return updated;
  });
}

export type { PipelineStep };
