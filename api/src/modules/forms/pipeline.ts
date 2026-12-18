/**
 * The processing pipeline (spec 053): an ordered graph of steps every submission runs through.
 *
 * Steps run in order unless a branch (or a step's `next`) sends the submission elsewhere. A review step pauses
 * the submission until a person approves or rejects it; a delay step pauses it until a time. This module is pure:
 * email, HTTP, time and round-robin state come in through `PipelineDeps`, so the same code runs requests, the
 * queue worker and dry runs.
 */
import { evaluate, isValidEmail, validateCondition, type Condition, type FormDefinition } from '@loomwork-cms/forms';
import { randomUUID } from 'node:crypto';
import { generateSignature } from '../webhooks/signature.js';
import { actorInfo, PIPELINE_ACTOR } from './actor.js';
import { renderText } from './merge.js';
import { renderAutoreplyBody, renderAutoreplySubject } from './autoreply.js';
import { assertAutoreplyRecipient } from './autoreply-limit.js';
import type { FormSettings } from './settings.js';

export const STEP_TYPES = ['notify', 'autoreply', 'webhook', 'assign', 'update', 'branch', 'review', 'delay', 'end'] as const;
export type StepType = (typeof STEP_TYPES)[number];
export const MAX_STEPS = 50;
/** Webhook attempts: the first one plus 3 retries. */
export const WEBHOOK_ATTEMPTS = 4;
const MAX_TRANSITIONS = 200;

export interface PipelineStep {
  id: string;
  name?: string;
  type: StepType;
  config?: Record<string, unknown>;
  when?: Condition;
  next?: string;
  required?: boolean;
}

/** The submission as the pipeline sees and changes it. */
export interface WorkItem {
  id: string;
  formId: string;
  formName: string;
  formKey?: string;
  /** When the submission was received (ISO). */
  createdAt?: string;
  answers: Record<string, unknown>;
  hidden: Record<string, string>;
  score: number;
  meta: Record<string, string>;
  status: string;
  disposition: string | null;
  assignee: string | null;
  tags: string[];
  dueAt: Date | null;
  respondentEmail: string | null;
}

export interface EmailOut {
  to: string[];
  cc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
}

export interface PipelineDeps {
  now(): Date;
  /** Throws when the email could not be sent. */
  sendEmail(m: EmailOut): Promise<void>;
  postWebhook(url: string, body: string, headers: Record<string, string>): Promise<{ status: number }>;
  sleep(ms: number): Promise<void>;
  /** A counter for round-robin assignment (the position in the list is counter % list length). */
  roundRobinIndex(step: PipelineStep): Promise<number>;
  /** A link to the submission in the Admin UI, for reviewer emails. */
  reviewLink?(submissionId: string): string | null;
  /** Recipients for notify steps that list none: the form's notify addresses, else the environment's. */
  defaultTo?: string[];
  /** Dry run: nothing is sent; review steps follow `decision` (default approve) and delays don't wait. */
  dryRun?: boolean;
}

export interface PipelineHistoryEntry {
  step: string;
  type: StepType;
  result: 'done' | 'skipped' | 'failed' | 'waiting';
  at: string;
  error?: string;
}

export interface PipelineState {
  /** `paused`: waiting for a person (`waiting: "review"`, `current` is the review step) or the clock (`"delay"`). */
  status: 'queued' | 'running' | 'paused' | 'done' | 'failed' | 'skipped';
  waiting?: 'review' | 'delay';
  current: string | null;
  resume_at?: string;
  review?: { step: string; reviewers: string[]; requested_at: string; reminded_at?: string; reminder_hours?: number };
  history: PipelineHistoryEntry[];
}

export interface PipelineEvent {
  type: string;
  data: Record<string, unknown>;
}

export interface ReviewDecision {
  decision: 'approve' | 'reject';
  actor: string;
  comment?: string;
}

export interface RunOptions {
  /** Start (or resume) at this step. */
  from?: string;
  /** The saved state, when resuming. */
  state?: PipelineState;
  /** Continue a paused review with this decision (or, in a dry run, what every review decides). */
  decision?: ReviewDecision;
  /** Run only this one step (queue retries of a failed step). */
  only?: string;
}

