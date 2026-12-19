/**
 * HTTP gates (spec 067): an environment's gates, and the hooks the runner calls for them.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { HookGate } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { OutboundRequestError } from '../../shared/net/index.js';
import { checkWebhookDestination } from '../../shared/net/webhook-policy.js';
import { HOOK_CONTRACT_VERSION, type HookEvent } from '../../shared/hooks/events.js';
import { callGate, setHookSource } from '../../shared/hooks/runner.js';
import type { HookContext, HookPayload, RunnableHook } from '../../shared/hooks/types.js';
import { askGate } from './gate-http.js';
import { GATE_EVENTS, type GateResponse } from './gates.types.js';
import type { z } from 'zod';
import type { createGateSchema, updateGateSchema } from './gates.types.js';

const MAX_GATES = 50;
const newSecret = () => `lwh_${randomBytes(32).toString('base64url')}`;

function checkUrl(url: string): void {
  try {
    checkWebhookDestination(url);
    const parsed = new URL(url);
    if (parsed.username || parsed.password) throw new OutboundRequestError('INVALID_URL', 'credentials in the address');
  } catch (error) {
    if (error instanceof OutboundRequestError) {
      throw ApiError.validationError({ url: [error.code === 'BLOCKED' ? 'This address is not allowed here' : 'Must be an http(s) address (https in production), without a user name or password'] });
    }
    throw error;
  }
}

function format(gate: HookGate): GateResponse {
  return {
    id: gate.id,
    name: gate.name,
    events: gate.events,
    url: gate.url,
    timeout_ms: gate.timeoutMs,
    fail_mode: gate.failMode === 'open' ? 'open' : 'closed',
    priority: gate.priority,
    include_answers: gate.includeAnswers,
    is_active: gate.isActive,
    created_at: gate.createdAt.toISOString(),
    updated_at: gate.updatedAt.toISOString(),
  };
}

/** What the runner calls for a gate */
export function runnableGate(gate: HookGate): RunnableHook & { includeAnswers: boolean } {
  return {
    name: gate.name,
    id: gate.id,
    kind: 'gate',
    source: 'gate',
    priority: gate.priority,
    timeoutMs: gate.timeoutMs,
    failMode: (gate.failMode === 'open' ? 'open' : 'closed'),
    includeAnswers: gate.includeAnswers,
    call: async (payload: HookPayload, context: HookContext) => (await askGate({ id: gate.id, url: gate.url, secret: gate.secret, timeoutMs: gate.timeoutMs }, payload, context)).result,
  };
}

async function nameTaken(organizationId: string, name: string, except?: string): Promise<boolean> {
  return !!(await prisma.hookGate.findFirst({ where: { organizationId, name, ...(except && { id: { not: except } }) }, select: { id: true } }));
}

