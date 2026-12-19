/**
 * Hooks around forms (spec 067): a response before and after it is stored, a review decision, and the gate or
 * code hook a pipeline's `hook` step names.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { recordAuditEvent } from '../../shared/audit/index.js';
import { callGate, checkedInput, codeHookNamed, HOOK_CONTRACT_VERSION, HookRefusedError, runAfter, runBefore, type HookContext, type RunnableHook } from '../../shared/hooks/index.js';
import { sameJson } from '../../shared/hooks/results.js';
import { gatesService, runnableGate } from '../hooks/gates.service.js';
import { hookStepRef, type HookStepAnswer, type HookStepRef, type PipelineStep } from './pipeline.js';

type FormRef = { id: string; key: string };
type Answers = Record<string, unknown>;

const submissionInput = z.object({ answers: z.record(z.string(), z.unknown()), hidden: z.record(z.string(), z.unknown()) }).strict();

/**
 * Before a response is stored (after validation and spam checks). Transforms may change the answers, which are
 * then validated again exactly as a visitor's are (`revalidate` throws on a problem); gates may refuse (422).
 * A gate that is not set to receive answers is shown the names of the answered fields only.
 */
export async function beforeSubmissionCreate(
  organizationId: string,
  form: FormRef,
  answers: Answers,
  hidden: Record<string, unknown>,
  revalidate: (answers: Answers) => Answers
): Promise<Answers> {
  const original = { answers, hidden };
  const out = await runBefore<typeof original>({
    event: 'forms:submission:before_create',
    organizationId,
    target: { form: form.key, form_id: form.id },
    input: original,
    actor: { type: 'visitor', id: 'respondent' },
    check: (candidate) => {
      const parsed = checkedInput(original, candidate, (v) => submissionInput.parse(v), ['hidden']);
      // Unchanged answers were already validated; changed ones go through the form's own validation again
      return { answers: sameJson(parsed.answers, answers) ? answers : revalidate(parsed.answers), hidden };
    },
    // What a hook sees is the response as it stands after the transforms before it
    inputFor: (hook: RunnableHook & { includeAnswers?: boolean }, current) => (hook.source === 'gate' && !hook.includeAnswers ? { fields: Object.keys(current.answers) } : current),
  });
  return out ? out.answers : answers;
}

/**
 * What a site visitor is told when a hook refuses their response: the gate's own message when it gave one,
 * otherwise a plain sentence. Never the name of a hook: that is the installation's business.
 */
export function refusalForVisitor(error: HookRefusedError): ApiError {
  const named = typeof error.details?.hook === 'string' && error.message.includes(error.details.hook);
  return new ApiError({ status: 422, code: 'HOOK_REFUSED', message: named ? 'This response could not be accepted. Please try again later.' : error.message, details: { event: error.details?.event } });
}

export function afterSubmissionCreate(organizationId: string, form: FormRef, submission: { id: string; status: string }, answers: Answers, hidden: Record<string, unknown>): void {
  void runAfter({
    event: 'forms:submission:after_create',
    organizationId,
    target: { form: form.key, form_id: form.id, submission_id: submission.id, status: submission.status },
    input: { answers, hidden },
    actor: { type: 'visitor', id: 'respondent' },
  });
}

// `decision` is an outcome id (spec 068): approve, reject, request_changes or one of the step's own
const decisionInput = z.object({ decision: z.string().min(1).max(40), comment: z.string().max(5000).optional() }).strict();
type Decision = z.infer<typeof decisionInput>;

/** Before a reviewer's decision is applied. A transform may change the comment, never the decision; a gate may refuse. */
export async function beforeReviewDecide(organizationId: string, target: { form: string; form_id: string | null; submission_id: string; step: string | null }, decision: Decision): Promise<Decision> {
  const out = await runBefore({
    event: 'forms:review:before_decide',
    organizationId,
    target,
    input: decision,
    check: (candidate) => checkedInput(decision as Decision & Record<string, unknown>, candidate, (v) => decisionInput.parse(v) as Decision & Record<string, unknown>, ['decision']),
  });
  return out ?? decision;
}

export function afterReviewDecide(organizationId: string, target: { form: string; form_id: string | null; submission_id: string; step: string | null }, decision: Decision): void {
  void runAfter({ event: 'forms:review:after_decide', organizationId, target, input: decision });
}