export interface RunResult {
  item: WorkItem;
  state: PipelineState;
  events: PipelineEvent[];
  /** Step ids, in the order they ran. */
  path: string[];
  /** Ids of steps that failed (and were not required). */
  failed: string[];
}

// =============================================================================
// Validation
// =============================================================================

const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const EMAIL = { test: (s: string) => isValidEmail(s) };
const MERGE = /^\{[a-z_][a-z0-9_.]*\}$/i;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Where a step can go next (targets as written; the default is the following step). */
function exits(steps: PipelineStep[], i: number): Array<string | null> {
  const s = steps[i]!;
  const following = s.next ?? steps[i + 1]?.id ?? null;
  const c = s.config ?? {};
  switch (s.type) {
    case 'end':
      return [];
    case 'branch': {
      const paths = list(c.paths) as Array<{ goto?: string }>;
      return [...paths.map((p) => p.goto ?? null), str(c.otherwise) ?? following];
    }
    case 'review':
      return [str(c.on_approve) ?? following, str(c.on_reject) ?? following];
    default:
      // A skipped step (failed `when`) also goes to the following step
      return [following];
  }
}

export function validatePipeline(steps: PipelineStep[], def: FormDefinition): string[] {
  const errors: string[] = [];
  if (!Array.isArray(steps)) return ['pipeline steps must be a list'];
  if (steps.length > MAX_STEPS) errors.push(`at most ${MAX_STEPS} steps`);
  const ids = new Set<string>();
  for (const s of steps) {
    if (!s || typeof s !== 'object') {
      errors.push('every step must be an object');
      continue;
    }
    if (!ID.test(String(s.id))) errors.push(`step id "${String(s.id)}" must be letters, digits, - or _ (40 max)`);
    if (ids.has(s.id)) errors.push(`duplicate step id "${s.id}"`);
    ids.add(s.id);
  }
  if (steps.some((s) => !s || typeof s !== 'object')) return errors;

  const keys = new Set(def.fields.map((f) => f.key));
  const target = (s: PipelineStep, what: string, t: unknown) => {
    if (t !== undefined && t !== null && !ids.has(String(t))) errors.push(`${s.id}: ${what} "${String(t)}" is not a step`);
  };
  const condition = (s: PipelineStep, c: unknown) => {
    if (c === undefined) return;
    if (!c || typeof c !== 'object') return void errors.push(`${s.id}: condition must be an object`);
    errors.push(...validateCondition(c as Condition, keys, s.id));
  };
  const recipients = (s: PipelineStep, v: unknown, what: string) => {
    for (const r of list(v)) {
      if (typeof r !== 'string' || !(EMAIL.test(r) || MERGE.test(r))) errors.push(`${s.id}: "${String(r)}" is not an email address or a {field} merge tag (${what})`);
    }
  };

  for (const s of steps) {
    if (!(STEP_TYPES as readonly string[]).includes(s.type)) {
      errors.push(`${s.id}: unknown step type "${String(s.type)}"`);
      continue;
    }
    const c = s.config ?? {};
    condition(s, s.when);
    target(s, 'next', s.next);
    switch (s.type) {
      case 'notify':
        recipients(s, c.to, 'to');
        recipients(s, c.cc, 'cc');
        break;
      case 'autoreply':
        if (!str(c.email_field)) errors.push(`${s.id}: autoreply needs email_field`);
        else if (!def.fields.some((f) => f.key === c.email_field && f.type === 'email')) errors.push(`${s.id}: email_field "${String(c.email_field)}" is not an email field`);
        break;
      case 'webhook':
        if (!/^https?:\/\/[^\s]+$/i.test(str(c.url) ?? '')) errors.push(`${s.id}: webhook url must be http(s)`);
        for (const i of list(c.include)) if (i !== 'answers' && i !== 'meta') errors.push(`${s.id}: include may list "answers" and "meta"`);
        break;
      case 'assign': {
        const rr = list(c.round_robin);
        if (!str(c.to) && rr.length === 0) errors.push(`${s.id}: assign needs "to" or "round_robin"`);
        for (const r of [...(str(c.to) ? [c.to] : []), ...rr]) if (typeof r !== 'string' || !EMAIL.test(r)) errors.push(`${s.id}: "${String(r)}" is not an email address`);
        break;
      }
      case 'update':
        if (c.due_in_hours !== undefined && !(num(c.due_in_hours)! > 0)) errors.push(`${s.id}: due_in_hours must be greater than 0`);
        break;
      case 'branch': {
        const paths = list(c.paths) as Array<{ name?: string; when?: unknown; goto?: string }>;
        if (!paths.length) errors.push(`${s.id}: branch needs at least one path`);
        for (const p of paths) {
          condition(s, p?.when);
          if (!p?.goto) errors.push(`${s.id}: every path needs goto`);
          else target(s, 'goto', p.goto);
        }
        target(s, 'otherwise', c.otherwise);
        break;
      }
      case 'review':
        if (!list(c.reviewers).length) errors.push(`${s.id}: review needs at least one reviewer`);
        for (const r of list(c.reviewers)) if (typeof r !== 'string' || !EMAIL.test(r)) errors.push(`${s.id}: reviewer "${String(r)}" is not an email address`);
        target(s, 'on_approve', c.on_approve);
        target(s, 'on_reject', c.on_reject);
        break;
      case 'delay':
        if (!(num(c.hours)! > 0)) errors.push(`${s.id}: delay needs hours greater than 0`);
        break;
      default:
        break;
    }
  }
  if (errors.length) return errors;

  // Reachable cycles must pass through a review or a delay step (those wait for a person or the clock)
  const index = new Map(steps.map((s, i) => [s.id, i]));
  const reachable = new Set<number>();
  const stack = steps.length ? [0] : [];
  while (stack.length) {
    const i = stack.pop()!;
    if (reachable.has(i)) continue;
    reachable.add(i);
    for (const t of exits(steps, i)) if (t !== null && index.has(t)) stack.push(index.get(t)!);
  }
  const pausing = (i: number) => steps[i]!.type === 'review' || steps[i]!.type === 'delay';
  const color = new Map<number, 1 | 2>();
  let cycle = false;
  const visit = (i: number) => {
    color.set(i, 1);
    for (const t of exits(steps, i)) {
      if (t === null) continue;
      const j = index.get(t)!;
      if (!reachable.has(j) || pausing(j)) continue;
      if (color.get(j) === 1) cycle = true;
      else if (!color.has(j)) visit(j);
    }
    color.set(i, 2);
  };
  for (const i of reachable) if (!pausing(i) && !color.has(i)) visit(i);
  if (cycle) errors.push('the pipeline has a cycle that does not pass through a review or delay step');
  return errors;
}

