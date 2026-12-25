/**
 * The preview page's calls to the CMS API (spec 083, step 3). Server only: the browser never talks to the API,
 * so the link's token goes to no other party and the API's address is known in one place. Only the API's public
 * preview routes are called here, with no key and no session: this module can read nothing but the one link.
 * (A team link, which needs a member's session, is in `member.ts`.)
 */
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import type { Proof } from './seal';

export type Need = 'password' | 'email_verification' | 'login';
export type Refusal =
  | { kind: 'needs'; needs: Need }
  /** Unknown, deleted, or its item is in the trash: the API does not say which, and neither does the page */
  | { kind: 'gone' }
  | { kind: 'expired' }
  | { kind: 'limited'; retryAfter: number | null }
  | { kind: 'unavailable' };

export interface PreviewField {
  key: string;
  name?: string;
  type: string;
  [more: string]: unknown;
}
export interface PreviewContent {
  content_type: 'page' | 'post' | 'collection_item';
  version_number: number;
  locale: string;
  title: string;
  status: string;
  fields: Record<string, unknown>;
  last_modified: string;
  preview: { title: string | null; message: string | null; from?: string | null; expires_at: string | null; pinned?: boolean };
  model: { fields: PreviewField[]; components: Record<string, { name?: string; fields: PreviewField[] }> } | null;
}

export type Opened = { ok: true; content: PreviewContent } | ({ ok: false } & Refusal);
export type Verdict = 'approved' | 'changes_requested' | 'neutral';

type Env = Record<string, string | undefined>;
export const apiBase = (env: Env = process.env) => (env.CMS_API_URL || 'http://localhost:3800').replace(/\/+$/, '');

/** How many proxies stand in front of the Admin UI and add to `X-Forwarded-For` (`ADMIN_TRUSTED_PROXY_HOPS`); 0: not said */
export function trustedHops(env: Env = process.env): number {
  const n = Number(env.ADMIN_TRUSTED_PROXY_HOPS ?? '');
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 0;
}

/**
 * The reviewer's address, when this server can know it: the entry of `X-Forwarded-For` that the outermost
 * trusted proxy added, counted from the right (`ADMIN_TRUSTED_PROXY_HOPS` proxies; 1: the last entry). Entries
 * further left are whatever the caller sent, and are never believed. Without the setting no address is named:
 * the API then counts every reviewer against the Admin UI's own allowance, which is shared but cannot be dodged.
 */
