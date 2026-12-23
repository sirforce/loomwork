/**
 * The read-only showcase visitor (spec 058 §2). A user flag set only by
 * provisioning or a super admin. For visitors the server-side proxies:
 *   - ask the CMS API for masked personal data (the API honours the header only
 *     with a write key or the provisioning secret, which only the Admin holds);
 *   - refuse changes, exports, API keys, webhooks, backups, settings and
 *     provider credentials, whatever the visitor's role says.
 */
import { prisma } from './db';

export const MASK_HEADER = 'X-Loomwork-Mask-Personal-Data';
export { DEMO_BANNER_TEXT } from './demo-visitor-text';
export const READ_ONLY_MESSAGE = "This is the read-only demo: changes aren't saved.";

export type ProxyArea = 'cms' | 'forms' | 'commerce';

export async function isDemoVisitor(userId: string | undefined | null): Promise<boolean> {
  if (!userId) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isDemoVisitor: true } });
  return user?.isDemoVisitor === true;
}

/** Headers a proxy adds to its CMS API request. */
export function maskHeaders(visitor: boolean): Record<string, string> {
  return visitor ? { [MASK_HEADER]: 'true' } : {};
}

const EXPORT = /^export(\.(csv|json))?$|^export-form$|^download$/;
/** CMS API admin areas a visitor never sees */
const CMS_ADMIN_BLOCKED = new Set(['tokens', 'webhooks', 'hooks', 'backups', 'export', 'import', 'audit', 'commerce', 'users', 'auth', 'forms']);

/** Why a visitor can't make this proxy request, or null when it is allowed. */
export function visitorBlockReason(area: ProxyArea, method: string, path: string[]): string | null {
  if (method !== 'GET' && method !== 'HEAD') return READ_ONLY_MESSAGE;
  if (path.some((segment) => EXPORT.test(segment))) return 'Exports are not available in the read-only demo.';
  // Spec 082: a respondent's file is personal data that cannot be masked
  if (area === 'forms' && path[1] === 'submissions' && path[3] === 'files') return 'Files of responses are not available in the read-only demo.';
  if (area === 'cms' && path[0] === 'admin' && CMS_ADMIN_BLOCKED.has(path[1] ?? '')) {
    return 'API keys, webhooks, backups and settings are not available in the read-only demo.';
  }
  // Spec 051: a preview link shows a draft to whoever holds it
  if (area === 'cms' && (path[0] === 'preview' || (path[0] === 'content' && path[3] === 'preview'))) {
    return 'Preview links are not available in the read-only demo.';
  }
  if (area === 'commerce' && path[0] !== 'orders') {
    return 'Commerce settings and provider credentials are not available in the read-only demo.';
  }
  return null;
}

const DOTS = '•••';

/** "Ada Lovelace" -> "A••• L•••" (same rule as the API's masking). */
export function maskName<T extends string | null | undefined>(value: T): T {
  if (typeof value !== 'string') return value;
  return value.trim().split(/\s+/).filter(Boolean).map((p) => `${Array.from(p)[0]}${DOTS}`).join(' ') as T;
}

/** "ada@example.com" -> "a•••@e•••.com" */
export function maskEmail<T extends string | null | undefined>(value: T): T | string {
  if (typeof value !== 'string') return value;
  const at = value.lastIndexOf('@');
  if (at < 1) return '[hidden in the demo]';
  const domain = value.slice(at + 1);
  return `${Array.from(value)[0]}${DOTS}@${Array.from(domain)[0] ?? ''}${DOTS}.${domain.slice(domain.lastIndexOf('.') + 1)}`;
}

type Member = { user?: { email?: string | null; name?: string | null; image?: string | null } | null };

/** The team list as the visitor sees it: masked people, no invites. */
export function maskTeamForVisitor<M extends Member>(team: { members: M[]; invites: unknown[] }): { members: M[]; invites: never[] } {
  return {
    members: team.members.map((m) => ({
      ...m,
      user: m.user ? { ...m.user, email: maskEmail(m.user.email), name: maskName(m.user.name), image: null } : m.user,
    })),
    invites: [],
  };
}
