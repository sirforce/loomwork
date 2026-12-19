/**
 * The processing pipeline (spec 053): an ordered graph of steps every submission runs through.
 *
 * Steps run in order unless a branch (or a step's `next`) sends the submission elsewhere. A review step pauses
 * the submission until a person approves or rejects it; a delay step pauses it until a time. This module is pure:
 * email, HTTP, time and round-robin state come in through `PipelineDeps`, so the same code runs requests, the
 * queue worker and dry runs.
 */
import {
  evaluate, isValidEmail, validateCondition, PIPELINE_VARIABLE, pipelineExits, variableScopeAt, variablesAt, type VariableOption,
  resolveValue, resolveText, resolveUrlPath, resolveJson, resolveHeader, resolveEmails, captureOutputs,
  templateVariables, validateTemplate, isSecretName, maskUrlSecrets, maskJsonSecrets, cleanText, validateUrlPathTemplate, validateJsonValue, validateCapturePath, CAPTURE_MAX_NAMES, CAPTURE_VALUE_MAX,
  type Condition, type FormDefinition, type OutputValue, type VariableContext, type VariableScope,
} from '@loomwork-cms/forms';
import { randomUUID } from 'node:crypto';
import { newRunId, reviewConfig, reviewConfigProblems, sameEmail, signReviewToken, tally, type ReviewDecisionRecord } from './review.js';
import { generateSignature } from '../webhooks/signature.js';
import { actorInfo, PIPELINE_ACTOR } from './actor.js';
import { renderAutoreplyBody, renderAutoreplySubject } from './autoreply.js';
import { assertAutoreplyRecipient } from './autoreply-limit.js';
import { DEFAULT_STATUSES, type FormSettings } from './settings.js';

export const STEP_TYPES = ['notify', 'autoreply', 'webhook', 'hook', 'assign', 'update', 'branch', 'review', 'delay', 'end'] as const;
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
  /** `body`: the response text, when the step captures values from it (at most 64 KB is looked at). */
  postWebhook(url: string, body: string, headers: Record<string, string>): Promise<{ status: number; body?: string }>;
  sleep(ms: number): Promise<void>;
  /**
   * Spec 067: asks the HTTP gate or code hook a `hook` step names. Never throws: a hook that could not answer
   * comes back with `ok: false` and what its failure mode says to do.
   */
  callHook?(ref: HookStepRef, payload: { target: Record<string, unknown>; input: Record<string, unknown> }, options: { designed: boolean }): Promise<HookStepAnswer>;
  /** A counter for round-robin assignment (the position in the list is counter % list length). */
  roundRobinIndex(step: PipelineStep): Promise<number>;
  /** A link to the submission in the Admin UI, for reviewer emails; with `action`, a link that preselects an outcome (spec 068). */
  reviewLink?(submissionId: string, action?: { decide: string; t: string }): string | null;
  /** Spec 068: signs email action links. Without it, reviewers get the plain link. */
  tokenSecret?: string;
  /**
   * Spec 068: which of these addresses belong to people who can decide here (members with Editor or above), and
   * who the environment's Admins are. Null when it cannot be asked: the review then goes ahead unchecked.
   */
  checkReviewers?(emails: string[]): Promise<{ can: string[]; admins: string[] } | null>;
  /** Spec 068: send the response back to the respondent with a link that reopens the form. Says why when it cannot. */
  /** Spec 068: whether the Admins may be emailed about a held review now (at most one such email per form and hour) */
  heldMailAllowed?(): Promise<boolean>;
  requestChanges?(input: { step: string; comment: string; by: string; days: number }): Promise<{ sent: true } | { sent: false; reason: string }>;
  /** Recipients for notify steps that list none: the form's notify addresses, else the environment's. */
  defaultTo?: string[];
  /** Dry run: nothing is sent; review steps follow `decision` (default approve) and delays don't wait. */
  dryRun?: boolean;
  /** Dry run: what steps that capture values "received", by step id, so later steps can be tried (spec 066). */
  sampleOutputs?: Record<string, Record<string, OutputValue>>;
  /** Statuses a response of this form can have; a status taken from a variable must be one of them. */
  statuses?: string[];
}

export type HookStepRef = { gate: string } | { module: string };
export type HookStepAnswer =
  | { ok: true; name: string; allow: boolean; message?: string; patch?: Record<string, unknown> }
  | { ok: false; name: string; reason: 'timeout' | 'error' | 'missing'; error: string; allow: boolean };