export function visitorOf(headers: Headers, env: Env = process.env): string | null {
  const hops = trustedHops(env);
  if (hops === 0) return null;
  const entries = (headers.get('x-forwarded-for') ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  const address = entries[entries.length - hops];
  return address && address.length <= 45 && isIP(address) !== 0 ? address : null;
}

/**
 * Tells the API whose allowance a call uses: the reviewer's, not this server's (all reviewers would share one).
 * Signed with the secret the Admin UI shares with the API; the API ignores an unsigned address.
 */
export function visitorHeaders(address: string | null, env: Env = process.env, now: number = Date.now()): Record<string, string> {
  const secret = env.PROVISIONING_SECRET;
  if (!address || !secret) return {};
  const t = Math.floor(now / 1000);
  return { 'X-Loomwork-Visitor': address, 'X-Loomwork-Visitor-Signature': `t=${t},v1=${createHmac('sha256', secret).update(`visitor:${t}:${address}`).digest('hex')}` };
}

const proofHeaders = (proof: Proof): Record<string, string> => ({
  ...(proof.password && { 'X-Preview-Password': proof.password }),
  ...(proof.pass && { 'X-Preview-Pass': proof.pass }),
});

interface Answer {
  status: number;
  body: { data?: unknown; code?: string; details?: { needs?: unknown; retryAfter?: unknown }; message?: string } | null;
  retryAfter: number | null;
}

async function send(token: string, path: string, init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: unknown }, visitor: string | null): Promise<Answer | null> {
  try {
    const res = await fetch(`${apiBase()}/preview/${encodeURIComponent(token)}${path}`, {
      method: init.method,
      headers: { Accept: 'application/json', ...(init.body !== undefined && { 'Content-Type': 'application/json' }), ...init.headers, ...visitorHeaders(visitor) },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    let body: Answer['body'] = null;
    try {
      body = (await res.json()) as Answer['body'];
    } catch {
      // No body, or not JSON
    }
    // How long to wait: the limiter says it in a header, a lock in the body
    const after = [Number(res.headers.get('retry-after')), Number(body?.details?.retryAfter)].find((n) => Number.isFinite(n) && n > 0);
    return { status: res.status, body, retryAfter: after ? Math.min(Math.ceil(after), 24 * 3600) : null };
  } catch {
    // Never the address that was called: it holds the token
    return null;
  }
}

function refusal(answer: Answer | null): Refusal {
  if (!answer) return { kind: 'unavailable' };
  if (answer.status === 401) {
    const needs = answer.body?.details?.needs;
    if (needs === 'password' || needs === 'email_verification' || needs === 'login') return { kind: 'needs', needs };
    return { kind: 'gone' };
  }
  if (answer.status === 404) return { kind: 'gone' };
  if (answer.status === 410) return { kind: 'expired' };
  if (answer.status === 429) return { kind: 'limited', retryAfter: answer.retryAfter };
  return { kind: 'unavailable' };
}

const isContent = (value: unknown): value is PreviewContent =>
  typeof value === 'object' && value !== null && typeof (value as PreviewContent).fields === 'object' && (value as PreviewContent).fields !== null && typeof (value as PreviewContent).preview === 'object';

/** The content, counted by the API as one view; or why not */
export async function openPreview(token: string, proof: Proof, visitor: string | null): Promise<Opened> {
  const answer = await send(token, '', { method: 'GET', headers: proofHeaders(proof) }, visitor);
  if (answer?.status === 200 && isContent(answer.body?.data)) return { ok: true, content: answer.body.data };
  return { ok: false, ...refusal(answer) };
}

/** Whether this proof opens the link: shows nothing and counts no view. A wrong password counts towards the link's lock. */
export async function checkPreview(token: string, proof: Proof, visitor: string | null): Promise<{ ok: true } | ({ ok: false } & Refusal)> {
  const answer = await send(token, '/unlock/', { method: 'POST', headers: proofHeaders(proof) }, visitor);
  return answer?.status === 200 ? { ok: true } : { ok: false, ...refusal(answer) };
}

/** Asks for a code. The API answers the same whether or not the address is on the list; so does this. */
export async function requestCode(token: string, email: string, visitor: string | null): Promise<{ ok: true } | ({ ok: false } & Refusal)> {
  const answer = await send(token, '/verify-email/', { method: 'POST', body: { email } }, visitor);
  return answer?.status === 202 ? { ok: true } : { ok: false, ...refusal(answer) };
}

export type CodeResult = { ok: true; pass: string; until: Date | null } | { ok: false; kind: 'wrong' } | ({ ok: false } & Refusal);

export async function verifyCode(token: string, email: string, code: string, visitor: string | null): Promise<CodeResult> {
  const answer = await send(token, '/verify-code/', { method: 'POST', body: { email, code } }, visitor);
  const data = answer?.body?.data as { pass?: unknown; expires_at?: unknown } | undefined;
  if (answer?.status === 200 && typeof data?.pass === 'string') {
    const until = typeof data.expires_at === 'string' ? new Date(data.expires_at) : null;
    return { ok: true, pass: data.pass, until: until && !Number.isNaN(until.getTime()) ? until : null };
  }
  // Wrong, used, old, too many tries, not on the list: one answer, as the API gives
  if (answer?.status === 400) return { ok: false, kind: 'wrong' };
  return { ok: false, ...refusal(answer) };
}

export type FeedbackResult = { ok: true; responseId: string | null } | { ok: false; kind: 'full' } | ({ ok: false } & Refusal);
export interface FeedbackInput {
  feedback: Verdict;
  comment?: string;
  /** A name an anonymous reviewer gives */
  name?: string;
  /** The id of this browser's own earlier response, to replace it */
  response_id?: string;
}

export async function sendFeedback(token: string, proof: Proof, input: FeedbackInput, visitor: string | null): Promise<FeedbackResult> {
  const answer = await send(token, '/feedback/', { method: 'POST', headers: proofHeaders(proof), body: input }, visitor);
  if (answer?.status === 201) {
    const id = (answer.body?.data as { response_id?: unknown } | undefined)?.response_id;
    return { ok: true, responseId: typeof id === 'string' && /^[a-z0-9]{20,40}$/.test(id) ? id : null };
  }
  if (answer?.status === 400) return { ok: false, kind: 'full' };
  return { ok: false, ...refusal(answer) };
}
