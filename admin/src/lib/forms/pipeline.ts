/**
 * The processing pipeline as the designer edits it (spec 053): step catalog,
 * validation on save (the same rules the API enforces), the graph the canvas
 * draws, and a dry run that shows the path a sample entry would take. The dry
 * run is computed here with the engine; it sends no email and calls no webhook.
 */
import {
  cleanAnswers,
  evaluate,
  isSecretName,
  maskJsonSecrets,
  maskUrlSecrets,
  resolveEmails,
  resolveHeader,
  resolveJson,
  resolveText,
  resolveUrlPath,
  resolveValue,
  score as scoreOf,
  validateCondition,
  type Condition,
  reviewConfig,
  reviewConfigProblems,
  type FormDefinition,
  type OutputValue,
  type VariableContext,
} from '@loomwork-cms/forms';
import type { BranchPath, Pipeline, PipelineStep, PipelineStepType } from './types';

export const MAX_PIPELINE_STEPS = 50;
const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;

export interface StepTypeInfo {
  type: PipelineStepType;
  label: string;
  description: string;
  automated: boolean;
}

export const STEP_TYPES: StepTypeInfo[] = [
  { type: 'notify', label: 'Send notification', description: 'Email your team through Resend', automated: true },
  { type: 'autoreply', label: 'Auto-reply', description: 'Confirmation email to the respondent', automated: true },
  { type: 'webhook', label: 'Webhook', description: 'Signed JSON POST to another system', automated: true },
  { type: 'hook', label: 'Ask a hook', description: 'Ask an HTTP gate or code hook, and route on its answer', automated: true },
  { type: 'assign', label: 'Assign', description: 'Set an owner, or rotate between people', automated: true },
  { type: 'update', label: 'Update entry', description: 'Status, disposition, tags or due date', automated: true },
  { type: 'branch', label: 'Branch', description: 'Route by answers, score or source', automated: true },
  { type: 'review', label: 'Review', description: 'Pause until the reviewers decide', automated: false },
  { type: 'delay', label: 'Delay', description: 'Wait a number of hours', automated: true },
  { type: 'end', label: 'End', description: 'Stop the pipeline', automated: true },
];

export const stepTypeInfo = (t: PipelineStepType) => STEP_TYPES.find((x) => x.type === t)!;

export function defaultConfig(type: PipelineStepType, def?: FormDefinition): Record<string, unknown> {
  const emailField = def?.fields.find((f) => f.type === 'email')?.key;
  switch (type) {
    case 'notify':
      return { to: [], cc: [], subject: 'New response: {form_name}', body: '{all_fields}' };
    case 'autoreply':
      return { email_field: emailField ?? '', subject: 'Thanks for getting in touch', body: 'Hi,\n\nWe received your message and will reply soon.\n\n{all_fields}' };
    case 'webhook':
      return { url: '', secret: '', include: ['answers', 'meta'] };
    case 'hook':
      return { gate: '' };
    case 'assign':
      return { to: '', round_robin: [] };
    case 'update':
      return { status: '', disposition: '', tags_add: [], tags_remove: [] };
    case 'branch':
      return { paths: [], otherwise: '' };
    case 'review':
      return { reviewers: [], instructions: '', due_in_hours: 48, on_approve: '', on_reject: '' };
    case 'delay':
      return { hours: 24 };
    case 'end':
      return {};
  }
}

export function newStep(type: PipelineStepType, pipeline: Pipeline, def?: FormDefinition): PipelineStep {
  const taken = new Set(pipeline.steps.map((s) => s.id));
  let n = 1;
  while (taken.has(`${type}-${n}`)) n++;
  return { id: `${type}-${n}`, name: stepTypeInfo(type).label, type, config: defaultConfig(type, def) };
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : typeof v === 'string' && v ? [v] : []);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Every edge out of a step: { to, label }. An empty target means "the following step". */
export function edgesOf(step: PipelineStep, steps: PipelineStep[]): Array<{ to: string | null; label: string; kind: 'next' | 'path' | 'otherwise' | 'approve' | 'reject' | 'outcome'; outcome?: string }> {
  const i = steps.findIndex((s) => s.id === step.id);
  const following = steps[i + 1]?.id ?? null;
  const target = (t: unknown) => (typeof t === 'string' && t ? t : following);
  if (step.type === 'end') return [];
  if (step.type === 'branch') {
    const paths = (step.config.paths as BranchPath[] | undefined) ?? [];
    return [
      ...paths.map((p, n) => ({ to: target(p.goto), label: p.name || `Path ${n + 1}`, kind: 'path' as const })),
      { to: target(step.config.otherwise), label: 'Otherwise', kind: 'otherwise' as const },
    ];
  }
  if (step.type === 'review') {
    // Spec 068: the step's own outcomes, and where a response goes when it cannot be sent back again
    const cfg = reviewConfig(step.config);
    return [
      { to: target(step.config.on_approve ?? step.next), label: 'Approved', kind: 'approve', outcome: 'approve' },
      { to: target(step.config.on_reject), label: 'Rejected', kind: 'reject', outcome: 'reject' },
      ...cfg.outcomes.filter((o) => o.kind === 'custom').map((o) => ({ to: target(o.goto), label: o.label, kind: 'outcome' as const, outcome: o.id })),
      ...(cfg.changes ? [{ to: target(cfg.changes.afterLimit ?? step.config.on_reject), label: 'Changes: limit reached', kind: 'outcome' as const, outcome: 'request_changes' }] : []),
    ];
  }
  return [{ to: target(step.next), label: 'Next', kind: 'next' }];
}

