/**
 * Preview link routes (spec 016; authentication and access fixes from spec 051).
 *
 * Managing links needs a write key (the Admin UI proxy names the signed-in person): Editors make and delete
 * links, Viewers see them.
 *
 * Opening a link is public, because reviewers have no account. Those four routes are the only ones in this
 * module without authentication. They are rate limited per address, answer 404 for anything that is not a live
 * link, and read content only inside the link's own organization. A viewer shows what the link asks for in
 * headers: `X-Preview-Password`, and for email-gated links `X-Preview-Pass` (from verify-code).
 */
import './preview.docs.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/index.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { parseContentType } from '../content/by-id.js';
import { previewService, type OpenResult } from './preview.service.js';
import { createPreviewSchema, feedbackSchema, listPreviewQuery, verifyCodeSchema, verifyEmailSchema, type ViewerProof } from './preview.types.js';

type ContentParams = { contentType: string; contentId: string };
type TokenParams = { token: string };

const security = [{ bearerAuth: [] }];
const tags = ['Preview links'];
const contentParams = {
  type: 'object',
  required: ['contentType', 'contentId'],
  properties: { contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] }, contentId: { type: 'string' } },
} as const;
const idParams = { type: 'object', required: ['previewId'], properties: { previewId: { type: 'string' } } } as const;
const tokenParams = { type: 'object', required: ['token'], properties: { token: { type: 'string', maxLength: 100 } } } as const;
const anyObject = { type: 'object', additionalProperties: true } as const;

export async function contentPreviewRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();

  fastify.post<{ Params: ContentParams }>('/:contentType/:contentId/preview/', {
    preHandler,
    schema: {
      tags, summary: 'Make a preview link',
      description: 'Editor role. `public` (optionally with a password), `email_allowlist` (reviewers verify their address with a code; needs email configured) or `login_required` (opened by a signed-in member through the Admin UI). Expires after 7 days unless `expires_in_days` (1 to 90) says otherwise.',
      security, params: contentParams, body: anyObject,
    },
  }, async (request, reply) => {
    const actor = actorWith(request, 'EDITOR', 'making preview links');
    const { contentType, contentId } = request.params;
    const link = await previewService.createPreviewLink(request.organization!.id, parseContentType(contentType), contentId, actor, parsed(createPreviewSchema, request.body));
    return reply.status(201).send({ data: link });
  });

  fastify.get<{ Params: ContentParams }>('/:contentType/:contentId/preview/', {
    preHandler,
    schema: { tags, summary: "List an item's preview links", security, params: contentParams, querystring: { type: 'object', properties: { include_expired: { type: 'string', enum: ['true', 'false'] } } } },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading preview links');
    const { contentType, contentId } = request.params;
    const query = parsed(listPreviewQuery, request.query, 'query');
    const links = await previewService.listPreviewLinks(request.organization!.id, parseContentType(contentType), contentId, { includeExpired: query.include_expired === 'true' });
    return { data: links, meta: { count: links.length } };
  });
}

export async function previewLinkRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();

  fastify.get<{ Params: { previewId: string } }>('/:previewId/', { preHandler, schema: { tags, summary: 'Get a preview link, with its views and feedback', security, params: idParams } }, async (request) => {
    actorWith(request, 'VIEWER', 'reading preview links');
    return { data: await previewService.getPreviewLink(request.organization!.id, request.params.previewId) };
  });

  fastify.get<{ Params: { previewId: string } }>('/:previewId/content/', {
    preHandler,
    schema: { tags, summary: 'The content a preview link shows, for a signed-in member', description: 'How `login_required` links are opened. Recorded as a view by that person.', security, params: idParams },
  }, async (request) => {
    const actor = actorWith(request, 'VIEWER', 'reading preview links');
    return { data: await previewService.contentForMember(request.organization!.id, request.params.previewId, actor) };
  });

  fastify.delete<{ Params: { previewId: string } }>('/:previewId/', { preHandler, schema: { tags, summary: 'Delete a preview link', description: 'Editor role. The link stops working at once.', security, params: idParams } }, async (request, reply) => {
    actorWith(request, 'EDITOR', 'deleting preview links');
    await previewService.deletePreviewLink(request.organization!.id, request.params.previewId);
    return reply.status(204).send();
  });
}

const header = (request: FastifyRequest, name: string): string | undefined => {
  const value = request.headers[name];
  const first = Array.isArray(value) ? value[0] : value;
  return first && first.length <= 600 ? first : undefined;
};
const proofOf = (request: FastifyRequest): ViewerProof => ({ password: header(request, 'x-preview-password'), pass: header(request, 'x-preview-pass') });

