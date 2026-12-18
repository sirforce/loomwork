/**
 * The processing pipeline as the designer edits it (spec 053): step catalog,
 * validation on save (the same rules the API enforces), the graph the canvas
 * draws, and a dry run that shows the path a sample entry would take. The dry
 * run is computed here with the engine; it sends no email and calls no webhook.
 */
import {
  cleanAnswers,
  evaluate,
  renderTemplate,
  score as scoreOf,
  validateCondition,
  type Condition,
  type FormDefinition,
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
  { type: 'assign', label: 'Assign', description: 'Set an owner, or rotate between people', automated: true },
  { type: 'update', label: 'Update entry', description: 'Status, disposition, tags or due date', automated: true },
  { type: 'branch', label: 'Branch', description: 'Route by answers, score or source', automated: true },
  { type: 'review', label: 'Review', description: 'Pause until a person approves or rejects', automated: false },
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
const MERGE = /^\{[a-z_][a-z0-9_.]*\}$/i;

/** Every edge out of a step: { to, label }. An empty target means "the following step". */
export function edgesOf(step: PipelineStep, steps: PipelineStep[]): Array<{ to: string | null; label: string; kind: 'next' | 'path' | 'otherwise' | 'approve' | 'reject' }> {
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
    return [
      { to: target(step.config.on_approve ?? step.next), label: 'Approved', kind: 'approve' },
      { to: target(step.config.on_reject), label: 'Rejected', kind: 'reject' },
    ];
  }
  return [{ to: target(step.next), label: 'Next', kind: 'next' }];
}

export interface PipelineProblem {
  step?: string;
  message: string;
}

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
    for (const m of validateCondition(c, keys, where)) problems.push({ step, message: m });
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
        for (const a of [...to, ...list(c.cc)]) if (!EMAIL.test(a) && !MERGE.test(a)) problems.push({ step: s.id, message: `"${a}" is not an email address or {field} tag` });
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
      case 'assign': {
        const rr = list(c.round_robin);
        if (!c.to && !rr.length) problems.push({ step: s.id, message: 'Choose who to assign to' });
        for (const a of [String(c.to ?? ''), ...rr].filter(Boolean)) if (!EMAIL.test(a)) problems.push({ step: s.id, message: `"${a}" is not an email address` });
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
        for (const a of list(c.reviewers)) if (!EMAIL.test(a)) problems.push({ step: s.id, message: `"${a}" is not an email address` });
        target(s.id, c.on_approve, 'Approve');
        target(s.id, c.on_reject, 'Reject');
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
  decisions?: Record<string, 'approve' | 'reject'>;
}

export interface DryRunEntry {
  step: string;
  name: string;
  type: PipelineStepType;
  outcome: 'ran' | 'skipped' | 'paused' | 'stopped';
  detail: string;
}

export function dryRun(pipeline: Pipeline, def: FormDefinition, sample: DryRunSample, formName = ''): DryRunEntry[] {
  const steps = pipeline.steps ?? [];
  const answers = cleanAnswers(def, sample.answers, sample.hidden);
  const ctx = { answers, ...(sample.hidden && { hidden: sample.hidden }), score: scoreOf(def, sample.answers, sample.hidden), meta: sample.meta ?? {} };
  const tpl = (t: unknown) => renderTemplate(String(t ?? ''), def, { answers, ...(sample.hidden && { hidden: sample.hidden }), score: ctx.score, formName }, { singleLine: true });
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
    if (s.when && !evaluate(s.when, ctx)) {
      out.push({ step: s.id, name, type: s.type, outcome: 'skipped', detail: 'Skipped: its condition did not match' });
      i = i + 1;
      continue;
    }
    const c = s.config ?? {};
    switch (s.type) {
      case 'notify':
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Would email ${list(c.to).map(tpl).join(', ') || 'the environment default address'}: "${tpl(c.subject)}"` });
        break;
      case 'autoreply':
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Would reply to ${String(answers[String(c.email_field)] ?? '(no address)')}: "${tpl(c.subject)}"` });
        break;
      case 'webhook':
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Would POST to ${String(c.url || '(no URL)')}` });
        break;
      case 'assign':
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Would assign to ${String(c.to || list(c.round_robin).join(' / ') || '(no one)')}` });
        break;
      case 'update': {
        const parts = [
          c.status && `status → ${c.status}`,
          c.disposition && `disposition → ${c.disposition}`,
          list(c.tags_add).length && `add tags ${list(c.tags_add).join(', ')}`,
          list(c.tags_remove).length && `remove tags ${list(c.tags_remove).join(', ')}`,
          c.due_in_hours && `due in ${c.due_in_hours} h`,
        ].filter(Boolean);
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Would set ${parts.join('; ') || 'nothing'}` });
        break;
      }
      case 'branch': {
        const paths = (c.paths as BranchPath[] | undefined) ?? [];
        const n = paths.findIndex((p) => p.when && evaluate(p.when, ctx));
        const edge = n >= 0 ? edges[n]! : edges[edges.length - 1]!;
        out.push({ step: s.id, name, type: s.type, outcome: 'ran', detail: `Took "${edge.label}"` });
        i = go(edge.to);
        continue;
      }
      case 'review': {
        const decision = sample.decisions?.[s.id] ?? 'approve';
        const edge = edges[decision === 'approve' ? 0 : 1]!;
        out.push({ step: s.id, name, type: s.type, outcome: 'paused', detail: `Waits for ${list(c.reviewers).join(', ') || 'a reviewer'}; simulated: ${decision === 'approve' ? 'approved' : 'rejected'}` });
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

// ---------------------------------------------------------------------------
// Merge tags
// ---------------------------------------------------------------------------

export interface MergeTag {
  tag: string;
  label: string;
  group: 'Fields' | 'Labels' | 'Form' | 'Hidden';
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
      }
      const out: PipelineStep = { ...s, id: s.id === from ? to : s.id, config };
      if (s.next === from) out.next = to;
      return out;
    }),
  };
}
