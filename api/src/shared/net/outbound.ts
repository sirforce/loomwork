/**
 * The one way the API makes a request to a URL a caller supplied (media from URL, webhook deliveries, the forms
 * pipeline webhook step).
 *
 * - http and https only.
 * - In production the destination must be a public address. The host name is resolved once, every resolved
 *   address is checked, and the connection is made to that checked address (so a second DNS answer cannot point
 *   it somewhere else). Addresses written as IPv4-mapped IPv6, or as decimal, octal or hex numbers, are judged
 *   by the address they mean.
 * - `OUTBOUND_ALLOWED_HOSTS` (comma-separated host names, `.suffix` patterns or CIDR ranges) exempts
 *   destinations from the private-address refusal, for sites the API reaches on a private network.
 * - Outside production (`NODE_ENV` is not `production`) private addresses are allowed.
 * - Redirects are not followed unless the caller asks, and then every hop is checked again.
 * - Every request has a timeout and a cap on the response size.
 */
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';
import { addressInCidrs, isInternalAddress, parseCidr, type Cidr } from './address.js';

export type OutboundErrorCode = 'BLOCKED' | 'TIMEOUT' | 'TOO_LARGE' | 'TOO_MANY_REDIRECTS' | 'INVALID_URL';

/** A request the guard refused or cut short. `message` is safe to show to the caller. */
export class OutboundRequestError extends Error {
  constructor(
    readonly code: OutboundErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'OutboundRequestError';
  }
}

export const isOutboundBlocked = (e: unknown): e is OutboundRequestError =>
  e instanceof OutboundRequestError && (e.code === 'BLOCKED' || e.code === 'INVALID_URL');

const BLOCKED_MESSAGE = 'Destination not allowed: the URL points to a private or internal network address';

export interface OutboundPolicy {
  /** Refuse private and internal addresses (production). */
  enforce: boolean;
  hosts: string[];
  suffixes: string[];
  cidrs: Cidr[];
}

/** Parse `OUTBOUND_ALLOWED_HOSTS`. Entries that are not a host name, `.suffix` or CIDR are ignored. */
export function parseAllowedHosts(raw: string | undefined): Pick<OutboundPolicy, 'hosts' | 'suffixes' | 'cidrs'> {
  const hosts: string[] = [];
  const suffixes: string[] = [];
  const cidrs: Cidr[] = [];
  for (const entry of (raw ?? '').split(',')) {
    const item = entry.trim().toLowerCase();
    if (!item) continue;
    const cidr = parseCidr(item);
    if (cidr) cidrs.push(cidr);
    else if (item.startsWith('.') && item.length > 1) suffixes.push(item);
    else if (/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(item)) hosts.push(item);
  }
  return { hosts, suffixes, cidrs };
}

let cachedPolicy: { key: string; policy: OutboundPolicy } | null = null;

/** The policy from `NODE_ENV` and `OUTBOUND_ALLOWED_HOSTS`. */
export function outboundPolicy(env: Record<string, string | undefined> = process.env): OutboundPolicy {
  const key = `${env.NODE_ENV}\n${env.OUTBOUND_ALLOWED_HOSTS ?? ''}`;
  if (cachedPolicy?.key !== key) {
    cachedPolicy = { key, policy: { enforce: env.NODE_ENV === 'production', ...parseAllowedHosts(env.OUTBOUND_ALLOWED_HOSTS) } };
  }
  return cachedPolicy.policy;
}

const bareHost = (hostname: string) => hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();

function hostAllowed(host: string, policy: OutboundPolicy): boolean {
  return policy.hosts.includes(host) || policy.suffixes.some((s) => host.endsWith(s));
}

function addressRefused(address: string, policy: OutboundPolicy): boolean {
  return policy.enforce && isInternalAddress(address) && !addressInCidrs(address, policy.cidrs);
}

interface CheckedUrl {
  url: URL;
  host: string;
  /** The host is exempt (allow list), so resolved addresses are not checked. */
  exempt: boolean;
}

/**
 * Checks that need no network: the scheme, and the address when the host is an IP literal. Throws
 * `OutboundRequestError`. The URL parser has already turned `2130706433`, `0x7f.1` and `017700000001` into
 * dotted IPv4, so those are judged like `127.0.0.1`.
 */
export function checkOutboundUrl(input: string, policy: OutboundPolicy = outboundPolicy()): CheckedUrl {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new OutboundRequestError('INVALID_URL', 'Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new OutboundRequestError('INVALID_URL', 'Only http and https URLs are allowed');
  }
  const host = bareHost(url.hostname);
  if (!host) throw new OutboundRequestError('INVALID_URL', 'Invalid URL');
  const exempt = !policy.enforce || hostAllowed(host, policy);
  if (!exempt) {
    if (isIP(host) ? addressRefused(host, policy) : host === 'localhost' || host.endsWith('.localhost')) {
      throw new OutboundRequestError('BLOCKED', BLOCKED_MESSAGE);
    }
  }
  return { url, host, exempt };
}