/** Which hook a `hook` step names, or the problem with how it names one */
export function hookStepRef(config: Record<string, unknown> | undefined): HookStepRef | string {
  const gate = config?.gate;
  const module = config?.module;
  if ((gate === undefined) === (module === undefined)) return 'hook needs "gate" (an HTTP gate\'s id) or "module" (a code hook\'s name), not both';
  const value = gate ?? module;
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)) return `"${gate !== undefined ? 'gate' : 'module'}" is not a hook's id or name`;
  return gate !== undefined ? { gate: value } : { module: value };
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
  /** `changes` (spec 068): sent back to the respondent, waiting for them to send the form again */
  waiting?: 'review' | 'delay' | 'changes';
  current: string | null;
  resume_at?: string;
  review?: {
    step: string;
    reviewers: string[];
    requested_at: string;
    reminded_at?: string;
    reminder_hours?: number;
    /** Spec 068: this round's id (email links of another round do not fit), when its links stop working, and who has decided */
    run?: string;
    expires_at?: string;
    decisions?: ReviewDecisionRecord[];
    /**
     * The step's settings as they were when the round started. The round is decided by these: changing the step
     * while a response waits (its mode, its outcomes, where they lead) does not change a round in progress.
     */
    config?: Record<string, unknown>;
    /** Nobody who was asked can decide (or a quorum cannot be met): held for the environment's Admins */
    held?: string;
  };
  /** Spec 068: how many times each review step has sent the response back */
  rounds?: Record<string, number>;
  changes?: { step: string; round: number; requested_at: string; by: string; comment: string; expires_at?: string };
  history: PipelineHistoryEntry[];
  /** Spec 066: values steps captured from a response, by step id. Untrusted data, escaped wherever it is used. */
  outputs?: Record<string, Record<string, OutputValue>>;
  /** Spec 066: what review steps decided, by step id. */
  reviews?: Record<string, { decision: string; comment?: string; by: string; decisions?: ReviewDecisionRecord[] }>;
}

export interface PipelineEvent {
  type: string;
  data: Record<string, unknown>;
}

export interface ReviewDecision {
  /** An outcome id: `approve`, `reject`, `request_changes` or one of the step's own (spec 068) */
  decision: string;
  actor: string;
  comment?: string;
  super_admin?: boolean;
  /** Not one of the round's reviewers (a super admin, the write key): ends the step with this outcome */
  override?: boolean;
}

export interface RunOptions {
  /** Start (or resume) at this step. */
  from?: string;
  /** The saved state, when resuming. */
  state?: PipelineState;
  /** Continue a paused review with this decision (or, in a dry run, what every review decides). */
  decision?: ReviewDecision;
  /** Dry run (spec 068): the outcome each review step ends with, by step id */
  decisions?: Record<string, string>;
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
  /** Dry run (spec 066): what every template of each step resolved to, in the order the steps ran. */
  resolved?: Array<Record<string, unknown>>;
  /** Spec 068: a decision that was not applied, and why (a request for changes that could not be sent) */
  refused?: { code: 'CHANGES_NOT_SENT'; reason: string };
}

// =============================================================================
// Validation
// =============================================================================

