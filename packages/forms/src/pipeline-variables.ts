/**
 * What a pipeline step may refer to (spec 066): the variables valid at that step, worked out from the pipeline's
 * graph. Shared so the API, the designer and any other client give the same answer.
 */
import type { FormDefinition } from './types.js';
import type { VariableScope } from './variables.js';

/** A pipeline step, as far as the graph and its outputs are concerned. */
export interface PipelineStepLike {
  id: string;
  type: string;
  name?: string | undefined;
  config?: Record<string, unknown> | undefined;
  next?: string | undefined;
}

export interface VariableOption {
  /** As written in a template: `{steps.crm.output.lead_id}` */
  variable: string;
  /** As written in a condition (`$steps.crm.output.lead_id`), when it can be tested in one */
  condition?: string;
  label: string;
  group: 'Fields' | 'Labels' | 'Form' | 'Hidden' | 'Response' | 'Earlier steps' | 'Reviews';
}

const NAME = /^[a-z][a-z0-9_]{0,39}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** Where a step can go next: its targets as written, the following step by default. `null` ends the pipeline. */
export function pipelineExits(steps: readonly PipelineStepLike[], i: number): Array<string | null> {
  const s = steps[i]!;
  const following = str(s.next) ?? steps[i + 1]?.id ?? null;
  const c = s.config ?? {};
  if (s.type === 'end') return [];
  if (s.type === 'branch') {
    const paths = Array.isArray(c.paths) ? (c.paths as Array<{ goto?: unknown }>) : [];
    return [...paths.map((p) => str(p?.goto) ?? null), str(c.otherwise) ?? following];
  }
  if (s.type === 'review') {
    // Approve, reject, each outcome of the step's own, and where a response goes when it cannot be sent back again
    const own = Array.isArray(c.outcomes) ? (c.outcomes as Array<{ goto?: unknown }>).filter(isObj).map((o) => str(o.goto) ?? following) : [];
    const limit = isObj(c.request_changes) ? [str(c.request_changes.after_limit) ?? str(c.on_reject) ?? following] : [];
    return [str(c.on_approve) ?? following, str(c.on_reject) ?? following, ...own, ...limit];
  }
  return [following];
}

/** Steps that can have run before this one: every step from which it can be reached. Never the step itself. */
export function stepsBefore<S extends PipelineStepLike>(steps: readonly S[], stepId: string): S[] {
  const index = new Map(steps.map((s, i) => [s.id, i]));
  const target = index.get(stepId);
  if (target === undefined) return [];
  const reaches = (from: number): boolean => {
    const seen = new Set<number>();
    const stack = pipelineExits(steps, from).map((t) => (t === null ? undefined : index.get(t))).filter((t): t is number => t !== undefined);
    while (stack.length) {
      const at = stack.pop()!;
      if (at === target) return true;
      if (seen.has(at)) continue;
      seen.add(at);
      for (const t of pipelineExits(steps, at)) {
        const next = t === null ? undefined : index.get(t);
        if (next !== undefined) stack.push(next);
      }
    }
    return false;
  };
  return steps.filter((s, i) => i !== target && reaches(i));
}

/** A hook step always gives `allow` and `message`, whatever else it captures */
export const HOOK_STEP_OUTPUTS = ['allow', 'message'] as const;

/** The names a step makes available to the steps after it */
export function stepOutputNames(step: PipelineStepLike): string[] {
  const captured = isObj(step.config?.capture) ? Object.keys(step.config.capture) : [];
  if (step.type === 'hook') return [...HOOK_STEP_OUTPUTS, ...captured.filter((n) => !(HOOK_STEP_OUTPUTS as readonly string[]).includes(n))];
  return step.type === 'webhook' ? captured : [];
}

/** What the templates and conditions of a step may refer to. */
export function variableScopeAt(steps: readonly PipelineStepLike[], def: FormDefinition, stepId: string): VariableScope {
  const scope: VariableScope = { fields: new Set(def.fields.map((f) => f.key)), outputs: {}, reviews: new Set() };
  for (const s of stepsBefore(steps, stepId)) {
    const names = stepOutputNames(s);
    if (names.length) scope.outputs[s.id] = new Set(names);
    if (s.type === 'review') scope.reviews.add(s.id);
  }
  return scope;
}

const DISPLAY_ONLY = new Set(['statement', 'heading', 'section', 'hidden']);

/** Every variable that can be used at a step, for a picker or an API client. */
export function variablesAt(steps: readonly PipelineStepLike[], def: FormDefinition, stepId: string): VariableOption[] {
  const inputs = def.fields.filter((f) => !DISPLAY_ONLY.has(f.type));
  const label = (s: PipelineStepLike) => s.name || s.id;
  const before = stepsBefore(steps, stepId);
  return [
    ...inputs.map((f) => ({ variable: `{${f.key}}`, condition: f.key, label: f.label || f.key, group: 'Fields' as const })),
    ...inputs.map((f) => ({ variable: `{${f.key}:label}`, label: `Label of ${f.label || f.key}`, group: 'Labels' as const })),
    { variable: '{all_fields}', label: 'All answers', group: 'Form' },
    { variable: '{score}', condition: '$score', label: 'Score', group: 'Form' },
    { variable: '{form_name}', label: 'Form name', group: 'Form' },
    ...def.fields.filter((f) => f.type === 'hidden').map((f) => ({ variable: `{hidden.${f.key}}`, condition: `$hidden.${f.key}`, label: f.label || f.key, group: 'Hidden' as const })),
    { variable: '{submission.id}', label: 'Response id', group: 'Response' },
    { variable: '{submission.created_at}', label: 'Received at', group: 'Response' },
    { variable: '{submission.status}', condition: '$submission.status', label: 'Status', group: 'Response' },
    { variable: '{form.key}', label: 'Form key', group: 'Response' },
    ...before
      .flatMap((s) =>
        stepOutputNames(s)
          .filter((n) => NAME.test(n))
          .map((name) => ({ variable: `{steps.${s.id}.output.${name}}`, condition: `$steps.${s.id}.output.${name}`, label: `${label(s)}: ${name}`, group: 'Earlier steps' as const }))
      ),
    ...before
      .filter((s) => s.type === 'review')
      .flatMap((s) => [
        { variable: `{review.${s.id}.decision}`, condition: `$review.${s.id}.decision`, label: `${label(s)}: decision`, group: 'Reviews' as const },
        { variable: `{review.${s.id}.by}`, condition: `$review.${s.id}.by`, label: `${label(s)}: decided by`, group: 'Reviews' as const },
        { variable: `{review.${s.id}.comment}`, label: `${label(s)}: comment`, group: 'Reviews' as const },
      ]),
  ];
}