export type Resolver = (hostname: string, family: number) => Promise<Array<{ address: string; family: number }>>;

const systemResolver: Resolver = (hostname, family) => dnsLookup(hostname, { all: true, family });

/**
 * For validating a URL when it is saved (webhook create and update): the checks of `checkOutboundUrl`, plus, in
 * production, the addresses the host resolves to right now. A host that does not resolve passes; the request
 * itself is checked again when it is made.
 */
export async function assertOutboundUrlAllowed(
  input: string,
  options: { policy?: OutboundPolicy; resolver?: Resolver } = {}
): Promise<void> {
  const policy = options.policy ?? outboundPolicy();
  const { host, exempt } = checkOutboundUrl(input, policy);
  if (exempt || isIP(host)) return;
  let addresses: Array<{ address: string }>;
  try {
    addresses = await (options.resolver ?? systemResolver)(host, 0);
  } catch {
    return;
  }
  if (addresses.some((a) => addressRefused(a.address, policy))) {
    throw new OutboundRequestError('BLOCKED', BLOCKED_MESSAGE);
  }
}

export interface OutboundRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  /** For the whole request: DNS, connect, headers and body. Default 15 s. */
  timeoutMs?: number;
  /** Default 1 MB. */
  maxResponseBytes?: number;
  /** What to do with a larger response: fail (default), or keep the first `maxResponseBytes` and stop reading. */
  onOversize?: 'error' | 'truncate';
  /** Redirects to follow (GET and HEAD only), each hop checked like the first URL. Default 0: return the 3xx. */
  maxRedirects?: number;
  policy?: OutboundPolicy;
  /** Tests: replace DNS. */
  resolver?: Resolver;
  /**
   * Used instead of the pinned connection when the policy is not enforcing (outside production), where there is
   * no address check to pin. Defaults to the global `fetch`, which tests replace.
   */
  fetch?: typeof fetch;
}

export interface OutboundResponse {
  status: number;
  /** Lower-case header names. */
  headers: Record<string, string>;
  body: Buffer;
  truncated: boolean;
  /** The URL that answered (after redirects). */
  url: string;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 1024 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

interface Resolved {
  method: string;
  headers: Record<string, string>;
  body: string | Buffer | undefined;
  maxBytes: number;
  truncate: boolean;
  deadline: number;
  policy: OutboundPolicy;
  resolver: Resolver;
  fetch: typeof fetch | undefined;
}

const tooLarge = () => new OutboundRequestError('TOO_LARGE', 'The response is larger than the allowed size');
const timedOut = () => new OutboundRequestError('TIMEOUT', 'Connection timeout');

/** DNS for one connection: resolve once, refuse internal addresses, hand the checked addresses to the socket. */
function guardedLookup(exempt: boolean, policy: OutboundPolicy, resolver: Resolver): LookupFunction {
  return (hostname, options, callback) => {
    const family = typeof options.family === 'number' ? options.family : options.family === 'IPv6' ? 6 : options.family === 'IPv4' ? 4 : 0;
    resolver(hostname, family).then(
      (addresses) => {
        if (addresses.length === 0) {
          callback(Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' }), '', 0);
          return;
        }
        if (!exempt && addresses.some((a) => addressRefused(a.address, policy))) {
          callback(new OutboundRequestError('BLOCKED', BLOCKED_MESSAGE) as NodeJS.ErrnoException, '', 0);
          return;
        }
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0]!.address, addresses[0]!.family);
      },
      (err: NodeJS.ErrnoException) => callback(err, '', 0)
    );
  };
}

