/**
 * Hooks (spec 067): what the contract offers, the code hooks that apply here, and the environment's HTTP gates.
 * Write key, Admin role for everything: a gate can refuse the environment's work and holds a signing secret.
 */
import type { FastifyInstance } from 'fastify';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { accepts, bool, data, documentRoutes, int, list, obj, oneOf, str, time } from '../../shared/http/route-docs.js';
import { codeHooksFor, HOOK_CONTRACT_VERSION, HOOK_EVENTS, kindsFor } from '../../shared/hooks/index.js';
import { prisma } from '../../shared/database/client.js';
import { gatesService } from './gates.service.js';
import { createGateSchema, GATE_EVENTS, testGateSchema, updateGateSchema } from './gates.types.js';

const tags = ['Hooks'];
const security = [{ bearerAuth: [] }];
const anyObject = { type: 'object', additionalProperties: true } as const;
const idParams = { type: 'object', required: ['gateId'], properties: { gateId: { type: 'string' } } } as const;

const gateProps = {
  id: str,
  name: str,
  events: list(str),
  url: str,
  timeout_ms: int,
  fail_mode: oneOf('closed', 'open'),
  priority: int,
  include_answers: bool,
  is_active: bool,
  created_at: time,
  updated_at: time,
};
const gateShape = obj(gateProps, 'An HTTP gate. Its secret is never in a read.');
const gateWithSecret = obj({ ...gateProps, secret: { ...str, description: 'Shown this once. Store it now: it is never returned again.' } });
const kind = oneOf('announce', 'transform', 'gate');
const overview = obj({
  contract: int,
  events: list(obj({ name: str, kinds: list(kind), gate: { ...bool, description: 'Whether an HTTP gate can be set on it' } })),
  code_hooks: list(obj({ name: str, events: list(str), kind, priority: int, timeout_ms: int, file: str })),
  gates: list(gateShape),
});
const testShape = obj({
  event: str,
  sample: bool,
  ok: { ...bool, description: 'Whether the gate gave a valid answer' },
  duration_ms: int,
  'allow?': bool,
  'message?': str,
  'patch?': { type: 'object', additionalProperties: true },
  'reason?': oneOf('timeout', 'error'),
  'error?': str,
});

documentRoutes({
  'GET /v2/admin/hooks/': { response: { 200: data(overview) } },
  'POST /v2/admin/hooks/gates/': { body: accepts(createGateSchema), response: { 201: data(gateWithSecret) } },
  'GET /v2/admin/hooks/gates/:gateId/': { response: { 200: data(gateShape) } },
  'PATCH /v2/admin/hooks/gates/:gateId/': { body: accepts(updateGateSchema), response: { 200: data(gateShape) } },
  'DELETE /v2/admin/hooks/gates/:gateId/': { response: { 204: { type: 'null', description: 'Deleted' } } },
  'POST /v2/admin/hooks/gates/:gateId/rotate-secret/': { response: { 200: data(gateWithSecret) } },
  'POST /v2/admin/hooks/gates/:gateId/test/': { body: accepts(testGateSchema), response: { 200: data(testShape) } },
});

type IdParams = { gateId: string };

export function hooksRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();
  const admin = (request: Parameters<typeof actorWith>[0]) => actorWith(request, 'ADMIN', 'managing hooks');

  fastify.get('/', {
    preHandler,
    schema: { tags, summary: 'The hook contract, the code hooks that apply here, and the HTTP gates', description: 'Admin role. `events` lists every event with the kinds of hook it takes. Code hooks are installed on the server (`HOOKS_DIR`, `HOOKS_ENABLED`) and are read-only here.', security },
  }, async (request) => {
    admin(request);
    const organizationId = request.organization!.id;
    const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true } });
    return {
      data: {
        contract: HOOK_CONTRACT_VERSION,
        events: HOOK_EVENTS.map((name) => ({ name, kinds: kindsFor(name), gate: GATE_EVENTS.includes(name) })),
        code_hooks: codeHooksFor(org?.externalId ?? null).map((h) => ({ name: h.name, events: h.events, kind: h.kind, priority: h.priority, timeout_ms: h.timeoutMs, file: h.file })),
        gates: await gatesService.list(organizationId),
      },
    };
  });

  fastify.post('/gates/', {
    preHandler,
    schema: { tags, summary: 'Create an HTTP gate', description: 'Admin role. The reply holds the signing `secret`, this once. `fail_mode` is `closed` unless you say `open`: a gate that cannot answer refuses the action.', security, body: anyObject },
  }, async (request, reply) => {
    admin(request);
    const gate = await gatesService.create(request.organization!.id, parsed(createGateSchema, request.body));
    request.auditContext = { ...request.auditContext, resourceId: gate.id, resourceName: gate.name, metadata: { events: gate.events.length, fail_mode: gate.fail_mode } };
    return reply.status(201).send({ data: gate });
  });

  fastify.get<{ Params: IdParams }>('/gates/:gateId/', { preHandler, schema: { tags, summary: 'Get an HTTP gate', description: 'Admin role. Never includes the secret.', security, params: idParams } }, async (request) => {
    admin(request);
    return { data: await gatesService.get(request.organization!.id, request.params.gateId) };
  });

  fastify.patch<{ Params: IdParams }>('/gates/:gateId/', {
    preHandler,
    schema: { tags, summary: 'Change an HTTP gate', description: 'Admin role. `is_active: false` switches it off at once.', security, params: idParams, body: anyObject },
  }, async (request) => {
    admin(request);
    const input = parsed(updateGateSchema, request.body);
    const gate = await gatesService.update(request.organization!.id, request.params.gateId, input);
    request.auditContext = { ...request.auditContext, resourceName: gate.name, metadata: { changed: Object.keys(input) } };
    return { data: gate };
  });

  fastify.delete<{ Params: IdParams }>('/gates/:gateId/', { preHandler, schema: { tags, summary: 'Delete an HTTP gate', description: 'Admin role.', security, params: idParams } }, async (request, reply) => {
    admin(request);
    await gatesService.remove(request.organization!.id, request.params.gateId);
    return reply.status(204).send();
  });

  fastify.post<{ Params: IdParams }>('/gates/:gateId/rotate-secret/', {
    preHandler,
    schema: { tags, summary: 'Give an HTTP gate a new secret', description: 'Admin role. The reply holds the new `secret`, this once; the old one stops working at once.', security, params: idParams },
  }, async (request) => {
    admin(request);
    const gate = await gatesService.rotateSecret(request.organization!.id, request.params.gateId);
    request.auditContext = { ...request.auditContext, resourceName: gate.name };
    return { data: gate };
  });

  fastify.post<{ Params: IdParams }>('/gates/:gateId/test/', {
    preHandler,
    config: { rateLimit: { max: 30, timeWindow: 60_000 } },
    schema: { tags, summary: 'Send a signed sample to an HTTP gate', description: 'Admin role. Sends a made-up payload for one of the gate\'s events (`event`, default its first), signed as a real one, and reports the status, the time taken and the answer or why it was not accepted. Changes nothing.', security, params: idParams, body: anyObject },
  }, async (request) => {
    admin(request);
    const input = parsed(testGateSchema, request.body ?? {});
    return { data: await gatesService.test(request.organization!.id, request.params.gateId, input.event) };
  });

  return Promise.resolve();
}
