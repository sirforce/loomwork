/**
 * Preview link routes (spec 016; authentication and access fixes from spec 051; what the Admin UI's screens and
 * its preview page need, spec 083 step 3).
 *
 * Managing links needs a write key (the Admin UI proxy names the signed-in person): Editors make and delete
 * links, Viewers see them without their addresses. A team link is opened with its address by a member of its
 * environment (`POST /v2/preview/open/`, the token in the body).
 *
 * Opening a link is public, because reviewers have no account. Those five routes are the only ones in this
 * module without authentication. They are rate limited per address (the reviewer's own, when the Admin UI's
 * preview page calls for them: visitor.ts), answer 404 for anything that is not a live link, and read content
 * only inside the link's own organization. A viewer shows what the link asks for in headers:
 * `X-Preview-Password`, and for email-gated links `X-Preview-Pass` (from verify-code).
 */
import './preview.docs.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/index.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { parseContentType } from '../content/by-id.js';
import { createHash } from 'node:crypto';
import { canEmailCodes, previewAddress, previewService, type OpenResult } from './preview.service.js';
import { createPreviewSchema, feedbackSchema, listPreviewQuery, memberFeedbackSchema, openMemberSchema, verifyCodeSchema, verifyEmailSchema, DEFAULT_EXPIRES_DAYS, MAX_LINKS_PER_ITEM, type ViewerProof } from './preview.types.js';
import { visitorAddress } from './visitor.js';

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
      description: 'Editor role. `public` (optionally with a password), `email_allowlist` (reviewers verify their address with a code; needs email configured: see `meta.can_email` of the list) or `login_required` (opened by a signed-in member of the environment, on the Admin UI\'s preview page; takes no password). Expires after 7 days unless `expires_in_days` (1 to 90) says otherwise. `version_number` pins a version; version numbers count per language, so name `locale` with it when the item has more than one (400 otherwise, and for a version or language the item does not have). `preview_url` is where the link opens, and `opens` says what is there: `page` (the Admin UI\'s preview page, or the page `PREVIEW_BASE_URL` names) or `data` (this API\'s JSON, when the server does not know the Admin UI\'s address).',
      security, params: contentParams, body: anyObject,
    },
  }, async (request, reply) => {
    const actor = actorWith(request, 'EDITOR', 'making preview links');
    const { contentType, contentId } = request.params;
    const input = parsed(createPreviewSchema, request.body);
    const link = await previewService.createPreviewLink(request.organization!.id, parseContentType(contentType), contentId, actor, input);
    // What kind of link, for the audit log: never its address, its password or the people on its list
    request.auditContext = {
      ...request.auditContext,
      metadata: { preview_link: link.id, access_type: link.access_type, protected: link.password_protected, people: link.allowed_emails.length, expires_in_days: input.expires_in_days ?? DEFAULT_EXPIRES_DAYS, pinned_version: link.version_number, locale: link.locale },
    };
    return reply.status(201).send({ data: link });
  });

  fastify.get<{ Params: ContentParams }>('/:contentType/:contentId/preview/', {
    preHandler,
    schema: { tags, summary: "List an item's preview links", description: 'Viewer role. Newest first, at most 200. A Viewer gets `preview_url: null` and `address_withheld: true`: whoever has the address can pass the draft on. `meta.can_email` says whether a link for a list of people can be made (the server can send codes), `meta.most` how many live links an item may have.', security, params: contentParams, querystring: { type: 'object', properties: { include_expired: { type: 'string', enum: ['true', 'false'] } } } },
  }, async (request) => {
    const reader = actorWith(request, 'VIEWER', 'reading preview links');
    const { contentType, contentId } = request.params;
    const query = parsed(listPreviewQuery, request.query, 'query');
    const links = await previewService.listPreviewLinks(request.organization!.id, parseContentType(contentType), contentId, { includeExpired: query.include_expired === 'true', reader });
    const { opens } = previewAddress();
    // What the screen has to know before the first link exists: what links open, and so whether a team link can be made
    return { data: links, meta: { count: links.length, can_email: canEmailCodes(), most: MAX_LINKS_PER_ITEM, opens, team_links: opens === 'page' } };
  });
}

