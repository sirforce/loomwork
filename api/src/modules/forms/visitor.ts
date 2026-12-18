/**
 * Visitor identity for public form and commerce endpoints.
 *
 * Sites submit server-to-server with a server-held key and send the visitor's address in
 * `X-Loomwork-Visitor-IP` (one IP). Older callers still send `X-Forwarded-For`; that remains the
 * fallback. The header is only honoured when the request carries an API key (as today).
 *
 * Per-visitor limits keep the existing numbers. A second, larger bucket is keyed on the form (or
 * commerce action) and the API key only, so rotating the visitor IP cannot produce unlimited
 * traffic.
 */
import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';
import { extractToken } from '../../shared/auth/token.js';
import { ApiError } from '../../shared/errors/api-error.js';

export const VISITOR_IP_HEADER = 'x-loomwork-visitor-ip';
export const VISITOR_USER_AGENT_HEADER = 'x-loomwork-visitor-user-agent';

/** Per-visitor: 5 form submissions / 10 minutes (unchanged). */
export const FORMS_VISITOR_LIMIT = { max: 5, timeWindow: 10 * 60 * 1000 };
/** Per form + key: 60 submissions / 10 minutes (spoof-resistant ceiling). */
export const FORMS_SHARED_LIMIT = { max: 60, timeWindow: 10 * 60 * 1000 };
export const EVENTS_VISITOR_LIMIT = { max: 120, timeWindow: 10 * 60 * 1000 };
export const EVENTS_SHARED_LIMIT = { max: 600, timeWindow: 10 * 60 * 1000 };
export const DRAFTS_VISITOR_LIMIT = { max: 30, timeWindow: 10 * 60 * 1000 };
export const DRAFTS_SHARED_LIMIT = { max: 120, timeWindow: 10 * 60 * 1000 };
export const UPLOADS_VISITOR_LIMIT = { max: 20, timeWindow: 10 * 60 * 1000 };
export const UPLOADS_SHARED_LIMIT = { max: 80, timeWindow: 10 * 60 * 1000 };

/** Commerce per-visitor (unchanged) and shared ceilings. */
export const CHECKOUT_VISITOR_LIMIT = { max: 10, timeWindow: 10 * 60 * 1000 };
export const CHECKOUT_SHARED_LIMIT = { max: 120, timeWindow: 10 * 60 * 1000 };
export const QUOTE_VISITOR_LIMIT = { max: 300, timeWindow: 10 * 60 * 1000 };
export const QUOTE_SHARED_LIMIT = { max: 1200, timeWindow: 10 * 60 * 1000 };
export const STATUS_VISITOR_LIMIT = { max: 120, timeWindow: 10 * 60 * 1000 };
export const STATUS_SHARED_LIMIT = { max: 600, timeWindow: 10 * 60 * 1000 };

/** The raw key material used for auth (header preferred, then query), for rate-limit bucketing. */
export function authKeyMaterial(req: FastifyRequest): string {
  const q = req.query as Record<string, unknown> | undefined;
  return extractToken(req.headers.authorization, q?.auth_token as string | undefined) ?? '';
}

function singleIp(value: string | undefined): string | null {
  if (!value) return null;
  const candidate = value.trim().replace(/^\[(.*)\]$/, '$1');
  return candidate && isIP(candidate) ? candidate : null;
}

/**
 * The visitor's IP for public endpoints. Prefer `X-Loomwork-Visitor-IP` (one IP) when a key is
 * present; else the left-most valid IP in `X-Forwarded-For`; else `request.ip`.
 */
export function clientIp(req: FastifyRequest): string {
  if (!authKeyMaterial(req)) return req.ip;
  const dedicated = req.headers[VISITOR_IP_HEADER];
  const fromDedicated = singleIp(Array.isArray(dedicated) ? dedicated[0] : dedicated);
  if (fromDedicated) return fromDedicated;
  const header = req.headers['x-forwarded-for'];
  const value = Array.isArray(header) ? header.join(',') : header;
  if (!value) return req.ip;
  for (const part of value.split(',')) {
    const candidate = singleIp(part);
    if (candidate) return candidate;
  }
  return req.ip;
}

/** The visitor's browser for stored submissions (sites pass it in X-Loomwork-Visitor-User-Agent). */
export function clientUserAgent(req: FastifyRequest): string | undefined {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  const forwarded = authKeyMaterial(req) ? one(req.headers[VISITOR_USER_AGENT_HEADER]) : undefined;
  return (forwarded ?? one(req.headers['user-agent']))?.slice(0, 500);
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

function touch(key: string, max: number, windowMs: number, now: number): { ok: boolean; retryAfter: number } {
  const cur = buckets.get(key);
  if (!cur || cur.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  if (cur.count >= max) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
  }
  cur.count += 1;
  return { ok: true, retryAfter: 0 };
}

/** Periodically drop expired buckets so the map cannot grow without bound. */
let lastSweep = 0;
function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}

export interface DualLimit {
  visitorMax: number;
  sharedMax: number;
  timeWindow: number;
}

function release(key: string): void {
  const cur = buckets.get(key);
  if (!cur) return;
  cur.count = Math.max(0, cur.count - 1);
  if (cur.count === 0) buckets.delete(key);
}

export interface LimitTicket {
  /** Call when the request is rejected before any useful work (422 validation, 403 Turnstile). */
  refund: () => void;
}

/**
 * Check (and count) both the per-visitor and the shared (form/key) buckets. Throws 429 when either
 * is exhausted. `scope` should include the form key or commerce action so forms do not share a pot.
 * Returns a ticket whose `refund()` undoes the count so a flood of invalid bodies cannot lock others out.
 */
export function assertVisitorLimits(req: FastifyRequest, scope: string, limit: DualLimit): LimitTicket {
  const now = Date.now();
  sweep(now);
  const keyTail = authKeyMaterial(req).slice(-16) || 'anon';
  const visitorKey = `v:${scope}:${clientIp(req)}:${keyTail}`;
  const sharedKey = `s:${scope}:${keyTail}`;
  const visitor = touch(visitorKey, limit.visitorMax, limit.timeWindow, now);
  if (!visitor.ok) throw ApiError.rateLimited(visitor.retryAfter);
  const shared = touch(sharedKey, limit.sharedMax, limit.timeWindow, now);
  if (!shared.ok) {
    release(visitorKey);
    throw ApiError.rateLimited(shared.retryAfter);
  }
  let spent = true;
  return {
    // Only the shared (form/key) count is undone: a flood of invalid bodies from one
    // visitor must not lock everyone else out, but that visitor still spends their own budget.
    refund: () => {
      if (!spent) return;
      spent = false;
      release(sharedKey);
    },
  };
}

/** True when the error is an early rejection that should not consume the visitor/form budget. */
export function shouldRefundLimit(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { statusCode?: number; status?: number }).statusCode ?? (err as { status?: number }).status;
  return status === 422 || status === 403;
}

/** Test helper: clear every bucket (so unit/DB tests do not leak limits across cases). */
export function resetVisitorLimits(): void {
  buckets.clear();
  lastSweep = 0;
}

/** Test helper: how many hits are currently counted for a key prefix (approximate). */
export function visitorBucketCount(): number {
  return buckets.size;
}
