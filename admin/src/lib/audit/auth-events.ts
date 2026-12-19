/**
 * Audit entries for BetterAuth endpoints (spec 056): sign-in success and
 * failure, sign-out, sign-up, password change and reset, email verification
 * and OAuth links. Wired up as hooks in src/lib/auth.ts. Never records
 * passwords or tokens: only the endpoint, the outcome and who.
 */
import type { ActorType, AuditCategory, AuditOutcome } from '@prisma/client';

export interface AuthAuditEntry {
  action: string;
  category: AuditCategory;
  outcome: AuditOutcome;
  actorType: ActorType;
  actorId?: string;
  actorEmail?: string;
  resourceType?: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
}

interface AuthUser {
  id?: string;
  email?: string;
}

export interface AuthHookInput {
  path: string;
  params?: Record<string, string | undefined> | undefined;
  body?: unknown;
  /** What the endpoint returned: a response object, or an APIError */
  returned?: unknown;
  newSession?: { user?: AuthUser } | null | undefined;
  session?: { user?: AuthUser } | null | undefined;
}

type Spec = { success: string; failure?: string; actor: 'new' | 'session' | 'returned' | 'body' | 'either' };

const ENDPOINTS: Record<string, Spec> = {
  '/sign-in/email': { success: 'auth.sign_in', failure: 'auth.sign_in.failed', actor: 'new' },
  '/sign-up/email': { success: 'auth.sign_up', failure: 'auth.sign_up.failed', actor: 'new' },
  '/callback/:id': { success: 'auth.sign_in', failure: 'auth.sign_in.failed', actor: 'new' },
  '/sign-out': { success: 'auth.sign_out', actor: 'session' },
  '/change-password': { success: 'auth.password.changed', failure: 'auth.password.change_failed', actor: 'session' },
  '/set-password': { success: 'auth.password.set', failure: 'auth.password.set_failed', actor: 'session' },
  '/request-password-reset': { success: 'auth.password.reset_requested', actor: 'body' },
  '/forget-password': { success: 'auth.password.reset_requested', actor: 'body' },
  '/reset-password': { success: 'auth.password.reset', failure: 'auth.password.reset_failed', actor: 'returned' },
  '/verify-email': { success: 'auth.email.verified', failure: 'auth.email.verification_failed', actor: 'returned' },
  '/send-verification-email': { success: 'auth.email.verification_sent', actor: 'body' },
  '/change-email': { success: 'auth.email.change_requested', failure: 'auth.email.change_failed', actor: 'session' },
  '/unlink-account': { success: 'auth.oauth.unlinked', failure: 'auth.oauth.unlink_failed', actor: 'session' },
  '/revoke-session': { success: 'auth.session.revoked', actor: 'session' },
  '/revoke-sessions': { success: 'auth.session.revoked_all', actor: 'session' },
  '/revoke-other-sessions': { success: 'auth.session.revoked_others', actor: 'session' },
  // Spec 069. The entries never carry a code, a secret or a link: only who, and what happened.
  '/two-factor/enable': { success: 'auth.two_factor.setup_started', failure: 'auth.two_factor.setup_failed', actor: 'session' },
  '/two-factor/verify-totp': { success: 'auth.two_factor.verified', failure: 'auth.two_factor.failed', actor: 'either' },
  '/two-factor/verify-backup-code': { success: 'auth.two_factor.backup_code_used', failure: 'auth.two_factor.failed', actor: 'either' },
  '/two-factor/generate-backup-codes': { success: 'auth.two_factor.backup_codes_regenerated', failure: 'auth.two_factor.backup_codes_failed', actor: 'session' },
  '/sign-in/magic-link': { success: 'auth.magic_link.requested', failure: 'auth.magic_link.request_failed', actor: 'body' },
  '/magic-link/verify': { success: 'auth.magic_link.used', failure: 'auth.sign_in.failed', actor: 'new' },
  '/delete-user': { success: 'auth.account.deleted', failure: 'auth.account.delete_failed', actor: 'session' },
};

