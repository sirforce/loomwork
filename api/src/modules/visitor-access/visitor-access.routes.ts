/**
 * The visitor signing secret (spec 073), registered under /v2/admin/visitor-access. Write key; an Admin's work.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorWith } from '../../shared/actor/route.js';
import { accepts, bool, data, documentRoutes, nullable, obj, str, time } from '../../shared/http/route-docs.js';
import { DEFAULT_GRACE_HOURS, MAX_GRACE_HOURS, visitorSecrets } from './secrets.js';

const rotateBody = z.object({ grace_hours: z.number().int().min(0).max(MAX_GRACE_HOURS).default(DEFAULT_GRACE_HOURS) }).strict();

const statusDoc = {
  configured: { ...bool, description: 'Whether the environment has a signing secret. Without one it accepts no visitor claims, and restricted content is visible only to preview reads' },
  audience: { ...str, description: 'What the `aud` claim of a token must be: this environment\'s id' },
  secret: nullable(obj({ hint: { ...str, description: 'The last four characters' }, created_at: time })),
  previous: { ...nullable(obj({ hint: str, expires_at: time })), description: 'The secret that was replaced, while it is still accepted' },
};
const withSecret = { ...statusDoc, signing_secret: { ...str, description: 'The secret. Given here and never again: store it where the site\'s server can read it' } };

documentRoutes({
  'GET /v2/admin/visitor-access/': { response: { 200: data(obj(statusDoc)) } },
  'POST /v2/admin/visitor-access/secret/': { response: { 201: data(obj(withSecret)) } },
  'POST /v2/admin/visitor-access/secret/rotate/': { body: accepts(rotateBody), response: { 200: data(obj(withSecret)) } },
  'DELETE /v2/admin/visitor-access/secret/previous/': { response: { 200: data(obj(statusDoc)) } },
  'DELETE /v2/admin/visitor-access/secret/': { response: { 200: data(obj(statusDoc)) } },
});

export function visitorAccessRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Admin'];
  const WHAT = 'managing the visitor signing secret';

  fastify.get('/', { preHandler: adminAuth(), schema: { tags, summary: 'Visitor access: whether there is a signing secret, and the audience to sign for' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    return { data: await visitorSecrets.status(request.user.organizationId) };
  });

  fastify.post('/secret/', { preHandler: adminAuth(), schema: { tags, summary: 'Make the visitor signing secret (shown once)' } }, async (request, reply) => {
    actorWith(request, 'ADMIN', WHAT);
    const made = await visitorSecrets.create(request.user.organizationId);
    // The answer holds a secret: nothing between here and the caller may keep it
    reply.header('Cache-Control', 'no-store');
    return reply.code(201).send({ data: made });
  });

  fastify.post('/secret/rotate/', { preHandler: adminAuth(), schema: { tags, summary: 'Replace the visitor signing secret; the old one is accepted for a while longer' } }, async (request, reply) => {
    actorWith(request, 'ADMIN', WHAT);
    const parsed = rotateBody.safeParse(request.body ?? {});
    if (!parsed.success) throw ApiError.validationError(parsed.error.flatten().fieldErrors);
    reply.header('Cache-Control', 'no-store');
    return { data: await visitorSecrets.rotate(request.user.organizationId, parsed.data.grace_hours) };
  });

  fastify.delete('/secret/previous/', { preHandler: adminAuth(), schema: { tags, summary: 'Stop accepting the replaced signing secret now' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    return { data: await visitorSecrets.revokePrevious(request.user.organizationId) };
  });

  fastify.delete('/secret/', { preHandler: adminAuth(), schema: { tags, summary: 'Remove the visitor signing secret: no visitor can then read restricted content' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    return { data: await visitorSecrets.remove(request.user.organizationId) };
  });

  return Promise.resolve();
}