/** Answer for a link that did not open. Unknown and malformed tokens look the same. */
function refuse(reply: FastifyReply, result: Exclude<OpenResult, { ok: true }>): FastifyReply {
  if (result.status === 410) throw new ApiError({ status: 410, code: 'PREVIEW_EXPIRED', message: 'This preview link has expired' });
  if (result.status === 429) throw ApiError.rateLimited(result.retryAfter);
  if (result.status !== 401) throw ApiError.notFound('Preview link');
  const message = { password: 'This preview needs its password', email_verification: 'Verify your email address to open this preview', login: 'Sign in to the Admin UI to open this preview' }[result.needs];
  return reply.status(401).send({ status: 401, code: 'PREVIEW_ACCESS_REQUIRED', message, details: { needs: result.needs } });
}

/** Record what a reviewer does in the audit log of the link's environment (never the token: the path is not kept). */
async function inAuditLogOf(request: FastifyRequest<{ Params: TokenParams }>): Promise<void> {
  const organizationId = await previewService.organizationOf(request.params.token);
  if (organizationId) request.auditContext = { organizationId };
}

/** Per address: opening and feedback; and, much tighter, anything that sends mail or checks a guess. */
const VIEW_LIMIT = { max: 120, timeWindow: 60_000 };
const GUESS_LIMIT = { max: 20, timeWindow: 10 * 60_000 };
const limit = (name: string, l: { max: number; timeWindow: number }) => ({ rateLimit: { ...l, keyGenerator: (req: FastifyRequest) => `preview-${name}:${req.ip}` } });

/** Public: registered at the root (`/preview/:token`), not under `/v2`. */
export async function previewPublicRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get<{ Params: TokenParams }>('/preview/:token', {
    // A request that carries a password is a guess, and is limited as one
    config: { rateLimit: { max: (req: FastifyRequest) => (req.headers['x-preview-password'] ? GUESS_LIMIT.max : VIEW_LIMIT.max), timeWindow: (req: FastifyRequest) => (req.headers['x-preview-password'] ? GUESS_LIMIT.timeWindow : VIEW_LIMIT.timeWindow), keyGenerator: (req: FastifyRequest) => `preview-${req.headers['x-preview-password'] ? 'password' : 'view'}:${req.ip}` } },
    schema: {
      tags, summary: 'Open a preview link',
      description: 'Public. Send `X-Preview-Password` when the link has a password, and `X-Preview-Pass` (from verify-code) when it is limited to an email list. 401 says what is still needed in `details.needs`; 404 for an unknown link; 410 for an expired one.',
      params: tokenParams,
    },
  }, async (request, reply) => {
    const result = await previewService.open(request.params.token, proofOf(request));
    if (!result.ok) return refuse(reply, result);
    reply.header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex, nofollow').header('Referrer-Policy', 'no-referrer');
    return { data: await previewService.view(result.link, result.viewerEmail) };
  });

  fastify.post<{ Params: TokenParams }>('/preview/:token/verify-email/', {
    config: limit('guess', GUESS_LIMIT),
    schema: { tags, summary: 'Ask for a verification code', description: 'Public. Always answers 202 with the same body, whether or not the address is on the link\'s list, so the list cannot be probed.', params: tokenParams, body: anyObject },
  }, async (request, reply) => {
    const { email } = parsed(verifyEmailSchema, request.body);
    await inAuditLogOf(request);
    await previewService.sendVerificationCode(request.params.token, email, request.log);
    return reply.status(202).send({ data: { message: 'If this address may open the preview, a code is on its way. It works once, for 10 minutes.' } });
  });

  fastify.post<{ Params: TokenParams }>('/preview/:token/verify-code/', {
    config: limit('guess', GUESS_LIMIT),
    schema: { tags, summary: 'Check a verification code', description: 'Public. A code allows five attempts. On success returns `pass`, to send as `X-Preview-Pass`.', params: tokenParams, body: anyObject },
  }, async (request) => {
    const { email, code } = parsed(verifyCodeSchema, request.body);
    await inAuditLogOf(request);
    const verified = await previewService.verifyCode(request.params.token, email, code);
    if (!verified) throw ApiError.badRequest('That code is not valid. Ask for a new one.');
    return { data: { valid: true, ...verified } };
  });

  fastify.post<{ Params: TokenParams }>('/preview/:token/feedback/', {
    config: limit('feedback', GUESS_LIMIT),
    schema: { tags, summary: 'Leave feedback on a preview', description: 'Public, with the same headers as opening the link: `approved`, `changes_requested` or `neutral`, and an optional comment.', params: tokenParams, body: anyObject },
  }, async (request, reply) => {
    const result = await previewService.open(request.params.token, proofOf(request));
    if (!result.ok) return refuse(reply, result);
    request.auditContext = { organizationId: result.link.organizationId, resourceId: result.link.id };
    const input = parsed(feedbackSchema, request.body);
    await previewService.submitFeedback(result.link, result.viewerEmail, input);
    return reply.status(201).send({ data: { status: 'recorded', feedback: input.feedback } });
  });
}