/** Status code of an APIError-like value, or undefined for a normal response. */
function errorStatus(returned: unknown): number | undefined {
  if (returned && typeof returned === 'object' && 'statusCode' in returned) {
    const code = (returned as { statusCode: unknown }).statusCode;
    return typeof code === 'number' ? code : undefined;
  }
  return undefined;
}

function errorCode(returned: unknown): string | undefined {
  const body = (returned as { body?: { code?: unknown } } | undefined)?.body;
  return typeof body?.code === 'string' ? body.code : undefined;
}

function bodyEmail(body: unknown): string | undefined {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' && email.length <= 320 ? email.toLowerCase() : undefined;
}

export function authAuditEvent(input: AuthHookInput): AuthAuditEntry | null {
  const spec = ENDPOINTS[input.path];
  if (!spec) return null;

  const status = errorStatus(input.returned);
  const isRedirect = status !== undefined && status >= 300 && status < 400;
  const failed = status !== undefined && status >= 400;

  const user: AuthUser | undefined =
    spec.actor === 'new'
      ? input.newSession?.user
      : spec.actor === 'session'
        ? input.session?.user
        : spec.actor === 'either'
          ? (input.newSession?.user ?? input.session?.user)
          : spec.actor === 'returned'
            ? (input.returned as { user?: AuthUser } | undefined)?.user
            : undefined;

  const provider = input.path === '/callback/:id' ? input.params?.id : undefined;
  const metadata: Record<string, unknown> = {
    ...(input.path === '/sign-in/magic-link' || input.path === '/magic-link/verify' ? { method: 'magic_link' } : input.path.startsWith('/sign-in/') || input.path.startsWith('/sign-up/') ? { method: 'email' } : {}),
    ...(provider && { method: provider }),
    ...(input.path === '/unlink-account' && { provider: (input.body as { providerId?: string } | undefined)?.providerId }),
  };

  // OAuth callbacks always redirect; only a new session means a sign-in happened
  if (input.path === '/callback/:id' && !input.newSession?.user && !failed) return null;
  if (isRedirect && spec.actor === 'new' && !input.newSession?.user && input.path !== '/callback/:id') return null;

  if (failed) {
    if (!spec.failure) return null;
    const code = errorCode(input.returned);
    return {
      action: spec.failure,
      category: 'AUTH',
      outcome: 'FAILURE',
      actorType: user?.id ? 'USER' : 'ANONYMOUS',
      ...(user?.id && { actorId: user.id }),
      ...((user?.email ?? bodyEmail(input.body)) && { actorEmail: user?.email ?? bodyEmail(input.body) }),
      resourceType: 'user',
      ...(user?.id && { resourceId: user.id }),
      metadata: { ...metadata, status, ...(code && { code }) },
    };
  }

  const email = user?.email ?? (spec.actor === 'body' ? bodyEmail(input.body) : undefined);
  return {
    action: spec.success,
    category: 'AUTH',
    outcome: 'SUCCESS',
    actorType: user?.id ? 'USER' : 'ANONYMOUS',
    ...(user?.id && { actorId: user.id }),
    ...(email && { actorEmail: email }),
    resourceType: 'user',
    ...(user?.id && { resourceId: user.id }),
    ...(Object.keys(metadata).length > 0 && { metadata }),
  };
}

/** An OAuth account linked to a user (first Google sign-in, or linking later). */
export function accountLinkedEvent(account: { userId: string; providerId: string }): AuthAuditEntry | null {
  if (account.providerId === 'credential') return null;
  return {
    action: 'auth.oauth.linked',
    category: 'AUTH',
    outcome: 'SUCCESS',
    actorType: 'USER',
    actorId: account.userId,
    resourceType: 'user',
    resourceId: account.userId,
    metadata: { provider: account.providerId },
  };
}

export function requestContextFromHeaders(headers: Headers | undefined): { ipAddress?: string; userAgent?: string; requestId?: string } {
  if (!headers) return {};
  const ip = headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || undefined;
  return {
    ...(ip && { ipAddress: ip }),
    ...(headers.get('user-agent') && { userAgent: headers.get('user-agent')! }),
    ...(headers.get('x-request-id') && { requestId: headers.get('x-request-id')! }),
  };
}