/** The pipeline a submission runs: the designed one, or the default (notify, plus an auto-reply when enabled). */
export function effectivePipeline(settings: FormSettings, envNotifyTo: string | undefined): PipelineStep[] {
  const designed = settings.pipeline?.steps;
  if (designed && designed.length) return designed as unknown as PipelineStep[];
  const steps: PipelineStep[] = [];
  if (settings.notify?.enabled !== false) {
    const to = settings.notify?.to?.length ? settings.notify.to : envNotifyTo ? [envNotifyTo] : [];
    if (to.length) steps.push({ id: 'notify', name: 'Notify', type: 'notify', config: { to } });
  }
  const a = settings.autoreply;
  if (a?.enabled && a.email_field) {
    steps.push({ id: 'autoreply', name: 'Auto-reply', type: 'autoreply', config: { email_field: a.email_field, subject: a.subject ?? 'Thank you', body: a.body ?? 'Thank you. We received your response.' } });
  }
  return steps;
}

// =============================================================================
// Execution
// =============================================================================

class StepError extends Error {}

const hoursFrom = (now: Date, hours: number) => new Date(now.getTime() + hours * 3_600_000);

export async function executePipeline(
  steps: PipelineStep[],
  def: FormDefinition,
  input: WorkItem,
  deps: PipelineDeps,
  options: RunOptions = {}
): Promise<RunResult> {
  const item: WorkItem = { ...input, tags: [...input.tags], answers: { ...input.answers } };
  const events: PipelineEvent[] = [];
  const path: string[] = [];
  const failed: string[] = [];
  const state: PipelineState = {
    status: 'running',
    current: null,
    history: [...(options.state?.history ?? [])],
  };
  const index = new Map(steps.map((s, i) => [s.id, i]));
  const data = () => ({ answers: item.answers, hidden: item.hidden, score: item.score, formName: item.formName });
  const ctx = () => ({ answers: item.answers, hidden: item.hidden, score: item.score, meta: item.meta });
  const at = () => deps.now().toISOString();
  const emit = (type: string, d: Record<string, unknown>) => events.push({ type, data: d });
  const record = (s: PipelineStep, result: PipelineHistoryEntry['result'], error?: string) =>
    state.history.push({ step: s.id, type: s.type, result, at: at(), ...(error && { error }) });
  const following = (i: number) => {
    const s = steps[i]!;
    return s.next !== undefined ? s.next : (steps[i + 1]?.id ?? null);
  };

  /** Recipients: addresses, or {field} merge tags resolved to the respondent's answers. */
  const resolve = (v: unknown): string[] =>
    list(v)
      .map((r) => (typeof r === 'string' && MERGE.test(r) ? renderText(r, def, data(), true) : String(r)))
      .map((r) => r.trim())
      .filter((r) => EMAIL.test(r));

  async function email(s: PipelineStep, m: EmailOut) {
    if (!m.to.length) throw new StepError('no recipients');
    if (deps.dryRun) return emit('email_sent', { step: s.id, to: m.to, subject: m.subject, dry_run: true });
    try {
      await deps.sendEmail(m);
      emit('email_sent', { step: s.id, to: m.to, subject: m.subject });
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      emit('email_failed', { step: s.id, to: m.to, error });
      throw new StepError(error);
    }
  }

  /**
   * A pipeline webhook step: a JSON POST in the form event envelope (event "form.pipeline.webhook"), signed with
   * HMAC-SHA256 when the step has a secret. Answers and meta are included only when `include` lists them.
   * Tried up to WEBHOOK_ATTEMPTS times with backoff; every attempt is recorded on the timeline event.
   */
  async function webhook(s: PipelineStep) {
    const c = s.config ?? {};
    const url = String(c.url);
    const include = list(c.include);
    const deliveryId = randomUUID();
    const body = JSON.stringify({
      event: 'form.pipeline.webhook',
      occurred_at: at(),
      form: { id: item.formId, key: item.formKey ?? null, name: item.formName },
      submission: {
        id: item.id,
        status: item.status,
        disposition: item.disposition,
        assignee: item.assignee,
        tags: item.tags,
        score: item.score,
        created: item.createdAt ?? null,
        ...(include.includes('answers') && { answers: item.answers, hidden: item.hidden }),
        ...(include.includes('meta') && { meta: item.meta }),
      },
      change: null,
      actor: actorInfo(PIPELINE_ACTOR),
      step: { id: s.id, name: s.name ?? null },
    });
    if (deps.dryRun) return emit('webhook_sent', { step: s.id, url, dry_run: true });
    const attempts: Array<{ attempt: number; at: string; status?: number; error?: string }> = [];
    for (let attempt = 1; attempt <= WEBHOOK_ATTEMPTS; attempt++) {
      const timestamp = Math.floor(deps.now().getTime() / 1000);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'Loomwork-Forms/1.0',
        'X-Loomwork-Event': 'form.pipeline.webhook',
        'X-Loomwork-Delivery': deliveryId,
        'X-Loomwork-Timestamp': String(timestamp),
      };
      if (typeof c.secret === 'string' && c.secret) headers['X-Loomwork-Signature'] = `sha256=${generateSignature(body, timestamp, c.secret)}`;
      try {
        const res = await deps.postWebhook(url, body, headers);
        attempts.push({ attempt, at: at(), status: res.status });
        if (res.status >= 200 && res.status < 300) {
          return emit('webhook_sent', { step: s.id, url, status: res.status, delivery: deliveryId, attempts });
        }
      } catch (e) {
        attempts.push({ attempt, at: at(), error: (e instanceof Error ? e.message : String(e)).slice(0, 300) });
      }
      if (attempt < WEBHOOK_ATTEMPTS) await deps.sleep(500 * 2 ** (attempt - 1));
    }
    const lastAttempt = attempts[attempts.length - 1]!;
    const last = lastAttempt.error ?? `HTTP ${lastAttempt.status}`;
    emit('webhook_failed', { step: s.id, url, error: last, delivery: deliveryId, attempts });
    throw new StepError(`webhook failed: ${last}`);
  }

  function setStatus(s: PipelineStep, status: string) {
    if (status === item.status) return;
    emit('status_changed', { step: s.id, from: item.status, to: status });
    item.status = status;
  }

  async function act(s: PipelineStep) {
    const c = s.config ?? {};
    switch (s.type) {
      case 'notify': {
        const cc = resolve(c.cc);
        const to = resolve(c.to);
        return email(s, {
          to: to.length ? to : (deps.defaultTo ?? []),
          ...(cc.length && { cc }),
          ...(item.respondentEmail && { replyTo: item.respondentEmail }),
          subject: renderText(str(c.subject) ?? '[{form_name}] New response', def, data(), true).slice(0, 250),
          text: renderText(str(c.body) ?? '{all_fields}', def, data()),
        });
      }
      case 'autoreply': {
        const to = item.answers[String(c.email_field)];
        const recipients = typeof to === 'string' && EMAIL.test(to) ? [to] : [];
        for (const r of recipients) assertAutoreplyRecipient(r);
        return email(s, {
          to: recipients,
          subject: renderAutoreplySubject(str(c.subject) ?? 'Thank you', def, data()),
          text: renderAutoreplyBody(str(c.body) ?? 'Thank you. We received your response.', def, data()),
        });
      }
      case 'webhook':
        return webhook(s);
      case 'assign': {
        const rr = list(c.round_robin).filter((x): x is string => typeof x === 'string');
        const to = str(c.to) ?? (rr.length ? rr[(await deps.roundRobinIndex(s)) % rr.length]! : null);
        if (to && to !== item.assignee) {
          emit('assigned', { step: s.id, from: item.assignee, to });
          item.assignee = to;
        }
        return;
      }
      case 'update': {
        if (str(c.status)) setStatus(s, String(c.status));
        if (c.disposition !== undefined && c.disposition !== item.disposition) {
          emit('disposition_set', { step: s.id, from: item.disposition, to: c.disposition ?? null });
          item.disposition = (str(c.disposition) ?? null);
        }
        const add = list(c.tags_add).filter((t): t is string => typeof t === 'string' && !item.tags.includes(t));
        const remove = list(c.tags_remove).filter((t): t is string => typeof t === 'string');
        const next = [...item.tags, ...add].filter((t) => !remove.includes(t));
        const removed = item.tags.filter((t) => !next.includes(t));
        const added = next.filter((t) => !item.tags.includes(t));
        if (added.length || removed.length) {
          emit('tagged', { step: s.id, added, removed });
          item.tags = next;
        }
        const due = num(c.due_in_hours);
        if (due !== undefined) item.dueAt = hoursFrom(deps.now(), due);
        return;
      }
      default:
        return;
    }
  }

  // --- Where to start -----------------------------------------------------------------
  let i: number | null = steps.length ? 0 : null;
  if (options.decision && options.state?.status === 'paused' && options.state.waiting === 'review' && options.state.review) {
    // Continue a paused review
    const r = index.get(options.state.review.step);
    const s = r !== undefined ? steps[r] : undefined;
    if (!s) return { item, state: { ...state, status: 'failed', current: null }, events, path, failed };
    const approve = options.decision.decision === 'approve';
    emit(approve ? 'approved' : 'rejected', { step: s.id, actor: options.decision.actor, ...(options.decision.comment && { comment: options.decision.comment }) });
    record(s, 'done');
    const t = approve ? (str(s.config?.on_approve) ?? following(r!)) : (str(s.config?.on_reject) ?? following(r!));
    if (item.status === 'in_review') setStatus(s, 'in_progress');
    i = t === null ? null : (index.get(t) ?? null);
  } else if (options.from !== undefined) {
    i = index.get(options.from) ?? null;
    if (i === null) return { item, state: { ...state, status: 'failed', current: options.from }, events, path, failed };
  }

  // --- Run ----------------------------------------------------------------------------
  let transitions = 0;
  while (i !== null) {
    if (++transitions > MAX_TRANSITIONS) {
      state.status = 'failed';
      state.current = steps[i]!.id;
      emit('step_failed', { step: steps[i]!.id, error: 'too many steps (loop)' });
      return { item, state, events, path, failed };
    }
    const s = steps[i]!;
    state.current = s.id;
    let goto: string | null = following(i);

    if (s.when && !evaluate(s.when, ctx())) {
      emit('step_skipped', { step: s.id, type: s.type });
      record(s, 'skipped');
      if (options.only) break;
      i = goto === null ? null : (index.get(goto) ?? null);
      continue;
    }
    path.push(s.id);

    if (s.type === 'end') {
      emit('step_done', { step: s.id, type: s.type });
      record(s, 'done');
      break;
    }

    if (s.type === 'branch') {
      const c = s.config ?? {};
      const paths = list(c.paths) as Array<{ name?: string; when: Condition; goto: string }>;
      const hit = paths.find((p) => p?.when && evaluate(p.when, ctx()));
      goto = hit ? hit.goto : (str(c.otherwise) ?? goto);
      emit('routed', { step: s.id, path: hit ? (hit.name ?? hit.goto) : 'otherwise', goto });
      record(s, 'done');
      i = goto === null ? null : (index.get(goto) ?? null);
      continue;
    }

    if (s.type === 'review') {
      const c = s.config ?? {};
      const reviewers = list(c.reviewers).filter((r): r is string => typeof r === 'string');
      emit('step_started', { step: s.id, type: s.type });
      if (deps.dryRun) {
        const decision = options.decision?.decision ?? 'approve';
        emit(decision === 'approve' ? 'approved' : 'rejected', { step: s.id, dry_run: true });
        record(s, 'done');
        goto = decision === 'approve' ? (str(c.on_approve) ?? goto) : (str(c.on_reject) ?? goto);
        i = goto === null ? null : (index.get(goto) ?? null);
        continue;
      }
      setStatus(s, 'in_review');
      const due = num(c.due_in_hours);
      if (due !== undefined && due > 0) item.dueAt = hoursFrom(deps.now(), due);
      emit('review_requested', { step: s.id, reviewers, ...(str(c.instructions) && { instructions: c.instructions }) });
      const link = deps.reviewLink?.(item.id) ?? null;
      try {
        await email(s, {
          to: reviewers,
          subject: renderText(`[{form_name}] Review needed: ${s.name ?? 'a response'}`, def, data(), true).slice(0, 250),
          text: [
            str(c.instructions) ? renderText(String(c.instructions), def, data()) : 'A response is waiting for your review.',
            '',
            renderText('{all_fields}', def, data()),
            ...(link ? ['', `Approve or reject it here: ${link}`] : []),
          ].join('\n'),
        });
      } catch {
        // The review still waits; the failed email is on the timeline
      }
      record(s, 'waiting');
      state.status = 'paused';
      state.waiting = 'review';
      state.review = {
        step: s.id,
        reviewers,
        requested_at: at(),
        ...(num(c.reminder_hours) !== undefined && { reminder_hours: num(c.reminder_hours)! }),
      };
      return { item, state, events, path, failed };
    }

    if (s.type === 'delay') {
      emit('step_started', { step: s.id, type: s.type });
      if (deps.dryRun) {
        emit('step_done', { step: s.id, type: s.type, dry_run: true });
        record(s, 'done');
        i = goto === null ? null : (index.get(goto) ?? null);
        continue;
      }
      const hours = num(s.config?.hours) ?? 1;
      record(s, 'waiting');
      state.status = 'paused';
      state.waiting = 'delay';
      state.current = goto;
      state.resume_at = hoursFrom(deps.now(), hours).toISOString();
      if (goto === null) {
        // Nothing after the delay
        state.status = 'done';
        delete state.resume_at;
        delete state.waiting;
      }
      return { item, state, events, path, failed };
    }

    emit('step_started', { step: s.id, type: s.type });
    try {
      await act(s);
      emit('step_done', { step: s.id, type: s.type });
      record(s, 'done');
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      emit('step_failed', { step: s.id, type: s.type, error, ...(s.required && { required: true }) });
      record(s, 'failed', error);
      if (s.required) {
        state.status = 'failed';
        return { item, state, events, path, failed };
      }
      failed.push(s.id);
    }
    if (options.only) break;
    i = goto === null ? null : (index.get(goto) ?? null);
  }

  state.status = 'done';
  state.current = null;
  return { item, state, events, path, failed };
}