export interface PipelineProblem {
  step?: string;
  message: string;
}

/** A fixed address (several with commas), or text that holds a variable (spec 066). */
const addressOrVariable = (value: string): boolean => /\{[a-z_$][a-z0-9_.]*(?::label)?\}/i.test(value) || value.split(/[,;]/).map((p) => p.trim()).every((p) => EMAIL.test(p));

/** The checks the API runs on save, plus per-step config checks for the designer. */
export function validatePipeline(pipeline: Pipeline, def: FormDefinition): PipelineProblem[] {
  const problems: PipelineProblem[] = [];
  const steps = pipeline.steps ?? [];
  const ids = new Set<string>();
  if (steps.length > MAX_PIPELINE_STEPS) problems.push({ message: `At most ${MAX_PIPELINE_STEPS} steps` });
  for (const s of steps) {
    if (!ID.test(s.id)) problems.push({ step: s.id, message: 'Step id must use letters, digits, - or _' });
    if (ids.has(s.id)) problems.push({ step: s.id, message: `Duplicate step id "${s.id}"` });
    ids.add(s.id);
  }
  const keys = new Set(def.fields.map((f) => f.key));
  const cond = (c: Condition | undefined, step: string, where: string) => {
    if (!c) return;
    for (const m of validateCondition(c, keys, where, { pipeline: true })) problems.push({ step, message: m });
  };
  const target = (step: string, t: unknown, what: string) => {
    if (typeof t === 'string' && t && !ids.has(t)) problems.push({ step, message: `${what} goes to "${t}", which is not a step` });
    if (t === step) problems.push({ step, message: `${what} goes back to this same step` });
  };

  for (const s of steps) {
    const c = s.config ?? {};
    cond(s.when, s.id, 'Run only when');
    target(s.id, s.next, 'Next');
    switch (s.type) {
      case 'notify': {
        // No recipients means the environment's default address (settings.forms.notify_to)
        const to = list(c.to);
        for (const a of [...to, ...list(c.cc)]) if (!addressOrVariable(a)) problems.push({ step: s.id, message: `"${a}" is not an email address or a variable` });
        if (!String(c.subject ?? '').trim()) problems.push({ step: s.id, message: 'Add a subject' });
        break;
      }
      case 'autoreply': {
        const f = def.fields.find((x) => x.key === c.email_field);
        if (!f) problems.push({ step: s.id, message: 'Choose the email field to reply to' });
        else if (f.type !== 'email') problems.push({ step: s.id, message: `"${f.key}" is not an email field` });
        if (!String(c.subject ?? '').trim()) problems.push({ step: s.id, message: 'Add a subject' });
        break;
      }
      case 'webhook':
        if (!/^https?:\/\/[^\s]+$/i.test(String(c.url ?? ''))) problems.push({ step: s.id, message: 'Enter an http(s) URL' });
        break;
      case 'hook':
        if (!String(c.gate ?? c.module ?? '').trim()) problems.push({ step: s.id, message: 'Choose the gate or code hook to ask' });
        break;
      case 'assign': {
        const rr = list(c.round_robin);
        if (!c.to && !rr.length) problems.push({ step: s.id, message: 'Choose who to assign to' });
        if (c.to && !addressOrVariable(String(c.to))) problems.push({ step: s.id, message: `"${String(c.to)}" is not an email address or a variable` });
        for (const a of rr) if (!EMAIL.test(a)) problems.push({ step: s.id, message: `"${a}" is not an email address` });
        break;
      }
      case 'update':
        if (!c.status && !c.disposition && !list(c.tags_add).length && !list(c.tags_remove).length && !c.due_in_hours) {
          problems.push({ step: s.id, message: 'Choose at least one change' });
        }
        break;
      case 'branch': {
        const paths = (c.paths as BranchPath[] | undefined) ?? [];
        if (!paths.length) problems.push({ step: s.id, message: 'Add at least one path' });
        paths.forEach((p, n) => {
          cond(p.when, s.id, `Path "${p.name || n + 1}"`);
          target(s.id, p.goto, `Path "${p.name || n + 1}"`);
        });
        target(s.id, c.otherwise, 'Otherwise');
        break;
      }
      case 'review':
        if (!list(c.reviewers).length) problems.push({ step: s.id, message: 'Add at least one reviewer' });
        for (const a of list(c.reviewers)) if (!addressOrVariable(a)) problems.push({ step: s.id, message: `"${a}" is not an email address or a variable` });
        target(s.id, c.on_approve, 'Approve');
        target(s.id, c.on_reject, 'Reject');
        // Spec 068: the same checks the API makes on save
        for (const message of reviewConfigProblems(c, new Set(pipeline.steps.map((x) => x.id)))) problems.push({ step: s.id, message });
        break;
      case 'delay':
        if (!(Number(c.hours) > 0)) problems.push({ step: s.id, message: 'Wait at least 1 hour' });
        break;
    }
  }

  // Reachable cycles must pass through a review or a delay step
  for (const cycle of reachableCycles(steps)) {
    if (!cycle.some((id) => ['review', 'delay'].includes(steps.find((s) => s.id === id)!.type))) {
      problems.push({ step: cycle[0], message: `Loop with no review or delay: ${cycle.join(' → ')}` });
    }
  }
  return problems;
}

