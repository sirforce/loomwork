/**
 * Reassigning an item in review names a person (spec 051). People live in this application's database, so the
 * check that the person can act in the environment is made here, before the content API is called: the API
 * cannot make it. The address it records comes from our database, never from the browser.
 */
import { prisma } from './db';
import { holdsRole } from './permissions';

export type ReassignCheck = { ok: true; body: string } | { ok: false; status: 400 | 404; error: string };

const USER_ID = /^[A-Za-z0-9_-]{1,64}$/;

export async function prepareReassign(raw: ArrayBuffer | undefined, tenantId: string, environmentId: string): Promise<ReassignCheck> {
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder().decode(raw ?? new ArrayBuffer(0)) || '{}');
  } catch {
    return { ok: false, status: 400, error: 'The request body is not valid JSON' };
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, status: 400, error: 'The request body must be an object' };
  const { assign_to_user_id: userId, assign_to_email: _fromBrowser, ...rest } = input as Record<string, unknown>;
  if (typeof userId !== 'string' || !USER_ID.test(userId)) return { ok: false, status: 400, error: 'assign_to_user_id is required' };

  // Someone who can act on it here: an Editor or higher in this environment. The same answer for a person who
  // does not exist and one who is in another tenant.
  const notHere: ReassignCheck = { ok: false, status: 404, error: 'That person is not an Editor, Admin or Owner in this environment' };
  if (!(await holdsRole(userId, tenantId, environmentId, 'EDITOR'))) return notHere;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user?.email) return notHere;

  return { ok: true, body: JSON.stringify({ ...rest, assign_to_user_id: userId, assign_to_email: user.email }) };
}

export type NotifyCheck = { ok: true; body: string } | { ok: false; status: 400 | 404; error: string };

/**
 * Review mail names people by address (spec 051 follow-up). Through the Admin UI only members who can act in the
 * environment may be named, so it is not a way to write to strangers; the answer is the same for an address that
 * belongs to nobody and one that belongs to someone elsewhere.
 */
export async function prepareNotify(raw: ArrayBuffer | undefined, tenantId: string, environmentId: string): Promise<NotifyCheck> {
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder().decode(raw ?? new ArrayBuffer(0)) || '{}');
  } catch {
    return { ok: false, status: 400, error: 'The request body is not valid JSON' };
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, status: 400, error: 'The request body must be an object' };
  const { emails, ...rest } = input as Record<string, unknown>;
  if (!Array.isArray(emails) || emails.length === 0 || emails.length > 20 || emails.some((e) => typeof e !== 'string')) {
    return { ok: false, status: 400, error: 'emails must list 1 to 20 addresses' };
  }
  const wanted = [...new Set((emails as string[]).map((e) => e.trim().toLowerCase()))];
  const users = await prisma.user.findMany({ where: { email: { in: wanted, mode: 'insensitive' } }, select: { id: true, email: true } });
  // Members of this tenant only: a super admin passes every role check, and is not a reviewer here unless a member
  const members = new Set<string>();
  for (const user of users) {
    if (!user.email) continue;
    const member = await prisma.tenantMember.findUnique({ where: { userId_tenantId: { userId: user.id, tenantId } }, select: { id: true } });
    if (member && (await holdsRole(user.id, tenantId, environmentId, 'EDITOR'))) members.add(user.email.toLowerCase());
  }
  if (members.size !== wanted.length) return { ok: false, status: 404, error: 'Review mail can only go to Editors, Admins and Owners of this environment' };
  return { ok: true, body: JSON.stringify({ ...rest, emails: [...members] }) };
}
