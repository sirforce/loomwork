/**
 * Who can be mentioned in an environment (spec 071): its members with at least Viewer there. Only the Admin UI
 * knows who is a member, so the API asks it, signed with the provisioning secret both hold, and believes only
 * an answer signed over that very question.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { outboundRequest } from '../../shared/net/outbound.js';

export interface Mentionable {
  email: string;
  name: string | null;
  role: 'VIEWER' | 'EDITOR' | 'ADMIN' | 'OWNER';
}

export type MembersSource = (environmentId: string) => Promise<Mentionable[] | null>;

/** `t=<seconds>,v1=<HMAC-SHA256 of "members:<t>:<environment id>:<body>">` */
export function signMembersQuestion(environmentId: string, body: string, secret: string, now = Date.now()): string {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`members:${t}:${environmentId}:${body}`).digest('hex')}`;
}

/** `v1=<HMAC of "members-answer:<question signature>:<answer>">` */
export function verifyMembersAnswer(header: string | undefined, questionSignature: string, answer: string, secret: string): boolean {
  const match = /^v1=([0-9a-f]{64})$/.exec(header ?? '');
  if (!match) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`members-answer:${questionSignature}:${answer}`).digest('hex'));
  const given = Buffer.from(match[1]!);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const ROLES = new Set(['VIEWER', 'EDITOR', 'ADMIN', 'OWNER']);

/** The members of an environment, or null when the Admin UI cannot be asked or its answer cannot be believed. */
export async function askAdminAboutMembers(environmentId: string, env: Record<string, string | undefined> = process.env, fetchImpl?: typeof fetch): Promise<Mentionable[] | null> {
  const base = (env.ADMIN_INTERNAL_URL || env.ADMIN_PUBLIC_URL || env.ADMIN_URL || '').replace(/\/+$/, '');
  const secret = env.PROVISIONING_SECRET;
  if (!base || !secret) return null;
  const body = JSON.stringify({ environment_id: environmentId });
  const signature = signMembersQuestion(environmentId, body, secret);
  try {
    const res = await outboundRequest(`${base}/api/internal/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Loomwork-Signature': signature },
      body,
      timeoutMs: 5000,
      maxResponseBytes: 512 * 1024,
      maxRedirects: 0,
      // The Admin UI is this installation's own service, usually on a private address
      policy: { enforce: false, hosts: [], suffixes: [], cidrs: [] },
      ...(fetchImpl && { fetch: fetchImpl }),
    });
    if (res.status !== 200) return null;
    const text = res.body.toString('utf8');
    if (!verifyMembersAnswer(res.headers['x-loomwork-signature'], signature, text, secret)) return null;
    const answer = JSON.parse(text) as { members?: unknown };
    if (!Array.isArray(answer.members)) return null;
    const out: Mentionable[] = [];
    for (const m of answer.members.slice(0, 2000)) {
      const row = m as { email?: unknown; name?: unknown; role?: unknown };
      if (typeof row?.email !== 'string' || row.email.length > 320 || typeof row.role !== 'string' || !ROLES.has(row.role)) continue;
      out.push({ email: row.email.toLowerCase(), name: typeof row.name === 'string' && row.name.trim() ? row.name.slice(0, 200) : null, role: row.role as Mentionable['role'] });
    }
    return out;
  } catch {
    return null;
  }
}

let source: MembersSource | null = null;

/** Tests: answer in place of the Admin UI (null restores asking it). */
export function setMembersSource(fn: MembersSource | null): void {
  source = fn;
}

export function membersOf(environmentId: string): Promise<Mentionable[] | null> {
  return source ? source(environmentId) : askAdminAboutMembers(environmentId);
}