/** Strongly connected components with a cycle, reachable from the first step (Tarjan). */
export function reachableCycles(steps: PipelineStep[]): string[][] {
  if (!steps.length) return [];
  const ids = new Set(steps.map((s) => s.id));
  const adj = new Map(steps.map((s) => [s.id, edgesOf(s, steps).map((e) => e.to).filter((t): t is string => !!t && ids.has(t))]));
  const reach = new Set<string>();
  const stack = [steps[0]!.id];
  while (stack.length) {
    const n = stack.pop()!;
    if (reach.has(n)) continue;
    reach.add(n);
    stack.push(...(adj.get(n) ?? []));
  }
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const on = new Set<string>();
  const st: string[] = [];
  const out: string[][] = [];
  const strong = (v: string) => {
    idx.set(v, index);
    low.set(v, index++);
    st.push(v);
    on.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!idx.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (on.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
    }
    if (low.get(v) === idx.get(v)) {
      const comp: string[] = [];
      let w: string;
      do {
        w = st.pop()!;
        on.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1 || (adj.get(v) ?? []).includes(v)) out.push(comp.reverse());
    }
  };
  for (const id of reach) if (!idx.has(id)) strong(id);
  return out;
}

// ---------------------------------------------------------------------------
// Dry run
// ---------------------------------------------------------------------------

export interface DryRunSample {
  answers: Record<string, unknown>;
  hidden?: Record<string, string>;
  meta?: Record<string, string>;
  /** Review decisions to simulate, by step id (default: approve). */
  /** The outcome each review step ends with: approve, reject, request_changes or one of the step's own (spec 068) */
  decisions?: Record<string, string>;
  /** Spec 066: what steps that capture values "received", by step id and name */
  outputs?: Record<string, Record<string, string | number | boolean>>;
}

export interface DryRunEntry {
  step: string;
  name: string;
  type: PipelineStepType;
  outcome: 'ran' | 'skipped' | 'paused' | 'stopped';
  detail: string;
  /** Spec 066: what each template of the step resolved to, with the sample */
  resolved?: Array<{ label: string; value: string }>;
}