export async function previewLinkRoutes(fastify: FastifyInstance): Promise<void> {
  const preHandler = adminAuth();

  fastify.get<{ Params: { previewId: string } }>('/:previewId/', { preHandler, schema: { tags, summary: 'Get a preview link, with its views and feedback', description: 'Viewer role. The latest 200 views. A Viewer gets `preview_url: null`.', security, params: idParams } }, async (request) => {
    const reader = actorWith(request, 'VIEWER', 'reading preview links');
    return { data: await previewService.getPreviewLink(request.organization!.id, request.params.previewId, reader) };
  });

  fastify.post('/open/', {
    preHandler,
    schema: {
      tags, summary: 'Open a team link by its address, as a signed-in member',
      description: 'Viewer role. For `login_required` links only, in the environment the link belongs to; the link\'s token goes in the body (`{ "token" }`), never in the address. What the Admin UI\'s preview page calls after it has checked the person\'s session and membership. Recorded as a view by that person. 404 for any other link, 410 for an expired one.',
      security, body: anyObject,
    },
  }, async (request, reply) => {
    const actor = actorWith(request, 'VIEWER', 'opening preview links');
    const { token } = parsed(openMemberSchema, request.body);
    const { linkId, content } = await previewService.openForMember(request.organization!.id, token, actor);
    request.auditContext = { ...request.auditContext, resourceId: linkId };
    reply.header('Cache-Control', 'no-store');
    return { data: content };
  });

  fastify.post('/open/feedback/', {
    preHandler,
    schema: { tags, summary: 'Leave feedback on a team link, as a signed-in member', description: 'Viewer role. `{ "token", "feedback": "approved" | "changes_requested" | "neutral", "comment" }`. One verdict per person and link: the latest.', security, body: anyObject },
  }, async (request, reply) => {
    const actor = actorWith(request, 'VIEWER', 'leaving feedback on preview links');
    const { token, ...input } = parsed(memberFeedbackSchema, request.body);
    const linkId = await previewService.memberFeedback(request.organization!.id, token, actor, input);
    request.auditContext = { ...request.auditContext, resourceId: linkId };
    return reply.status(201).send({ data: { status: 'recorded', feedback: input.feedback } });
  });

  fastify.get<{ Params: { previewId: string } }>('/:previewId/content/', {
    preHandler,
    schema: { tags, summary: 'The content a preview link shows, by the link\'s id', description: 'Editor role: it shows any link\'s content without its password or its list, to people who can read and edit the draft anyway. Recorded as a view by that person. (A team link is opened by its address with `POST /v2/preview/open/`.)', security, params: idParams },
  }, async (request) => {
    const actor = actorWith(request, 'EDITOR', 'reading the content of preview links');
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

/**
 * What reviewers do to one link is recorded up to a number of entries per window; beyond that the entries are
 * left out (the rate limits bound each address; this bounds a link, whatever the addresses). Per API process.
 */
const AUDIT_PER_LINK = 200;
const AUDIT_WINDOW_MS = 10 * 60_000;
const auditCounts = new Map<string, { count: number; resetAt: number }>();
export function resetPreviewAuditCounts(): void {
  auditCounts.clear();
}
export function auditRoom(token: string, now = Date.now()): boolean {
  const key = createHash('sha256').update(token).digest('hex').slice(0, 24);
  const entry = auditCounts.get(key);
  if (!entry || entry.resetAt <= now) {
    if (auditCounts.size > 5000) for (const [k, v] of auditCounts) if (v.resetAt <= now) auditCounts.delete(k);
    auditCounts.set(key, { count: 1, resetAt: now + AUDIT_WINDOW_MS });
    return true;
  }
  entry.count += 1;
  return entry.count <= AUDIT_PER_LINK;
}

/** Record what a reviewer does in the audit log of the link's environment (never the token: the path is not kept). */
async function inAuditLogOf(request: FastifyRequest<{ Params: TokenParams }>): Promise<void> {
  if (!auditRoom(request.params.token)) {
    request.auditContext = { skip: true };
    return;
  }
  const organizationId = await previewService.organizationOf(request.params.token);
  if (organizationId) request.auditContext = { organizationId };
}

/** Per address: opening and feedback; and, much tighter, anything that sends mail or checks a guess. */
const VIEW_LIMIT = { max: 120, timeWindow: 60_000 };
const GUESS_LIMIT = { max: 20, timeWindow: 10 * 60_000 };
// (The address is the reviewer's own when the Admin UI's preview page calls for them and vouches for it: visitor.ts)
const limit = (name: string, l: { max: number; timeWindow: number }) => ({ rateLimit: { ...l, keyGenerator: (req: FastifyRequest) => `preview-${name}:${visitorAddress(req)}` } });

/**
 * A request that carries a password is a guess, and is limited as one on every route that takes a password. (The
 * limiter keeps a count per route, so this alone would give a guesser one allowance per route; what bounds guesses
 * across routes is the reviewer's own count in the service: ten wrong passwords, wherever they are sent.)
 */
const guessOr = (name: string, plain: { max: number; timeWindow: number }) => ({
  rateLimit: {
    max: (req: FastifyRequest) => (req.headers['x-preview-password'] ? GUESS_LIMIT.max : plain.max),
    timeWindow: (req: FastifyRequest) => (req.headers['x-preview-password'] ? GUESS_LIMIT.timeWindow : plain.timeWindow),
    keyGenerator: (req: FastifyRequest) => `preview-${req.headers['x-preview-password'] ? 'password' : name}:${visitorAddress(req)}`,
  },
});

/** Public: registered at the root (`/preview/:token`), not under `/v2`. */
export async function previewPublicRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get<{ Params: TokenParams }>('/preview/:token', {
    config: guessOr('view', VIEW_LIMIT),
    schema: {
      tags, summary: 'Open a preview link',
      description: 'Public. Send `X-Preview-Password` when the link has a password, and `X-Preview-Pass` (from verify-code) when it is limited to an email list. 401 says what is still needed in `details.needs`; 404 for an unknown link; 410 for an expired one.',
      params: tokenParams,
    },
  }, async (request, reply) => {
    const result = await previewService.open(request.params.token, proofOf(request), visitorAddress(request));
    if (!result.ok) return refuse(reply, result);
    reply.header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex, nofollow').header('Referrer-Policy', 'no-referrer');
    return { data: await previewService.view(result.link, result.viewerEmail) };
  });

  fastify.post<{ Params: TokenParams }>('/preview/:token/unlock/', {
    config: limit('password', GUESS_LIMIT),
    schema: {
      tags, summary: 'Check whether a preview link opens',
      description: 'Public, with the same headers as opening the link. Answers `{ "open": true }` or the refusal that opening would give, shows no content and counts no view: for a preview page that asks for the password before it shows anything. A wrong password counts towards the link\'s lock, as it does when opening.',
      params: tokenParams,
    },
  }, async (request, reply) => {
    await inAuditLogOf(request);
    const result = await previewService.open(request.params.token, proofOf(request), visitorAddress(request));
    if (!result.ok) return refuse(reply, result);
    reply.header('Cache-Control', 'no-store');
    return { data: { open: true } };
  });

  fastify.post<{ Params: TokenParams }>('/preview/:token/verify-email/', {
    config: limit('guess', GUESS_LIMIT),
    schema: { tags, summary: 'Ask for a verification code', description: 'Public. Answers 202 at once with the same body, whether or not the address is on the link\'s list, so the list cannot be probed; the mail is sent afterwards. At most three codes per reviewer, address and link in ten minutes, ten a day per address and a hundred a day per link. 404 for no link, or one whose item is in the trash.', params: tokenParams, body: anyObject },
  }, async (request, reply) => {
    const { email } = parsed(verifyEmailSchema, request.body);
    // No link, or its item is in the trash: as opening it answers
    if (!(await previewService.answers(request.params.token))) throw ApiError.notFound('Preview link');
    await inAuditLogOf(request);
    // After the answer: it then takes the same time for an address on the list and one that is not
    const visitor = visitorAddress(request);
    previewService.afterAnswer(() => previewService.sendVerificationCode(request.params.token, email, request.log, visitor));
    return reply.status(202).send({ data: { message: 'If this address may open the preview, a code is on its way. It works once, for 10 minutes.' } });
  });

  fastify.post<{ Params: TokenParams }>('/preview/:token/verify-code/', {
    config: limit('guess', GUESS_LIMIT),
    schema: { tags, summary: 'Check a verification code', description: 'Public. A code allows the reviewer who asked for it five attempts; ten wrong codes in a row stop a reviewer for fifteen minutes (429). Somebody else\'s wrong codes use up none of a reviewer\'s tries. On success returns `pass`, to send as `X-Preview-Pass`.', params: tokenParams, body: anyObject },
  }, async (request) => {
    const { email, code } = parsed(verifyCodeSchema, request.body);
    if (!(await previewService.answers(request.params.token))) throw ApiError.notFound('Preview link');
    await inAuditLogOf(request);
    const verified = await previewService.verifyCode(request.params.token, email, code, visitorAddress(request));
    if (!verified) throw ApiError.badRequest('That code is not valid. Ask for a new one.');
    if ('retryAfter' in verified) throw ApiError.rateLimited(verified.retryAfter);
    return { data: { valid: true, ...verified } };
  });

  fastify.post<{ Params: TokenParams }>('/preview/:token/feedback/', {
    // (With a password it is a guess at the password too: the guess allowance, not a second one)
    config: guessOr('feedback', GUESS_LIMIT),
    schema: { tags, summary: 'Leave feedback on a preview', description: 'Public, with the same headers as opening the link: `approved`, `changes_requested` or `neutral`, an optional `comment`, and for a reviewer who is not known by an address an optional `name` (kept as typed, not checked). Answers `response_id`; send it back as `response_id` to replace that response instead of adding another.', params: tokenParams, body: anyObject },
  }, async (request, reply) => {
    const result = await previewService.open(request.params.token, proofOf(request), visitorAddress(request));
    if (!result.ok) return refuse(reply, result);
    request.auditContext = auditRoom(request.params.token) ? { organizationId: result.link.organizationId, resourceId: result.link.id } : { skip: true };
    const input = parsed(feedbackSchema, request.body);
    const responseId = await previewService.submitFeedback(result.link, result.viewerEmail, input);
    return reply.status(201).send({ data: { status: 'recorded', feedback: input.feedback, response_id: responseId } });
  });
}