/** One hop over node:http(s), connected to the address the guard checked. */
function pinnedHop(target: CheckedUrl, r: Resolved): Promise<OutboundResponse> {
  return new Promise((resolve, reject) => {
    const remaining = r.deadline - Date.now();
    if (remaining <= 0) {
      reject(timedOut());
      return;
    }
    const transport = target.url.protocol === 'https:' ? https : http;
    let settled = false;
    const req = transport.request(target.url, {
      method: r.method,
      headers: r.headers,
      // A new connection per request: no pooled socket made under another policy or for another caller
      agent: false,
      lookup: guardedLookup(target.exempt, r.policy, r.resolver),
    });
    const timer = setTimeout(() => finish(timedOut()), remaining);
    const finish = (error: Error | null, response?: OutboundResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.destroy();
      if (error) reject(error);
      else resolve(response!);
    };
    req.on('error', (err) => finish(err));
    req.on('response', (res) => {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) {
        if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(', ') : v;
      }
      const done = (body: Buffer, truncated: boolean) =>
        finish(null, { status: res.statusCode ?? 0, headers, body, truncated, url: target.url.toString() });
      const declared = Number(headers['content-length']);
      if (!r.truncate && Number.isFinite(declared) && declared > r.maxBytes) {
        finish(tooLarge());
        return;
      }
      if (r.maxBytes === 0) {
        done(Buffer.alloc(0), true);
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        if (size + chunk.length > r.maxBytes) {
          if (!r.truncate) {
            finish(tooLarge());
            return;
          }
          chunks.push(chunk.subarray(0, r.maxBytes - size));
          done(Buffer.concat(chunks), true);
          return;
        }
        size += chunk.length;
        chunks.push(chunk);
      });
      res.on('end', () => done(Buffer.concat(chunks), false));
      res.on('error', (err) => finish(err));
    });
    req.end(r.body);
  });
}

/** One hop over `fetch`, for when no address check applies (outside production). Same limits. */
async function fetchHop(target: CheckedUrl, input: string, r: Resolved): Promise<OutboundResponse> {
  const remaining = r.deadline - Date.now();
  if (remaining <= 0) throw timedOut();
  const doFetch = r.fetch ?? globalThis.fetch;
  let res: Response;
  try {
    res = await doFetch(input, {
      method: r.method,
      headers: r.headers,
      ...(r.body !== undefined && { body: r.body }),
      redirect: 'manual',
      signal: AbortSignal.timeout(remaining),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw timedOut();
    throw err;
  }
  const headers: Record<string, string> = {};
  res.headers?.forEach?.((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  const result = (body: Buffer, truncated: boolean): OutboundResponse => ({
    status: res.status,
    headers,
    body,
    truncated,
    url: target.url.toString(),
  });
  const declared = Number(headers['content-length']);
  if (!r.truncate && Number.isFinite(declared) && declared > r.maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (r.maxBytes === 0) {
    await res.body?.cancel?.().catch(() => {});
    return result(Buffer.alloc(0), true);
  }
  try {
    if (res.body?.getReader) {
      const reader = res.body.getReader();
      const chunks: Buffer[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return result(Buffer.concat(chunks), false);
        if (size + value.length > r.maxBytes) {
          await reader.cancel().catch(() => {});
          if (!r.truncate) throw tooLarge();
          chunks.push(Buffer.from(value.subarray(0, r.maxBytes - size)));
          return result(Buffer.concat(chunks), true);
        }
        size += value.length;
        chunks.push(Buffer.from(value));
      }
    }
    // A stand-in without a stream (tests)
    const whole = typeof res.arrayBuffer === 'function' ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0);
    if (whole.length <= r.maxBytes) return result(whole, false);
    if (!r.truncate) throw tooLarge();
    return result(whole.subarray(0, r.maxBytes), true);
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw timedOut();
    throw err;
  }
}

/**
 * Make a request to a caller-supplied URL. Throws `OutboundRequestError` when the destination is refused, the
 * request times out or the response is too large; network failures throw the underlying error.
 */
export async function outboundRequest(input: string, options: OutboundRequestOptions = {}): Promise<OutboundResponse> {
  const method = (options.method ?? 'GET').toUpperCase();
  const maxRedirects = options.maxRedirects ?? 0;
  if (maxRedirects > 0 && method !== 'GET' && method !== 'HEAD') {
    throw new Error('outboundRequest follows redirects for GET and HEAD only');
  }
  const r: Resolved = {
    method,
    headers: options.headers ?? {},
    body: options.body,
    maxBytes: options.maxResponseBytes ?? DEFAULT_MAX_BYTES,
    truncate: options.onOversize === 'truncate',
    deadline: Date.now() + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    policy: options.policy ?? outboundPolicy(),
    resolver: options.resolver ?? systemResolver,
    fetch: options.fetch,
  };

  let current = input;
  for (let hop = 0; ; hop++) {
    const target = checkOutboundUrl(current, r.policy);
    const res = r.policy.enforce ? await pinnedHop(target, r) : await fetchHop(target, current, r);
    const location = res.headers.location;
    if (maxRedirects === 0 || !REDIRECT_STATUSES.has(res.status) || !location) return res;
    if (hop >= maxRedirects) throw new OutboundRequestError('TOO_MANY_REDIRECTS', 'Too many redirects');
    try {
      current = new URL(location, target.url).toString();
    } catch {
      throw new OutboundRequestError('INVALID_URL', 'Invalid redirect URL');
    }
  }
}