/** What a pipeline's `hook` step calls: one gate by id, or one code hook by name */
export function hookStepCaller(organizationId: string) {
  return async (ref: HookStepRef, given: { target: Record<string, unknown>; input: Record<string, unknown> }, options: { designed: boolean } = { designed: false }): Promise<HookStepAnswer> => {
    let payload = given;
    const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true, slug: true, name: true, tenantExternalId: true } });
    const context: HookContext = {
      contract: HOOK_CONTRACT_VERSION,
      event: 'forms:step:before_run',
      id: randomUUID(),
      environment: { id: org?.externalId ?? null, slug: org?.slug ?? '', name: org?.name ?? '', tenant_id: org?.tenantExternalId ?? null },
      actor: { type: 'system', id: 'pipeline' },
    };
    let hook: RunnableHook | null;
    let label: string;
    if ('gate' in ref) {
      label = ref.gate;
      const gate = await prisma.hookGate.findFirst({ where: { id: ref.gate, organizationId } });
      hook = gate && gate.isActive ? runnableGate(gate) : null;
      if (gate) label = gate.name;
      // Answers are personal data: a gate that is not set to receive them gets the names of the answered fields,
      // unless the step designs its own body (then the pipeline's author chose what to send)
      if (gate && !gate.includeAnswers && !options.designed) {
        const answers = given.input.answers;
        payload = { target: given.target, input: { fields: answers && typeof answers === 'object' ? Object.keys(answers) : [], outputs: given.input.outputs ?? {} } };
      }
    } else {
      label = ref.module;
      hook = codeHookNamed(ref.module, 'forms:step:before_run', org?.externalId ?? null);
    }
    // Gone, switched off, or not loaded on this server: nothing can answer, so nothing is allowed
    if (!hook) {
      recordAuditEvent({
        organizationId,
        actorType: 'system',
        actorLabel: `hook:${label}`.slice(0, 100),
        action: 'hooks.gate.failed',
        outcome: 'denied',
        resourceType: 'hook',
        resourceId: 'gate' in ref ? ref.gate : null,
        resourceName: label,
        metadata: { event: context.event, kind: 'gate', source: 'gate' in ref ? 'gate' : 'module', call: context.id, actor_type: 'system', reason: 'missing', fail_mode: 'closed', led_to: 'refused' },
      });
      return { ok: false, name: label, reason: 'missing', error: 'The hook does not exist here, or is switched off', allow: false };
    }
    const outcome = await callGate(hook, payload, context);
    const audit = (action: string, result: 'success' | 'failure' | 'denied', metadata: Record<string, unknown>) =>
      recordAuditEvent({
        organizationId,
        actorType: 'system',
        actorLabel: `hook:${hook.name}`.slice(0, 100),
        action,
        outcome: result,
        resourceType: 'hook',
        resourceId: hook.id ?? null,
        resourceName: hook.name,
        metadata: { event: context.event, kind: 'gate', source: hook.source, call: context.id, actor_type: 'system', duration_ms: outcome.duration_ms, ...metadata },
      });
    if (!outcome.ok) {
      const allow = hook.failMode === 'open';
      audit('hooks.gate.failed', allow ? 'failure' : 'denied', { reason: outcome.reason, fail_mode: hook.failMode, led_to: allow ? 'allowed' : 'refused' });
      return { ok: false, name: hook.name, reason: outcome.reason, error: outcome.error, allow };
    }
    audit(outcome.allow ? 'hooks.gate.allowed' : 'hooks.gate.refused', outcome.allow ? 'success' : 'denied', {});
    return { ok: true, name: hook.name, allow: outcome.allow, ...(outcome.message && { message: outcome.message }), ...(outcome.patch && { patch: outcome.patch }) };
  };
}

/** On save: every `hook` step names a gate of this environment, or a code hook that is loaded for it */
export async function checkHookSteps(organizationId: string, steps: PipelineStep[]): Promise<void> {
  const hookSteps = steps.filter((s) => s.type === 'hook');
  if (hookSteps.length === 0) return;
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true } });
  const errors: string[] = [];
  for (const s of hookSteps) {
    const ref = hookStepRef(s.config);
    if (typeof ref === 'string') continue; // already reported by the pipeline's own checks
    if ('gate' in ref) {
      const gate = await gatesService.find(organizationId, ref.gate).catch(() => null);
      if (!gate) errors.push(`${s.id}: there is no HTTP gate "${ref.gate}" in this environment`);
    } else if (!codeHookNamed(ref.module, 'forms:step:before_run', org?.externalId ?? null)) {
      errors.push(`${s.id}: there is no code hook "${ref.module}" for forms:step:before_run in this environment`);
    }
  }
  if (errors.length) throw ApiError.validationError({ pipeline: errors });
}