const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const EMAIL = { test: (s: string) => isValidEmail(s) };
const NAME = /^[a-z][a-z0-9_]{0,39}$/i;
const HEADER_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
/** Headers a step may not set: ours (signature, delivery), and those that describe the connection or the body. */
const BLOCKED_HEADERS = new Set(['host', 'content-length', 'content-type', 'transfer-encoding', 'connection', 'cookie', 'te', 'upgrade', 'keep-alive', 'proxy-authorization', 'proxy-connection', 'trailer', 'expect', 'user-agent']);
export const MAX_HEADERS = 20;
/** A designed webhook body may not be larger than this once filled (a template can repeat {all_fields}) */
export const MAX_WEBHOOK_BODY = 256 * 1024;
const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const HAS_LINE_BREAK = /[\r\n\u000b\u000c\u0085\u2028\u2029]/;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Where a step can go next: the shared graph rules (also used by the designer and the variables route). */
const exits = (steps: PipelineStep[], i: number): Array<string | null> => pipelineExits(steps, i);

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

  // What each step may refer to: outputs and decisions of steps that can have run before it (spec 066)
  const scopeOf = (i: number): VariableScope => variableScopeAt(steps, def, steps[i]!.id);

  const target = (s: PipelineStep, what: string, t: unknown) => {
    if (t !== undefined && t !== null && !ids.has(String(t))) errors.push(`${s.id}: ${what} "${String(t)}" is not a step`);
  };
  /** A piece of text that may hold variables. */
  /** `prose`: a subject, a body, instructions. There a bare {word} that is no field is text, as it always was. */
  const text = (s: PipelineStep, scope: VariableScope, v: unknown, what: string, prose = false) => {
    if (v === undefined || v === null) return;
    if (typeof v !== 'string') return void errors.push(`${s.id}: ${what} must be text`);
    for (const e of validateTemplate(v, scope, { prose })) errors.push(`${s.id}: ${what}: ${e}`);
  };
  const condition = (s: PipelineStep, scope: VariableScope, c: unknown) => {
    if (c === undefined) return;
    if (!c || typeof c !== 'object') return void errors.push(`${s.id}: condition must be an object`);
    errors.push(...validateCondition(c as Condition, keys, s.id, { pipeline: true }));
    const walk = (x: unknown, depth: number) => {
      if (!x || typeof x !== 'object' || depth > 12) return;
      const node = x as { all?: unknown; any?: unknown; field?: unknown; op?: unknown; value?: unknown };
      const items = Array.isArray(node.all) ? node.all : Array.isArray(node.any) ? node.any : null;
      if (items) return items.forEach((y) => walk(y, depth + 1));
      if (typeof node.field === 'string' && PIPELINE_VARIABLE.test(node.field) && node.field !== '$submission.status') {
        for (const e of validateTemplate(`{${node.field.slice(1)}}`, scope)) errors.push(`${s.id}: condition: ${e}`);
      }
      if (['gt', 'gte', 'lt', 'lte'].includes(String(node.op))) {
        const n = typeof node.value === 'number' ? node.value : typeof node.value === 'string' && node.value.trim() !== '' ? Number(node.value) : NaN;
        if (Number.isNaN(n)) errors.push(`${s.id}: condition: "${String(node.op)}" needs a number to compare "${String(node.field)}" with`);
      }
    };
    walk(c, 1);
  };
  /** Addresses: fixed ones (several may be listed with commas), or text with variables that resolves to one. */
  const recipients = (s: PipelineStep, scope: VariableScope, v: unknown, what: string) => {
    for (const r of list(v)) {
      if (typeof r !== 'string') {
        errors.push(`${s.id}: "${String(r)}" is not an email address or a {field} merge tag (${what})`);
        continue;
      }
      if (templateVariables(r).length) {
        for (const e of validateTemplate(r, scope)) errors.push(`${s.id}: ${what}: ${e}`);
        continue;
      }
      for (const part of r.split(/[,;]/).map((p) => p.trim())) {
        if (!EMAIL.test(part)) errors.push(`${s.id}: "${part || r}" is not an email address or a {field} merge tag (${what})`);
      }
    }
  };

  for (const [i, s] of steps.entries()) {
    if (!(STEP_TYPES as readonly string[]).includes(s.type)) {
      errors.push(`${s.id}: unknown step type "${String(s.type)}"`);
      continue;
    }
    const c = s.config ?? {};
    const scope = scopeOf(i);
    condition(s, scope, s.when);
    target(s, 'next', s.next);
    switch (s.type) {
      case 'notify':
        recipients(s, scope, c.to, 'to');
        recipients(s, scope, c.cc, 'cc');
        text(s, scope, c.subject, 'subject', true);
        text(s, scope, c.body, 'body', true);
        break;
      case 'autoreply':
        if (!str(c.email_field)) errors.push(`${s.id}: autoreply needs email_field`);
        else if (!def.fields.some((f) => f.key === c.email_field && f.type === 'email')) errors.push(`${s.id}: email_field "${String(c.email_field)}" is not an email field`);
        break;
      case 'hook':
      case 'webhook': {
        if (s.type === 'hook') {
          const ref = hookStepRef(c);
          if (typeof ref === 'string') errors.push(`${s.id}: ${ref}`);
          for (const key of Object.keys(c)) if (!['gate', 'module', 'body', 'capture'].includes(key)) errors.push(`${s.id}: a hook step has no "${key}"`);
          if (c.body !== undefined && c.body !== null && !obj(c.body)) errors.push(`${s.id}: body must be an object`);
          for (const name of Object.keys(obj(c.capture) ?? {})) if (name === 'allow' || name === 'message') errors.push(`${s.id}: capture ${name}: a hook step always gives "allow" and "message"; choose another name`);
        } else {
          const url = str(c.url) ?? '';
          if (!/^https?:\/\/[^\s]+$/i.test(url)) errors.push(`${s.id}: webhook url must be http(s)`);
          else {
            for (const e of validateUrlPathTemplate(url)) errors.push(`${s.id}: url: ${e}`);
            text(s, scope, url, 'url');
          }
          for (const inc of list(c.include)) if (inc !== 'answers' && inc !== 'meta') errors.push(`${s.id}: include may list "answers" and "meta"`);
        }
        if (s.type === 'webhook' && c.headers !== undefined) {
          const headers = obj(c.headers);
          if (!headers) errors.push(`${s.id}: headers must be an object of name and value`);
          else {
            if (Object.keys(headers).length > MAX_HEADERS) errors.push(`${s.id}: at most ${MAX_HEADERS} headers`);
            for (const [name, value] of Object.entries(headers)) {
              if (!HEADER_NAME.test(name)) errors.push(`${s.id}: "${name}" is not a header name (letters, digits and hyphens)`);
              else if (BLOCKED_HEADERS.has(name.toLowerCase()) || /^x-loomwork-/i.test(name)) errors.push(`${s.id}: the header ${name} is set by Loomwork and cannot be changed`);
              if (typeof value !== 'string' || value.length > 1000) errors.push(`${s.id}: header ${name}: the value must be text of at most 1,000 characters`);
              else if (HAS_LINE_BREAK.test(value)) errors.push(`${s.id}: header ${name}: a header value cannot contain a line break`);
              else text(s, scope, value, `header ${name}`);
            }
          }
        }
        if (c.body !== undefined && c.body !== null) {
          const problems = validateJsonValue(c.body);
          for (const e of problems) errors.push(`${s.id}: body: ${e}`);
          if (!problems.length) {
            const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
            for (const t of strings(c.body)) text(s, scope, t, 'body');
            if (JSON.stringify(c.body).length > 32_000) errors.push(`${s.id}: body: longer than 32,000 characters`);
          }
        }
        if (c.capture !== undefined) {
          const capture = obj(c.capture);
          if (!capture) errors.push(`${s.id}: capture must be an object of name and path`);
          else {
            if (Object.keys(capture).length > CAPTURE_MAX_NAMES) errors.push(`${s.id}: a step can capture at most ${CAPTURE_MAX_NAMES} values`);
            for (const [name, path] of Object.entries(capture)) {
              if (!NAME.test(name)) errors.push(`${s.id}: "${name}" is not a capture name (a letter, then letters, digits or _)`);
              for (const e of validateCapturePath(String(path))) errors.push(`${s.id}: capture ${name}: ${e}`);
            }
          }
        }
        break;
      }
      case 'assign': {
        const rr = list(c.round_robin);
        if (!str(c.to) && rr.length === 0) errors.push(`${s.id}: assign needs "to" or "round_robin"`);
        if (str(c.to)) {
          if (templateVariables(String(c.to)).length) text(s, scope, c.to, 'to');
          else if (!EMAIL.test(String(c.to))) errors.push(`${s.id}: "${String(c.to)}" is not an email address`);
        }
        for (const r of rr) if (typeof r !== 'string' || !EMAIL.test(r)) errors.push(`${s.id}: "${String(r)}" is not an email address`);
        break;
      }
      case 'update':
        if (c.due_in_hours !== undefined && !(num(c.due_in_hours)! > 0)) errors.push(`${s.id}: due_in_hours must be greater than 0`);
        text(s, scope, c.status, 'status');
        if (c.disposition !== null) text(s, scope, c.disposition, 'disposition');
        for (const t of [...list(c.tags_add), ...list(c.tags_remove)]) text(s, scope, t, 'tag');
        break;
      case 'branch': {
        const paths = list(c.paths) as Array<{ name?: string; when?: unknown; goto?: string }>;
        if (!paths.length) errors.push(`${s.id}: branch needs at least one path`);
        for (const p of paths) {
          condition(s, scope, p?.when);
          if (!p?.goto) errors.push(`${s.id}: every path needs goto`);
          else target(s, 'goto', p.goto);
        }
        target(s, 'otherwise', c.otherwise);
        break;
      }
      case 'review':
        if (!list(c.reviewers).length) errors.push(`${s.id}: review needs at least one reviewer`);
        for (const r of list(c.reviewers)) {
          if (typeof r === 'string' && templateVariables(r).length) text(s, scope, r, 'reviewers');
          else if (typeof r !== 'string' || !EMAIL.test(r)) errors.push(`${s.id}: reviewer "${String(r)}" is not an email address`);
        }
        text(s, scope, c.instructions, 'instructions', true);
        target(s, 'on_approve', c.on_approve);
        target(s, 'on_reject', c.on_reject);
        // Spec 068: modes, the step's own outcomes, request changes
        for (const problem of reviewConfigProblems(c, new Set(steps.map((x) => x.id)))) errors.push(`${s.id}: ${problem}`);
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
  // Spec 066: what earlier steps captured and decided travels with the state, across pauses and retries
  const outputs: NonNullable<PipelineState['outputs']> = { ...(options.state?.outputs ?? {}) };
  const reviews: NonNullable<PipelineState['reviews']> = { ...(options.state?.reviews ?? {}) };
  const state: PipelineState = {
    status: 'running',
    current: null,
    history: [...(options.state?.history ?? [])],
    ...(options.state?.outputs && { outputs }),
    ...(options.state?.reviews && { reviews }),
    ...(options.state?.rounds && { rounds: { ...options.state.rounds } }),
  };
  /** Dry run: what each step resolved */
  const resolved: Array<Record<string, unknown>> = [];
  const note = (s: PipelineStep, values: Record<string, unknown>) => {
    if (deps.dryRun) resolved.push({ step: s.id, ...values });
  };
  const result = (): RunResult => ({ item, state, events, path, failed, ...(deps.dryRun && { resolved }) });
  const index = new Map(steps.map((s, i) => [s.id, i]));
  const data = () => ({ answers: item.answers, hidden: item.hidden, score: item.score, formName: item.formName });
  /** Everything a variable can name. No settings, keys or environment: only the response and what steps produced. */
  const vars = (): VariableContext => ({
    def,
    answers: item.answers,
    hidden: item.hidden,
    score: item.score,
    form: { id: item.formId, key: item.formKey ?? null, name: item.formName },
    submission: { id: item.id, created_at: item.createdAt ?? null, status: item.status },
    outputs,
    reviews,
  });
  const text = (template: string, singleLine = false) => resolveText(template, vars(), { singleLine });
  const ctx = () => ({
    answers: item.answers,
    hidden: item.hidden,
    score: item.score,
    meta: item.meta,
    vars: (name: string) => (name === 'submission.status' ? item.status : resolveValue(name, vars()).value),
  });
  const at = () => deps.now().toISOString();
  const emit = (type: string, d: Record<string, unknown>) => events.push({ type, data: d });
  const record = (s: PipelineStep, result: PipelineHistoryEntry['result'], error?: string) =>
    state.history.push({ step: s.id, type: s.type, result, at: at(), ...(error && { error }) });
  const following = (i: number) => {
    const s = steps[i]!;
    return s.next !== undefined ? s.next : (steps[i + 1]?.id ?? null);
  };

  /**
   * Addresses for a step: fixed ones, and variables resolved to one address each. What is not an address is
   * dropped and named on the timeline (an answer cannot add recipients or headers).
   */
  const addresses = (s: PipelineStep, field: string, v: unknown): string[] => {
    const { valid, dropped } = resolveEmails(list(v), vars());
    if (dropped.length) emit('recipients_dropped', { step: s.id, field, dropped });
    return valid;
  };
  const nobody = (field: string) => new StepError(`no valid address was left in "${field}"`);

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
    // Variables fill the path and query only; the host is fixed text (spec 066)
    const target = resolveUrlPath(String(c.url), vars());
    if (!target.ok) throw new StepError(`webhook address: ${target.error}`);
    const url = target.url;
    const custom: Record<string, string> = {};
    for (const [name, template] of Object.entries(obj(c.headers) ?? {})) {
      const value = resolveHeader(String(template), vars());
      if (!value.ok) throw new StepError(`header ${name}: ${value.error}`);
      custom[name] = value.value;
    }
    const capture = obj(c.capture) as Record<string, string> | undefined;
    const include = list(c.include);
    const deliveryId = randomUUID();
    // A body the step designs is JSON filled value by value; otherwise the standard event envelope
    const designed = obj(c.body) ? resolveJson(c.body, vars()) : null;
    // What is written down about the call (timeline, dry run) never has a credential from the address
    const shownUrl = maskUrlSecrets(url);
    const body = JSON.stringify(
      designed ?? {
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
      }
    );
    if (body.length > MAX_WEBHOOK_BODY) throw new StepError('the body is larger than 256 KB once its variables are filled in');
    if (deps.dryRun) {
      const sample = capture ? { ...(deps.sampleOutputs?.[s.id] ?? {}) } : {};
      if (capture && Object.keys(sample).length) {
        outputs[s.id] = sample;
        state.outputs = outputs;
      }
      note(s, {
        url: shownUrl,
        headers: Object.fromEntries(Object.entries(custom).map(([k, v]) => [k, isSecretName(k) ? '[hidden]' : v])),
        body: designed === null ? null : maskJsonSecrets(designed),
        outputs: sample,
      });
      return emit('webhook_sent', { step: s.id, url: shownUrl, dry_run: true });
    }
    const attempts: Array<{ attempt: number; at: string; status?: number; error?: string }> = [];
    for (let attempt = 1; attempt <= WEBHOOK_ATTEMPTS; attempt++) {
      const timestamp = Math.floor(deps.now().getTime() / 1000);
      const headers: Record<string, string> = {
        ...custom,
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
          let captured: string[] | undefined;
          if (capture) {
            // Only from the attempt that succeeded. What comes back is untrusted: it is kept as data and escaped
            // like an answer wherever a later step uses it.
            const taken = res.body === undefined ? { outputs: {}, problems: ['the receiver sent no response body, so nothing was captured'] } : captureOutputs(res.body, capture);
            captured = Object.keys(taken.outputs);
            // What this run captured replaces what an earlier pass through the step captured (a loop)
            if (captured.length) outputs[s.id] = { ...taken.outputs };
            else delete outputs[s.id];
            if (Object.keys(outputs).length) state.outputs = outputs;
            else delete state.outputs;
            if (taken.problems.length) emit('capture_failed', { step: s.id, problems: taken.problems });
          }
          return emit('webhook_sent', { step: s.id, url: shownUrl, status: res.status, delivery: deliveryId, attempts, ...(captured && { captured }) });
        }
      } catch (e) {
        attempts.push({ attempt, at: at(), error: (e instanceof Error ? e.message : String(e)).slice(0, 300) });
      }
      if (attempt < WEBHOOK_ATTEMPTS) await deps.sleep(500 * 2 ** (attempt - 1));
    }
    const lastAttempt = attempts[attempts.length - 1]!;
    const last = lastAttempt.error ?? `HTTP ${lastAttempt.status}`;
    emit('webhook_failed', { step: s.id, url: shownUrl, error: last, delivery: deliveryId, attempts });
    throw new StepError(`webhook failed: ${last}`);
  }

  /**
   * Spec 067: a `hook` step asks one HTTP gate or code hook about the response. A refusal is an answer, not a
   * failure: the step records `allow` and `message` (and what it captures from the answer's `patch`) for the
   * steps after it, and a branch routes on them. `patch` changes nothing in the response.
   */
  async function hook(s: PipelineStep) {
    const c = s.config ?? {};
    const ref = hookStepRef(c);
    if (typeof ref === 'string') throw new StepError(ref);
    const capture = obj(c.capture) as Record<string, string> | undefined;
    const input = (obj(c.body) ? resolveJson(c.body, vars()) : { answers: item.answers, hidden: item.hidden, outputs }) as Record<string, unknown>;
    if (JSON.stringify(input).length > MAX_WEBHOOK_BODY) throw new StepError('the body is larger than 256 KB once its variables are filled in');
    const named = 'gate' in ref ? { gate: ref.gate } : { module: ref.module };
    const keep = (values: Record<string, OutputValue>) => {
      outputs[s.id] = values;
      state.outputs = outputs;
    };
    if (deps.dryRun) {
      const sample: Record<string, OutputValue> = { allow: true, message: '', ...(deps.sampleOutputs?.[s.id] ?? {}) };
      keep(sample);
      note(s, { hook: named, body: obj(c.body) ? maskJsonSecrets(input) : null, outputs: sample });
      return emit('hook_called', { step: s.id, ...named, allow: sample.allow, dry_run: true });
    }
    if (!deps.callHook) throw new StepError('hooks are not available here');
    const answer = await deps.callHook(ref, { target: { form: item.formKey ?? null, form_id: item.formId, submission_id: item.id, step: s.id }, input }, { designed: !!obj(c.body) });
    if (!answer.ok) {
      // The gate's failure mode already decided; the timeline says that it was not an answer
      keep({ allow: answer.allow, message: '' });
      return emit('hook_failed', { step: s.id, ...named, hook: answer.name, reason: answer.reason, error: answer.error.slice(0, 300), allow: answer.allow });
    }
    const values: Record<string, OutputValue> = { allow: answer.allow, message: cleanText(answer.message ?? '').slice(0, 500) };
    let problems: string[] = [];
    if (capture) {
      // What comes back is untrusted: kept as data, escaped like an answer wherever a later step uses it
      const taken = captureOutputs(JSON.stringify(answer.patch ?? {}), capture);
      for (const [name, value] of Object.entries(taken.outputs)) if (name !== 'allow' && name !== 'message') values[name] = value;
      problems = taken.problems;
    }
    keep(values);
    if (problems.length) emit('capture_failed', { step: s.id, problems });
    return emit('hook_called', { step: s.id, ...named, hook: answer.name, allow: answer.allow, ...(values.message && { message: values.message }), captured: Object.keys(values) });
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
        const cc = addresses(s, 'cc', c.cc);
        const given = list(c.to).length > 0;
        const named = given ? resolveEmails(list(c.to), vars()) : { valid: [], dropped: [] };
        if (named.dropped.length) emit('recipients_dropped', { step: s.id, field: 'to', dropped: named.dropped });
        // Nothing to go on (no list, or only variables with no value, such as an optional field left empty):
        // the form's own recipients, as before. Something was there and was not an address: that is a failure.
        const fallback = !given || (named.valid.length === 0 && named.dropped.length === 0);
        const to = fallback ? (deps.defaultTo ?? []) : named.valid;
        const subject = text(str(c.subject) ?? '[{form_name}] New response', true).slice(0, 250);
        const body = text(str(c.body) ?? '{all_fields}');
        note(s, { to, dropped: events.filter((e) => e.type === 'recipients_dropped' && e.data.step === s.id).flatMap((e) => e.data.dropped as string[]), cc, subject, body });
        if (!fallback && !to.length) throw nobody('to');
        return email(s, { to, ...(cc.length && { cc }), ...(item.respondentEmail && { replyTo: item.respondentEmail }), subject, text: body });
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
      case 'hook':
        return hook(s);
      case 'assign': {
        const rr = list(c.round_robin).filter((x): x is string => typeof x === 'string');
        const named = str(c.to) ? addresses(s, 'to', [c.to])[0] : undefined;
        if (str(c.to) && !named) throw nobody('to');
        const to = named ?? (rr.length ? rr[(await deps.roundRobinIndex(s)) % rr.length]! : null);
        note(s, { to });
        if (to && to !== item.assignee) {
          emit('assigned', { step: s.id, from: item.assignee, to });
          item.assignee = to;
        }
        return;
      }
      case 'update': {
        // Values may come from variables: one line each, and a status must be one the form has
        const one = (v: unknown, max: number) => (typeof v === 'string' ? text(v, true).trim().slice(0, max) : '');
        const status = one(c.status, 40);
        const disposition = c.disposition === null ? null : one(c.disposition, 100);
        const tags = (v: unknown) => [...new Set(list(v).map((t) => one(t, 50)).filter(Boolean))];
        note(s, { status: status || null, disposition, tags_add: tags(c.tags_add), tags_remove: tags(c.tags_remove) });
        if (status) {
          if (templateVariables(String(c.status)).length && !(deps.statuses ?? DEFAULT_STATUSES).includes(status)) throw new StepError(`"${status}" is not a status of this form`);
          setStatus(s, status);
        }
        if (c.disposition !== undefined && (disposition || null) !== item.disposition && (disposition || c.disposition === null)) {
          emit('disposition_set', { step: s.id, from: item.disposition, to: disposition || null });
          item.disposition = disposition || null;
        }
        const add = tags(c.tags_add).filter((t) => !item.tags.includes(t));
        const remove = tags(c.tags_remove);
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
    if (!s) return { ...result(), state: { ...state, status: 'failed', current: null } };
    const round = options.state.review;
    // The round's own settings (see PipelineState.review.config); rounds started before that was kept use the step's
    const cfg = reviewConfig(round.config ?? s.config);
    const chosen = cfg.outcomes.find((o) => o.id === options.decision!.decision);
    if (!chosen) return { ...result(), state: { ...state, status: 'failed', current: s.id } };
    const comment = options.decision.comment ? cleanText(options.decision.comment).slice(0, CAPTURE_VALUE_MAX) : undefined;
    const decisions: ReviewDecisionRecord[] = [
      ...(round.decisions ?? []),
      { by: options.decision.actor, outcome: chosen.id, ...(comment && { comment }), at: at(), ...(options.decision.super_admin && { super_admin: true as const }), ...(options.decision.override && { override: true as const }) },
    ];
    // Every individual decision is on the timeline, whatever it adds up to (not one that could not be applied)
    const noteDecision = () => emit('review_decided', { step: s.id, actor: options.decision!.actor, outcome: chosen.id, ...(comment && { comment }), ...(options.decision!.super_admin && { super_admin: true }), ...(options.decision!.override && { override: true }), decided: decisions.length, of: round.reviewers.length });
    const final = tally(cfg.mode, round.reviewers, decisions);
    if (final === null) {
      noteDecision();
      // A chain that is not finished: keep waiting for the others
      state.status = 'paused';
      state.waiting = 'review';
      state.current = s.id;
      state.review = { ...round, decisions };
      return result();
    }
    const outcome = cfg.outcomes.find((o) => o.id === final)!;
    let t: string | null;
    if (outcome.kind === 'request_changes') {
      const rounds = { ...(options.state.rounds ?? {}) };
      const used = rounds[s.id] ?? 0;
      if (used >= cfg.changes!.maxRounds) {
        // The limit: no more rounds. The response takes the path set for that (the reject path unless one is named)
        noteDecision();
        emit('changes_limit_reached', { step: s.id, actor: options.decision.actor, rounds: used });
        // The step has ended, like any other outcome
        emit('decided', { step: s.id, actor: options.decision.actor, outcome: 'request_changes', limit_reached: true });
        reviews[s.id] = { decision: 'request_changes', ...(comment && { comment }), by: options.decision.actor, decisions };
        state.reviews = reviews;
        record(s, 'done');
        t = cfg.changes!.afterLimit ?? cfg.outcomes.find((o) => o.id === 'reject')!.goto ?? following(r!);
      } else {
        const sent = deps.requestChanges ? await deps.requestChanges({ step: s.id, comment: comment ?? '', by: options.decision.actor, days: cfg.linkDays }) : { sent: false as const, reason: 'sending a response back is not available here' };
        if (!sent.sent) {
          // Nothing changed: the review still waits, without this decision, and whoever asked is told
          emit('changes_not_sent', { step: s.id, actor: options.decision.actor, reason: sent.reason });
          state.status = 'paused';
          state.waiting = 'review';
          state.current = s.id;
          state.review = { ...round };
          return { ...result(), refused: { code: 'CHANGES_NOT_SENT' as const, reason: sent.reason } };
        }
        noteDecision();
        rounds[s.id] = used + 1;
        state.rounds = rounds;
        emit('changes_requested', { step: s.id, actor: options.decision.actor, comment: comment ?? '', round: used + 1, of: cfg.changes!.maxRounds });
        record(s, 'waiting');
        state.status = 'paused';
        state.waiting = 'changes';
        state.current = s.id;
        delete state.review;
        state.changes = { step: s.id, round: used + 1, requested_at: at(), by: options.decision.actor, comment: comment ?? '', expires_at: new Date(deps.now().getTime() + cfg.linkDays * 86_400_000).toISOString() };
        return result();
      }
    } else {
      noteDecision();
      emit(outcome.kind === 'approve' ? 'approved' : outcome.kind === 'reject' ? 'rejected' : 'decided', { step: s.id, actor: options.decision.actor, outcome: outcome.id, ...(outcome.kind === 'custom' && { label: outcome.label }), ...(comment && { comment }), ...(decisions.length > 1 && { decisions: decisions.length }) });
      reviews[s.id] = { decision: outcome.id, ...(comment && { comment }), by: options.decision.actor, ...(decisions.length > 1 && { decisions }) };
      state.reviews = reviews;
      record(s, 'done');
      t = outcome.goto ?? following(r!);
    }
    if (item.status === 'in_review') setStatus(s, 'in_progress');
    i = t === null ? null : (index.get(t) ?? null);
  } else if (options.from !== undefined) {
    i = index.get(options.from) ?? null;
    if (i === null) return { ...result(), state: { ...state, status: 'failed', current: options.from } };
  }

  // --- Run ----------------------------------------------------------------------------
  let transitions = 0;
  while (i !== null) {
    if (++transitions > MAX_TRANSITIONS) {
      state.status = 'failed';
      state.current = steps[i]!.id;
      emit('step_failed', { step: steps[i]!.id, error: 'too many steps (loop)' });
      return result();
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
      const reviewers = addresses(s, 'reviewers', c.reviewers);
      emit('step_started', { step: s.id, type: s.type });
      // Nobody to ask (a variable gave no address). The review is still required: the response waits, marked as
      // having no reviewer, for someone with access to decide in the inbox. It never moves on by itself, or
      // leaving a field empty would be a way past the review.
      const unassigned = reviewers.length === 0;
      if (unassigned) emit('review_unassigned', { step: s.id, reason: 'no valid address was left in "reviewers"' });
      const cfg = reviewConfig(c);
      if (deps.dryRun) {
        const wanted = options.decisions?.[s.id] ?? options.decision?.decision ?? 'approve';
        const outcome = cfg.outcomes.find((o) => o.id === wanted) ?? cfg.outcomes[0]!;
        note(s, { reviewers, ...(str(c.instructions) && { instructions: text(String(c.instructions)) }), outcome: outcome.id, mode: cfg.mode.kind === 'quorum' ? `quorum of ${cfg.mode.quorum}` : cfg.mode.kind });
        if (outcome.kind === 'request_changes') {
          emit('changes_requested', { step: s.id, dry_run: true });
          record(s, 'waiting');
          state.status = 'paused';
          state.waiting = 'changes';
          return result();
        }
        reviews[s.id] = { decision: outcome.id, ...(options.decision?.comment && { comment: cleanText(options.decision.comment).slice(0, CAPTURE_VALUE_MAX) }), by: options.decision?.actor ?? 'reviewer@example.com' };
        state.reviews = reviews;
        emit(outcome.kind === 'approve' ? 'approved' : outcome.kind === 'reject' ? 'rejected' : 'decided', { step: s.id, outcome: outcome.id, dry_run: true });
        record(s, 'done');
        goto = outcome.goto ?? goto;
        i = goto === null ? null : (index.get(goto) ?? null);
        continue;
      }
      setStatus(s, 'in_review');
      const due = num(c.due_in_hours);
      if (due !== undefined && due > 0) item.dueAt = hoursFrom(deps.now(), due);
      const round = (state.rounds?.[s.id] ?? 0) + 1;
      emit('review_requested', { step: s.id, reviewers, ...(unassigned && { unassigned: true }), ...(round > 1 && { round }), ...(str(c.instructions) && { instructions: c.instructions }) });

      // Spec 068: can the people who were asked decide here? Only the Admin UI knows who is a member.
      let held: string | undefined;
      if (!unassigned && deps.checkReviewers) {
        const answer = await deps.checkReviewers(reviewers).catch(() => null);
        if (!answer) emit('reviewers_unchecked', { step: s.id });
        else {
          const able = reviewers.filter((r) => answer.can.some((a) => sameEmail(a, r)));
          const needed = cfg.mode.kind === 'all' ? reviewers.length : cfg.mode.kind === 'quorum' ? cfg.mode.quorum : 1;
          if (able.length < needed) {
            held = able.length === 0 ? 'none of the reviewers can decide in this environment' : `only ${able.length} of the ${needed} reviewers needed can decide in this environment`;
            // A visitor who names a stranger as reviewer, over and over, must not be a way to write to the Admins
            // over and over: one email per form and hour. Every hold is on the timeline and in the inbox.
            const mail = answer.admins.length > 0 && (deps.heldMailAllowed ? await deps.heldMailAllowed().catch(() => false) : true);
            emit('review_held', { step: s.id, reason: held, reviewers, mailed: mail });
            if (mail) {
              try {
                await email(s, {
                  to: answer.admins,
                  subject: `${text('[{form_name}] A review is held: ', true)}${cleanText(s.name ?? 'a response', true)}`.slice(0, 250),
                  text: [
                    `A response is waiting at the review step "${cleanText(s.name ?? s.id, true)}", and ${held}.`,
                    'A reviewer must be a member with the Editor role or above. Invite the reviewers, or change the step.',
                    ...((deps.reviewLink?.(item.id) ?? null) ? ['', `The response: ${deps.reviewLink!(item.id)}`] : []),
                  ].join('\n'),
                });
              } catch {
                // The hold is on the timeline either way
              }
            }
          }
        }
      }

      const run = newRunId();
      const expires = new Date(deps.now().getTime() + cfg.linkDays * 86_400_000);
      const plain = deps.reviewLink?.(item.id) ?? null;
      const lead = str(c.instructions) ? text(String(c.instructions)) : 'A response is waiting for your review.';
      // One email per reviewer: each person's links are theirs alone
      for (const reviewer of unassigned ? [] : reviewers) {
        const links = deps.tokenSecret && plain
          ? cfg.outcomes.map((o) => `${o.label}: ${deps.reviewLink!(item.id, { decide: o.id, t: signReviewToken({ submissionId: item.id, step: s.id, run, email: reviewer, outcome: o.id }, expires, deps.tokenSecret!) })}`)
          : [];
        try {
          await email(s, {
            to: [reviewer],
            // The step's name is the author's text, appended as it is: it is not a template
            subject: `${text('[{form_name}] Review needed: ', true)}${cleanText(s.name ?? 'a response', true)}`.slice(0, 250),
            text: [
              lead,
              '',
              text('{all_fields}'),
              ...(links.length
                ? ['', 'Choose what to do. Each link opens the response and asks you to confirm; nothing is decided by opening it.', ...links, '', `These links are for ${reviewer} and work until ${expires.toISOString().slice(0, 10)}.`]
                : plain
                  ? ['', `Decide here: ${plain}`]
                  : []),
            ].join('\n'),
          });
        } catch {
          // The review still waits; the failed email is on the timeline
        }
      }
      record(s, 'waiting');
      state.status = 'paused';
      state.waiting = 'review';
      delete state.changes;
      state.review = {
        step: s.id,
        reviewers,
        requested_at: at(),
        run,
        expires_at: expires.toISOString(),
        decisions: [],
        config: c,
        ...(held && { held }),
        ...(num(c.reminder_hours) !== undefined && { reminder_hours: num(c.reminder_hours)! }),
      };
      return result();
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
      return result();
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
        return result();
      }
      failed.push(s.id);
    }
    if (options.only) break;
    i = goto === null ? null : (index.get(goto) ?? null);
  }

  state.status = 'done';
  state.current = null;
  return result();
}

/** Spec 066: the variables each step of a pipeline may use, by step id. What the designer's picker shows. */
export function pipelineVariables(steps: PipelineStep[], def: FormDefinition): Record<string, VariableOption[]> {
  return Object.fromEntries(steps.filter((s) => s && typeof s === 'object' && typeof s.id === 'string').map((s) => [s.id, variablesAt(steps, def, s.id)]));
}
