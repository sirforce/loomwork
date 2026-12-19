/**
 * Visitor claims on a request (spec 073). Called by the key check, once the request's environment is known:
 * claims are only ever checked against the environment of the key they came with.
 */
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiError } from '../../shared/errors/api-error.js';
import { HookRefusedError, runBefore } from '../../shared/hooks/runner.js';
import { hasHookSources } from '../../shared/hooks/runner.js';
import { ACCESS_TAG, CLAIMS_HEADER, MAX_TAGS, verifyVisitorClaims } from './claims.js';
import { acceptedSecrets, audienceOf } from './secrets.js';

export const CLAIMS_ERROR_CODE = 'VISITOR_CLAIMS_INVALID';

const MESSAGES: Record<string, string> = {
  not_configured: 'This environment has no visitor signing secret, so it accepts no visitor claims',
  expired: 'The visitor claims have expired. Sign new ones',
  not_yet_valid: 'The visitor claims are not valid yet. Check the clock of the server that signs them',
  lifetime: 'Visitor claims may live at most 15 minutes (exp - iat)',
  audience: 'The visitor claims are for another environment (aud)',
  signature: 'The visitor claims are not signed with this environment\'s signing secret',
  algorithm: 'Visitor claims must be signed with HS256',
  claims: 'The visitor claims need sub, access (a list of tags), aud, iat and exp',
  malformed: 'The visitor claims are not a JWT',
};

function refuse(reason: string): never {
  throw new ApiError({ status: 401, code: CLAIMS_ERROR_CODE, message: MESSAGES[reason] ?? 'The visitor claims were not accepted', details: { reason } });
}

const narrowed = z.object({ tags: z.array(z.string().regex(ACCESS_TAG)).max(MAX_TAGS) }).strict();

/**
 * Reads and checks `X-Loomwork-Visitor-Claims`. Without the header nothing happens. With it, the request either
 * gets a visitor or is refused: claims that were sent are never quietly dropped.
 */
export async function applyVisitorClaims(request: FastifyRequest): Promise<void> {
  const header = request.headers[CLAIMS_HEADER];
  if (header === undefined) return;
  const organization = request.organization;
  // The key check runs first; without an environment there is nothing to check claims against
  if (!organization) return;
  // The same header twice arrives as a list: which one counts is not something to guess
  if (typeof header !== 'string') refuse('malformed');
  const secrets = acceptedSecrets(organization);
  if (secrets.length === 0) {
    // A secret that is stored but cannot be opened (the installation's sealing key changed) is an operator's
    // problem to see, not something to tell the caller
    if (organization.visitorAccess) request.log.error({ organization: organization.id }, 'The visitor signing secret could not be opened or has expired; no visitor claims are accepted');
    refuse('not_configured');
  }
  const result = verifyVisitorClaims(header, { secrets, audience: audienceOf(organization) });
  if (!result.ok) refuse(result.reason);

  const claimed = result.claims.tags;
  let tags = claimed;
  if (hasHookSources()) {
    try {
      const out = await runBefore<{ tags: string[] }>({
        event: 'content:access:before_read',
        organizationId: organization.id,
        target: { route: request.routeOptions?.url ?? null, params: { ...(request.params as Record<string, unknown>) } },
        extra: { visitor: { sub: result.claims.sub } },
        input: { tags: [...claimed] },
        // A hook may take tags away. One it adds is not an answer
        check: (candidate) => {
          const parsed = narrowed.parse(candidate);
          if (parsed.tags.some((tag) => !claimed.includes(tag))) throw new Error('A hook cannot add an access tag');
          return { tags: [...new Set(parsed.tags)] };
        },
        quiet: true,
        // A hook here exists to take access away: one that fails, or answers with something that cannot be
        // used, must not leave the visitor with everything it was there to remove
        strict: true,
        log: request.log,
      });
      tags = out?.tags ?? claimed;
    } catch (error) {
      if (!(error instanceof HookRefusedError)) throw error;
      // Refused: the visitor reads as anyone does
      tags = [];
    }
  }
  request.visitor = { sub: result.claims.sub, tags };
}