/** `form`: its name, or its name, key and id (what `{form.*}` and `{form_name}` resolve to). */
export function dryRun(pipeline: Pipeline, def: FormDefinition, sample: DryRunSample, form: string | { name?: string; key?: string; id?: string } = ''): DryRunEntry[] {
  const formInfo = typeof form === 'string' ? { name: form } : form;
  const steps = pipeline.steps ?? [];
  const answers = cleanAnswers(def, sample.answers, sample.hidden);
  const score = scoreOf(def, sample.answers, sample.hidden);
  // The same resolver the API uses, so what is shown here is what a real run would send (spec 066)
  const outputs: Record<string, Record<string, string | number | boolean>> = {};
  const reviews: Record<string, { decision: string; by: string }> = {};
  let status = 'new';
  const vars = (): VariableContext => ({
    def,
    answers,
    ...(sample.hidden && { hidden: sample.hidden }),
    score,
    form: formInfo,
    submission: { id: 'test', created_at: new Date(0).toISOString(), status },
    outputs,
    reviews,
  });
  const ctx = () => ({
    answers,
    ...(sample.hidden && { hidden: sample.hidden }),
    score,
    meta: sample.meta ?? {},
    vars: (name: string) => (name === 'submission.status' ? status : resolveValue(name, vars()).value),
  });
  const tpl = (t: unknown) => resolveText(String(t ?? ''), vars(), { singleLine: true });
  const row = (label: string, value: unknown) => ({ label, value: Array.isArray(value) ? value.join(', ') || '(none)' : String(value ?? '') || '(empty)' });
  const out: DryRunEntry[] = [];
  const seen = new Map<string, number>();
  let i = 0;
  while (i >= 0 && i < steps.length && out.length < 200) {
    const s = steps[i]!;
    const name = s.name || stepTypeInfo(s.type).label;
    const visits = (seen.get(s.id) ?? 0) + 1;
    seen.set(s.id, visits);
    if (visits > 3) {
      out.push({ step: s.id, name, type: s.type, outcome: 'stopped', detail: 'Stopped: this step repeats (a loop)' });
      break;
    }
    const go = (t: string | null) => (t ? steps.findIndex((x) => x.id === t) : -1);
    const edges = edgesOf(s, steps);
    if (s.when && !evaluate(s.when, ctx())) {
      out.push({ step: s.id, name, type: s.type, outcome: 'skipped', detail: 'Skipped: its condition did not match' });
      i = i + 1;
      continue;
    }
    const c = s.config ?? {};
    switch (s.type) {
      case 'notify': {
        const to = resolveEmails(list(c.to), vars());
        const cc = resolveEmails(list(c.cc), vars());
        const nobody = list(c.to).length > 0 && to.valid.length === 0 && to.dropped.length > 0;
        out.push({
          step: s.id, name, type: s.type, outcome: 'ran',
          detail: nobody ? 'Would fail: no valid address is left in "To"' : `Would email ${to.valid.join(', ') || 'the environment default address'}: "${tpl(c.subject)}"`,
          resolved: [
            row('To', to.valid),
            ...(to.dropped.length || cc.dropped.length ? [row('Dropped (not an address)', [...to.dropped, ...cc.dropped])] : []),
            ...(list(c.cc).length ? [row('Cc', cc.valid)] : []),
            row('Subject', tpl(c.subject)),
            row('Body', resolveText(String(c.body ?? '{all_fields}'), vars())),
          ],
        });
        break;
      }
      case 'autoreply':
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Would reply to ${String(answers[String(c.email_field)] ?? '(no address)')}: "${tpl(c.subject)}"` });
        break;
      case 'webhook': {
        const target = resolveUrlPath(String(c.url ?? ''), vars());
        const headers = Object.entries(isRecord(c.headers) ? c.headers : {}).map(([k, v]) => {
          const value = resolveHeader(String(v), vars());
          return row(`Header ${k}`, isSecretName(k) ? '[hidden]' : value.ok ? value.value : `Would fail: ${value.error}`);
        });
        const sample_ = isRecord(c.capture) ? (sample.outputs?.[s.id] ?? {}) : {};
        if (Object.keys(sample_).length) outputs[s.id] = sample_;
        out.push({
          step: s.id, name, type: s.type, outcome: 'ran',
          detail: target.ok ? `Would POST to ${maskUrlSecrets(target.url)}` : `Would fail: ${target.error}`,
          resolved: [
            ...headers,
            ...(isRecord(c.body) ? [row('Body', JSON.stringify(maskJsonSecrets(resolveJson(c.body, vars())), null, 2))] : [row('Body', 'The standard event envelope')]),
            ...(isRecord(c.capture) ? [row('Captures', Object.keys(c.capture).map((n) => `${n} = ${String(sample_[n] ?? '(no sample value)')}`))] : []),
          ],
        });
        break;
      }
      case 'hook': {
        // Spec 067: nothing is asked in a test run; the sample says what the hook "answered"
        const given = sample.outputs?.[s.id] ?? {};
        // A sample typed into a form is text: "false" means refused
        const answered: Record<string, OutputValue> = { message: '', ...given, allow: !(given.allow === false || given.allow === 'false') };
        outputs[s.id] = answered;
        const named = c.module ? `code hook ${String(c.module)}` : c.gate ? `HTTP gate ${String(c.gate)}` : '(no hook chosen)';
        out.push({
          step: s.id, name, type: s.type, outcome: 'ran',
          detail: `Would ask ${named}; the sample answer ${answered.allow ? 'allows' : 'refuses'}`,
          resolved: [
            row('Body', isRecord(c.body) ? JSON.stringify(maskJsonSecrets(resolveJson(c.body, vars())), null, 2) : 'The answers, hidden values and earlier steps\' outputs'),
            row('Outputs', Object.entries(answered).map(([n, v]) => `${n} = ${String(v === '' ? '(empty)' : v)}`)),
          ],
        });
        break;
      }
      case 'assign': {
        const to = c.to ? resolveEmails([c.to], vars()).valid[0] : undefined;
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: c.to && !to ? 'Would fail: no valid address is left in "Assign to"' : `Would assign to ${String(to || list(c.round_robin).join(' / ') || '(no one)')}` });
        break;
      }
      case 'update': {
        const one = (v: unknown, max: number) => (typeof v === 'string' ? tpl(v).trim().slice(0, max) : '');
        const tags = (v: unknown) => list(v).map((t) => one(t, 50)).filter(Boolean);
        const next = one(c.status, 40);
        if (next) status = next;
        const parts = [
          next && `status → ${next}`,
          one(c.disposition, 100) && `disposition → ${one(c.disposition, 100)}`,
          tags(c.tags_add).length && `add tags ${tags(c.tags_add).join(', ')}`,
          tags(c.tags_remove).length && `remove tags ${tags(c.tags_remove).join(', ')}`,
          c.due_in_hours && `due in ${c.due_in_hours} h`,
        ].filter(Boolean);
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Would set ${parts.join('; ') || 'nothing'}` });
        break;
      }
      case 'branch': {
        const paths = (c.paths as BranchPath[] | undefined) ?? [];
        const n = paths.findIndex((p) => p.when && evaluate(p.when, ctx()));
        const edge = n >= 0 ? edges[n]! : edges[edges.length - 1]!;
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Took "${edge.label}"` });
        i = go(edge.to);
        continue;
      }
      case 'review': {
        const cfg = reviewConfig(c);
        const decision = cfg.outcomes.find((o) => o.id === (sample.decisions?.[s.id] ?? 'approve')) ?? cfg.outcomes[0]!;
        const reviewers = resolveEmails(list(c.reviewers), vars());
        if (decision.kind === 'request_changes') {
          // Spec 068: the response goes back to the respondent, and the pipeline waits for them
          out.push({ step: s.id, name, type: s.type, outcome: 'paused', detail: `Waits for ${reviewers.valid.join(', ') || 'a reviewer'}; simulated: sent back to the respondent, and waits for them to send the form again` });
          return out;
        }
        const edge = edges.find((e) => e.outcome === decision.id) ?? edges[0]!;
        reviews[s.id] = { decision: decision.id, by: 'reviewer@example.com' };
        const simulated = decision.kind === 'approve' ? 'approved' : decision.kind === 'reject' ? 'rejected' : `“${decision.label}”`;
        out.push({
          step: s.id, name, type: s.type, outcome: 'paused',
          detail: reviewers.valid.length ? `Waits for ${reviewers.valid.join(', ')}; simulated: ${simulated}` : `Waits with no reviewer (no valid address is left in "Reviewers") until someone decides in the inbox; simulated: ${simulated}`,
          ...(reviewers.dropped.length && { resolved: [row('Dropped (not an address)', reviewers.dropped)] }),
        });
        i = go(edge.to);
        continue;
      }
      case 'delay':
        out.push({ step: s.id, name, type: s.type, outcome: 'paused', detail: `Waits ${Number(c.hours) || 0} hours` });
        break;
      case 'end':
        out.push({ step: s.id, name, type: s.type, outcome: 'stopped', detail: 'Pipeline ends' });
        return out;
    }
    i = go(edges[0]?.to ?? null);
  }
  return out;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------------------
// Merge tags
// ---------------------------------------------------------------------------

export interface MergeTag {
  tag: string;
  label: string;
  group: 'Fields' | 'Labels' | 'Form' | 'Hidden' | 'Response' | 'Earlier steps' | 'Reviews';
}

export function mergeTagsFor(def: FormDefinition): MergeTag[] {
  const inputs = def.fields.filter((f) => !['statement', 'heading', 'section', 'hidden'].includes(f.type));
  return [
    ...inputs.map((f) => ({ tag: `{${f.key}}`, label: f.label || f.key, group: 'Fields' as const })),
    ...inputs.map((f) => ({ tag: `{${f.key}:label}`, label: `Label of ${f.label || f.key}`, group: 'Labels' as const })),
    { tag: '{all_fields}', label: 'All answers', group: 'Form' as const },
    { tag: '{score}', label: 'Score', group: 'Form' as const },
    { tag: '{form_name}', label: 'Form name', group: 'Form' as const },
    ...def.fields.filter((f) => f.type === 'hidden').map((f) => ({ tag: `{hidden.${f.key}}`, label: f.label || f.key, group: 'Hidden' as const })),
  ];
}

/** Move a step in the list (drag to reorder or the keyboard). */
export function moveStep(pipeline: Pipeline, id: string, index: number): Pipeline {
  const steps = pipeline.steps.slice();
  const i = steps.findIndex((s) => s.id === id);
  if (i < 0) return pipeline;
  const [s] = steps.splice(i, 1);
  steps.splice(Math.max(0, Math.min(index, steps.length)), 0, s!);
  return { ...pipeline, steps };
}

/** Remove a step and every reference to it. */
export function removeStep(pipeline: Pipeline, id: string): Pipeline {
  const clear = (t: unknown) => (t === id ? '' : t);
  return {
    ...pipeline,
    steps: pipeline.steps
      .filter((s) => s.id !== id)
      .map((s) => {
        const config = { ...s.config };
        if (s.type === 'branch') {
          config.paths = ((config.paths as BranchPath[]) ?? []).map((p) => ({ ...p, goto: clear(p.goto) as string }));
          config.otherwise = clear(config.otherwise);
        }
        if (s.type === 'review') {
          config.on_approve = clear(config.on_approve);
          config.on_reject = clear(config.on_reject);
          // Spec 068: the step's own outcomes, and where a response goes when it cannot be sent back again
          if (Array.isArray(config.outcomes)) config.outcomes = (config.outcomes as Array<Record<string, unknown>>).map((o) => (o && typeof o === 'object' ? { ...o, goto: clear(o.goto) } : o));
          if (config.request_changes && typeof config.request_changes === 'object') config.request_changes = { ...(config.request_changes as Record<string, unknown>), after_limit: clear((config.request_changes as Record<string, unknown>).after_limit) };
        }
        const out: PipelineStep = { ...s, config };
        if (s.next === id) delete out.next;
        return out;
      }),
  };
}

/** The pipeline used when a form has none: one notification to the environment's address. */
export const DEFAULT_PIPELINE: Pipeline = {
  steps: [{ id: 'notify-1', name: 'Send notification', type: 'notify', config: { to: [], cc: [], subject: 'New response: {form_name}', body: '{all_fields}' } }],
};

/** Rename a step and every reference to it. Returns the pipeline unchanged when the id is taken or invalid. */
export function renamePipelineStep(pipeline: Pipeline, from: string, to: string): Pipeline {
  if (from === to || !ID.test(to) || pipeline.steps.some((s) => s.id === to)) return pipeline;
  const swap = (t: unknown) => (t === from ? to : t);
  return {
    ...pipeline,
    steps: pipeline.steps.map((s) => {
      const config = { ...s.config };
      if (s.type === 'branch') {
        config.paths = ((config.paths as BranchPath[]) ?? []).map((p) => ({ ...p, goto: swap(p.goto) as string }));
        config.otherwise = swap(config.otherwise);
      }
      if (s.type === 'review') {
        config.on_approve = swap(config.on_approve);
        config.on_reject = swap(config.on_reject);
        // Spec 068: the step's own outcomes, and where a response goes when it cannot be sent back again
        if (Array.isArray(config.outcomes)) config.outcomes = (config.outcomes as Array<Record<string, unknown>>).map((o) => (o && typeof o === 'object' ? { ...o, goto: swap(o.goto) } : o));
        if (config.request_changes && typeof config.request_changes === 'object') config.request_changes = { ...(config.request_changes as Record<string, unknown>), after_limit: swap((config.request_changes as Record<string, unknown>).after_limit) };
      }
      const out: PipelineStep = { ...s, id: s.id === from ? to : s.id, config };
      if (s.next === from) out.next = to;
      return out;
    }),
  };
}