export const gatesService = {
  async list(organizationId: string): Promise<GateResponse[]> {
    return (await prisma.hookGate.findMany({ where: { organizationId }, orderBy: [{ priority: 'asc' }, { name: 'asc' }] })).map(format);
  },

  async get(organizationId: string, id: string): Promise<GateResponse> {
    return format(await this.find(organizationId, id));
  },

  async find(organizationId: string, id: string): Promise<HookGate> {
    const gate = typeof id === 'string' && id.length <= 64 ? await prisma.hookGate.findFirst({ where: { id, organizationId } }) : null;
    if (!gate) throw ApiError.notFound('Hook gate');
    return gate;
  },

  async create(organizationId: string, input: z.output<typeof createGateSchema>): Promise<GateResponse> {
    checkUrl(input.url);
    if ((await prisma.hookGate.count({ where: { organizationId } })) >= MAX_GATES) throw ApiError.conflict(`An environment can have at most ${MAX_GATES} gates`);
    if (await nameTaken(organizationId, input.name)) throw ApiError.alreadyExists('Hook gate', 'name', input.name);
    const secret = newSecret();
    const gate = await prisma.hookGate.create({
      data: {
        organizationId,
        name: input.name,
        events: input.events ?? [],
        url: input.url,
        secret,
        timeoutMs: input.timeout_ms,
        failMode: input.fail_mode,
        priority: input.priority,
        includeAnswers: input.include_answers,
        isActive: input.is_active,
      },
    });
    // The only time the secret is given out
    return { ...format(gate), secret };
  },

  async update(organizationId: string, id: string, input: z.output<typeof updateGateSchema>): Promise<GateResponse> {
    const gate = await this.find(organizationId, id);
    if (input.url !== undefined) checkUrl(input.url);
    if (input.name !== undefined && input.name !== gate.name && (await nameTaken(organizationId, input.name, id))) throw ApiError.alreadyExists('Hook gate', 'name', input.name);
    const { count } = await prisma.hookGate.updateMany({
      where: { id, organizationId },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.events !== undefined && { events: input.events as string[] }),
        ...(input.url !== undefined && { url: input.url }),
        ...(input.timeout_ms !== undefined && { timeoutMs: input.timeout_ms }),
        ...(input.fail_mode !== undefined && { failMode: input.fail_mode }),
        ...(input.priority !== undefined && { priority: input.priority }),
        ...(input.include_answers !== undefined && { includeAnswers: input.include_answers }),
        ...(input.is_active !== undefined && { isActive: input.is_active }),
      },
    });
    if (count === 0) throw ApiError.notFound('Hook gate');
    return this.get(organizationId, id);
  },

  async remove(organizationId: string, id: string): Promise<void> {
    const { count } = await prisma.hookGate.deleteMany({ where: { id, organizationId } });
    if (count === 0) throw ApiError.notFound('Hook gate');
  },

  async rotateSecret(organizationId: string, id: string): Promise<GateResponse> {
    const secret = newSecret();
    const { count } = await prisma.hookGate.updateMany({ where: { id, organizationId }, data: { secret } });
    if (count === 0) throw ApiError.notFound('Hook gate');
    return { ...(await this.get(organizationId, id)), secret };
  },

  /** Sends a signed sample and reports what came back. Changes nothing. */
  async test(organizationId: string, id: string, event?: string) {
    const gate = await this.find(organizationId, id);
    const chosen = (event ?? gate.events[0] ?? 'forms:step:before_run') as HookEvent;
    if (event !== undefined && !gate.events.includes(event) && event !== 'forms:step:before_run') throw ApiError.badRequest('This gate is not set on that event');
    const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true, slug: true, name: true, tenantExternalId: true } });
    const context: HookContext = {
      contract: HOOK_CONTRACT_VERSION,
      event: chosen,
      id: randomUUID(),
      environment: { id: org?.externalId ?? null, slug: org?.slug ?? '', name: org?.name ?? '', tenant_id: org?.tenantExternalId ?? null },
      actor: { type: 'system', id: 'test' },
    };
    const outcome = await callGate(runnableGate(gate), samplePayload(chosen), context);
    return { event: chosen, sample: true, ...outcome };
  },

  /** The active gates of an event, for the runner */
  async forEvent(organizationId: string, event: HookEvent): Promise<Array<RunnableHook & { includeAnswers: boolean }>> {
    if (!GATE_EVENTS.includes(event)) return [];
    const gates = await prisma.hookGate.findMany({ where: { organizationId, isActive: true, events: { has: event } } });
    return gates.map(runnableGate);
  },
};

/** A payload with made-up values, in the shape of the event */
export function samplePayload(event: HookEvent): HookPayload {
  // Spec 073: a visitor's access tags before a read
  if (event === 'content:access:before_read') return { target: { route: '/v2/pages/:pageType/:slug/', params: { pageType: 'example', slug: 'sample' } }, visitor: { sub: 'sample-visitor' }, input: { tags: ['members'] } };
  const [area, resource, rest] = event.split(':') as [string, string, string];
  const action = rest.replace(/^(before|after)_/, '');
  if (area === 'content') {
    const target = resource === 'collection_item' ? { type: resource, collection: 'example', item: 1 } : resource === 'page' ? { type: resource, page_type: 'example', slug: 'sample' } : { type: resource, slug: 'sample' };
    if (action !== 'create' && action !== 'update') return { target };
    return { target, input: resource === 'post' ? { title: 'A sample title', body: '<p>Sample text.</p>', status: 'draft', locale: 'en' } : { status: 'draft', locale: 'en', fields: { headline: 'A sample headline' } } };
  }
  if (resource === 'review') return { target: { form: 'sample', form_id: 'sample', submission_id: 'sample', step: 'review' }, input: { decision: 'approve', comment: 'A sample comment' } };
  if (resource === 'step') return { target: { form: 'sample', form_id: 'sample', submission_id: 'sample', step: 'hook' }, input: { answers: { name: 'Sample Person' }, hidden: {}, outputs: {} } };
  return { target: { form: 'sample', form_id: 'sample' }, input: { answers: { name: 'Sample Person' }, hidden: {} } };
}

// The runner asks here for an environment's gates. No cache: a gate that was just added or switched off takes
// effect on every replica at once.
setHookSource('gates', (event, organizationId) => gatesService.forEvent(organizationId, event));
