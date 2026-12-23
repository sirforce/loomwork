/**
 * Visitor identity for public form and commerce endpoints.
 *
 * Sites submit server-to-server with a server-held key and send the visitor's address in
 * `X-Loomwork-Visitor-IP` (one IP). The header is honoured only when the request carries an API key, and, when
 * `VISITOR_IP_TRUSTED_PROXIES` is set, only from the callers listed there (the site servers). Every other caller
 * is its own visitor: the address is `request.ip`, which follows `TRUST_PROXY`. A caller-supplied
 * `X-Forwarded-For` is never read here.
 *
 * Per-visitor limits keep the existing numbers. A second, larger bucket is keyed on the form (or commerce
 * action) and the API key only, so rotating the visitor IP cannot produce unlimited traffic. Counts are kept in
 * the shared rate store (Redis in production), so replicas share them.
 */
import { BlockList, isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';
import { extractToken } from '../../shared/auth/token.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { memoryBucketCount, rateStore, resetRateStore } from '../../shared/rate-limit/store.js';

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

const PRIVATE_RANGES: Array<[string, number, 'ipv4' | 'ipv6']> = [
  ['127.0.0.0', 8, 'ipv4'],
  ['10.0.0.0', 8, 'ipv4'],
  ['172.16.0.0', 12, 'ipv4'],
  ['192.168.0.0', 16, 'ipv4'],
  ['100.64.0.0', 10, 'ipv4'],
  ['::1', 128, 'ipv6'],
  ['fc00::', 7, 'ipv6'],
];

/**
 * Parse `VISITOR_IP_TRUSTED_PROXIES`: comma-separated addresses, CIDR ranges, or the word `private` (loopback and
 * the private ranges, for site servers that reach the API over a private network). Null when unset: any caller
 * with a key may name the visitor. Entries that are not an address or range are ignored.
 */
export function parseTrustedProxies(raw: string | undefined): BlockList | null {
  const entries = (raw ?? '').split(',').map((e) => e.trim()).filter(Boolean);
  if (!entries.length) return null;
  const list = new BlockList();
  for (const entry of entries) {
    if (entry.toLowerCase() === 'private') {
      for (const [net, prefix, family] of PRIVATE_RANGES) list.addSubnet(net, prefix, family);
      continue;
    }
    const [addr, bits] = entry.split('/');
    const family = isIP(addr ?? '');
    if (!family) continue;
    const type = family === 6 ? 'ipv6' : 'ipv4';
    if (bits === undefined) list.addAddress(addr!, type);
    else if (/^\d+$/.test(bits) && Number(bits) <= (family === 6 ? 128 : 32)) list.addSubnet(addr!, Number(bits), type);
  }
  return list;
}

let trusted: { raw: string | undefined; list: BlockList | null } | undefined;

/** May this caller name the visitor's address? */
function callerMayNameVisitor(req: FastifyRequest): boolean {
  const raw = process.env.VISITOR_IP_TRUSTED_PROXIES;
  if (!trusted || trusted.raw !== raw) trusted = { raw, list: parseTrustedProxies(raw) };
  if (!trusted.list) return true;
  // IPv4-mapped IPv6 (::ffff:10.0.0.5) is checked as the IPv4 address it carries
  const ip = req.ip.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
  const family = isIP(ip);
  return family !== 0 && trusted.list.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * The visitor's IP for public endpoints: `X-Loomwork-Visitor-IP` (one IP) from a caller that has a key and may
 * name the visitor; otherwise `request.ip`.
 */
export function clientIp(req: FastifyRequest): string {
  if (!authKeyMaterial(req) || !callerMayNameVisitor(req)) return req.ip;
  const dedicated = req.headers[VISITOR_IP_HEADER];
  return singleIp(Array.isArray(dedicated) ? dedicated[0] : dedicated) ?? req.ip;
}

/** The visitor's browser for stored submissions (sites pass it in X-Loomwork-Visitor-User-Agent). */
export function clientUserAgent(req: FastifyRequest): string | undefined {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  const forwarded = authKeyMaterial(req) && callerMayNameVisitor(req) ? one(req.headers[VISITOR_USER_AGENT_HEADER]) : undefined;
  return (forwarded ?? one(req.headers['user-agent']))?.slice(0, 500);
}

export interface DualLimit {
  visitorMax: number;
  sharedMax: number;
  timeWindow: number;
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
export async function assertVisitorLimits(req: FastifyRequest, scope: string, limit: DualLimit): Promise<LimitTicket> {
  const store = rateStore();
  const keyTail = authKeyMaterial(req).slice(-16) || 'anon';
  const visitorKey = `v:${scope}:${clientIp(req)}:${keyTail}`;
  const sharedKey = `s:${scope}:${keyTail}`;
  const visitor = await store.hit(visitorKey, limit.visitorMax, limit.timeWindow);
  if (!visitor.ok) throw ApiError.rateLimited(visitor.retryAfter);
  const shared = await store.hit(sharedKey, limit.sharedMax, limit.timeWindow);
  if (!shared.ok) {
    await store.release(visitorKey);
    throw ApiError.rateLimited(shared.retryAfter);
  }
  let spent = true;
  return {
    // Only the shared (form/key) count is undone: a flood of invalid bodies from one
    // visitor must not lock everyone else out, but that visitor still spends their own budget.
    refund: () => {
      if (!spent) return;
      spent = false;
      void store.release(sharedKey);
    },
  };
}

/** True when the error is an early rejection that should not consume the visitor/form budget. */
export function shouldRefundLimit(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { statusCode?: number; status?: number }).statusCode ?? (err as { status?: number }).status;
  // (503 STORAGE_UNAVAILABLE, spec 081: storage could not be asked about a file. Not the visitor's doing.)
  return status === 422 || status === 403 || (status === 503 && (err as { code?: string }).code === 'STORAGE_UNAVAILABLE');
}

/** Test helper: clear every bucket (so unit/DB tests do not leak limits across cases). */
export function resetVisitorLimits(): void {
  resetRateStore();
}

/** Test helper: how many buckets are currently counted in memory. */
export function visitorBucketCount(): number {
  return memoryBucketCount();
}
