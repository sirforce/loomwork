/**
 * Who can decide a form review in an environment (spec 068): members of the tenant whose role there is Editor
 * or above. The CMS API does not know who is a member, so it asks (see app/api/internal/reviewers), and so does
 * the pipeline designer before a step is saved.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { TenantRole } from '@prisma/client';
import { prisma } from '@/lib/db';

const RANK: Record<TenantRole, number> = { VIEWER: 1, EDITOR: 2, ADMIN: 3, OWNER: 4 };
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/** A list of at most 50 plausible addresses, lower case, each once */
export function cleanEmails(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 50) return null;
  const out = new Set<string>();
  for (const v of value) {
    if (typeof v !== 'string' || v.length > 320 || !EMAIL.test(v.trim())) return null;
    out.add(v.trim().toLowerCase());
  }
  return [...out];
}

async function membersWithRoles(tenantId: string, environmentId: string): Promise<Array<{ email: string; role: TenantRole }>> {
  const members = await prisma.tenantMember.findMany({
    where: { tenantId },
    select: { role: true, user: { select: { email: true } }, environmentAccess: { where: { environmentId }, select: { role: true } } },
  });
  return members
    .filter((m) => !!m.user?.email)
    // A role set for this environment replaces the tenant-wide one
    .map((m) => ({ email: m.user.email.toLowerCase(), role: m.environmentAccess[0]?.role ?? m.role }));
}

/**
 * Which of these addresses belong to members who can decide here, and who the environment's Admins and Owners
 * are. A platform super admin who is not a member is not listed: they can decide, but whether an address is a
 * super admin is not something to answer.
 */
export async function reviewersAnswer(tenantId: string, environmentId: string, emails: string[]): Promise<{ can: string[]; admins: string[] }> {
  const members = await membersWithRoles(tenantId, environmentId);
  const editors = new Set(members.filter((m) => RANK[m.role] >= RANK.EDITOR).map((m) => m.email));
  return {
    can: emails.filter((e) => editors.has(e.toLowerCase())),
    admins: members.filter((m) => RANK[m.role] >= RANK.ADMIN).map((m) => m.email),
  };
}

/**
 * Checks `X-Loomwork-Signature: t=<seconds>,v1=<HMAC-SHA256 of "reviewers:<t>:<environment id>:<body>">`, made
 * with the provisioning secret the API and the Admin UI share. Five minutes; nothing without a secret.
 */
export function verifyReviewersQuestion(header: string | null, environmentId: string, body: string, env: Record<string, string | undefined> = process.env, now = Date.now()): boolean {
  const secret = env.PROVISIONING_SECRET;
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? '');
  if (!secret || !match) return false;
  const t = Number(match[1]);
  if (Math.abs(Math.floor(now / 1000) - t) > 300) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`reviewers:${t}:${environmentId}:${body}`).digest('hex'));
  const given = Buffer.from(match[2]!);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Sign an answer, so that the API knows it came from the Admin UI and belongs to its question: HMAC-SHA256 of
 * "reviewers-answer:<the question's signature>:<answer body>" with the same secret. Sent as `X-Loomwork-Signature`.
 */
export function signReviewersAnswer(questionSignature: string, answer: string, env: Record<string, string | undefined> = process.env): string {
  return `v1=${createHmac('sha256', env.PROVISIONING_SECRET ?? '').update(`reviewers-answer:${questionSignature}:${answer}`).digest('hex')}`;
}

/**
 * Who can be mentioned in a review note (spec 071): the members of the tenant with any role in this environment
 * (Viewer or above), with the name they go by. A platform super admin who is not a member is not listed.
 */
export async function mentionableMembers(tenantId: string, environmentId: string): Promise<Array<{ email: string; name: string | null; role: TenantRole }>> {
  const members = await prisma.tenantMember.findMany({
    where: { tenantId },
    select: { role: true, user: { select: { email: true, name: true, isActive: true } }, environmentAccess: { where: { environmentId }, select: { role: true } } },
    orderBy: { id: 'asc' },
    take: 2000,
  });
  return members
    .filter((m) => !!m.user?.email && m.user.isActive !== false)
    .map((m) => ({ email: m.user.email.toLowerCase(), name: m.user.name?.trim() || null, role: m.environmentAccess[0]?.role ?? m.role }))
    .sort((a, b) => a.email.localeCompare(b.email));
}

/** As `verifyReviewersQuestion`, for the members question: "members:<t>:<environment id>:<body>". */
export function verifyMembersQuestion(header: string | null, environmentId: string, body: string, env: Record<string, string | undefined> = process.env, now = Date.now()): boolean {
  const secret = env.PROVISIONING_SECRET;
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header ?? '');
  if (!secret || !match) return false;
  const t = Number(match[1]);
  if (Math.abs(Math.floor(now / 1000) - t) > 300) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`members:${t}:${environmentId}:${body}`).digest('hex'));
  const given = Buffer.from(match[2]!);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** HMAC-SHA256 of "members-answer:<the question's signature>:<answer body>". */
export function signMembersAnswer(questionSignature: string, answer: string, env: Record<string, string | undefined> = process.env): string {
  return `v1=${createHmac('sha256', env.PROVISIONING_SECRET ?? '').update(`members-answer:${questionSignature}:${answer}`).digest('hex')}`;
}
