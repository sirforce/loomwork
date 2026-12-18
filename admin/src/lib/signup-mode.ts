/**
 * Who may create an Admin UI account (contracts decision 3).
 *
 * - `invite` (default): email sign-up and first-time Google sign-in need a valid pending invite for that address.
 * - `open`: anyone may create an account (still subject to email verification when email is configured).
 *
 * Bootstrap and admin:create call BetterAuth's sign-up API with BOOTSTRAP_SIGNUP_HEADER so they keep working in
 * invite mode; e2e and scripts that create users through the public API need ADMIN_SIGNUP=open.
 */
import { prisma } from './db';
import { normalizeEmail } from './team';
import { emailConfig } from './email/config';

export type SignupMode = 'invite' | 'open';

/** Header the bootstrap / admin:create scripts send so invite mode does not block the first super admin. */
export const BOOTSTRAP_SIGNUP_HEADER = 'x-loomwork-bootstrap-signup';

export function signupMode(env: NodeJS.Dict<string> = process.env): SignupMode {
  const raw = (env.ADMIN_SIGNUP ?? 'invite').trim().toLowerCase();
  return raw === 'open' ? 'open' : 'invite';
}

/** Whether Resend is configured so verification emails actually leave the server. */
export function emailSendingConfigured(env: NodeJS.Dict<string> = process.env): boolean {
  return emailConfig(env).provider === 'resend';
}

export function isBootstrapSignup(headers: Headers | undefined): boolean {
  const expected = process.env.PROVISIONING_SECRET?.trim();
  if (!expected || !headers) return false;
  const got = headers.get(BOOTSTRAP_SIGNUP_HEADER)?.trim();
  return !!got && got === expected;
}

/** A pending, unexpired invite for this email (any tenant). */
export async function hasPendingInvite(email: string): Promise<boolean> {
  const normalised = normalizeEmail(email);
  if (!normalised) return false;
  const invite = await prisma.invite.findFirst({
    where: {
      email: normalised,
      acceptedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  return invite !== null;
}

export type SignupRefusal = { status: 'FORBIDDEN'; message: string };

/** Emails approved by the /sign-up/email before hook for the matching user.create. */
const allowedEmails = new Set<string>();

export function allowSignupEmailOnce(email: string): void {
  allowedEmails.add(normalizeEmail(email));
}

export function consumeSignupEmailAllowance(email: string): boolean {
  const key = normalizeEmail(email);
  if (!allowedEmails.has(key)) return false;
  allowedEmails.delete(key);
  return true;
}

/**
 * Whether a new account may be created for this email. Bootstrap sign-ups (header + provisioning secret)
 * always pass. In invite mode everyone else needs a pending invite.
 */
export async function refuseSignup(
  email: string | undefined,
  headers: Headers | undefined,
  env: NodeJS.Dict<string> = process.env
): Promise<SignupRefusal | null> {
  if (isBootstrapSignup(headers)) {
    if (email) allowSignupEmailOnce(email);
    return null;
  }
  if (signupMode(env) === 'open') {
    if (email) allowSignupEmailOnce(email);
    return null;
  }
  if (!email || !(await hasPendingInvite(email))) {
    return {
      status: 'FORBIDDEN',
      message: 'Sign-up is by invitation only. Ask a tenant owner or admin to invite you.',
    };
  }
  allowSignupEmailOnce(email);
  return null;
}

/**
 * For databaseHooks.user.create: allow when the sign-up hook already approved this email, or a pending invite
 * exists (Google / other OAuth first sign-in in invite mode).
 */
export async function refuseUserCreate(
  email: string | undefined,
  env: NodeJS.Dict<string> = process.env
): Promise<SignupRefusal | null> {
  if (!email) {
    return {
      status: 'FORBIDDEN',
      message: 'Sign-up is by invitation only. Ask a tenant owner or admin to invite you.',
    };
  }
  if (consumeSignupEmailAllowance(email)) return null;
  if (signupMode(env) === 'open') return null;
  if (await hasPendingInvite(email)) return null;
  return {
    status: 'FORBIDDEN',
    message: 'Sign-up is by invitation only. Ask a tenant owner or admin to invite you.',
  };
}
