/**
 * Derive the visitor's IP for per-visitor API limits (forms, commerce).
 *
 * Contract: site servers send `X-Loomwork-Visitor-IP` (one IP) on visitor-facing API calls, derived from a
 * source the platform controls — not from a header the visitor can set. `CF-Connecting-IP` is used only when
 * `LOOMWORK_TRUST_CF_CONNECTING_IP=true`. Otherwise the right-most `X-Forwarded-For` entry after skipping
 * `LOOMWORK_TRUSTED_PROXY_HOPS - 1` entries (default hops: 1), or the framework's own client address.
 */
const IP = /^[0-9a-f:.]{3,45}$/i;

export interface VisitorIpEnv {
  LOOMWORK_TRUSTED_PROXY_HOPS?: string;
  LOOMWORK_TRUST_CF_CONNECTING_IP?: string;
}

export interface VisitorIpOptions {
  /** Header getter (lower-case names). */
  get: (name: string) => string | null | undefined;
  /** Framework client address (Next `x-forwarded-for` already appended; Astro `clientAddress`). */
  clientAddress?: string | null;
  env?: VisitorIpEnv;
}

function truthy(v: string | undefined): boolean {
  return ['true', '1', 'yes', 'on'].includes(String(v ?? '').trim().toLowerCase());
}

function hops(env: VisitorIpEnv | undefined): number {
  const n = Number(env?.LOOMWORK_TRUSTED_PROXY_HOPS ?? 1);
  return Number.isFinite(n) && n >= 1 ? Math.min(10, Math.floor(n)) : 1;
}

/** Pick the visitor IP from a comma-separated X-Forwarded-For list (right-most after skipping trusted hops − 1). */
export function fromForwardedFor(header: string | null | undefined, trustedHops = 1): string | null {
  if (!header) return null;
  const parts = header.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const skip = Math.max(0, trustedHops - 1);
  const index = parts.length - 1 - skip;
  const ip = parts[Math.max(0, index)] ?? parts[parts.length - 1]!;
  return IP.test(ip) ? ip : null;
}

/** The single visitor IP to send as `X-Loomwork-Visitor-IP`, or null when unknown. */
export function visitorIp(opts: VisitorIpOptions): string | null {
  const env = opts.env ?? {};
  if (truthy(env.LOOMWORK_TRUST_CF_CONNECTING_IP)) {
    const cf = (opts.get('cf-connecting-ip') ?? '').trim();
    if (cf && IP.test(cf)) return cf;
  }
  const fromXff = fromForwardedFor(opts.get('x-forwarded-for'), hops(env));
  if (fromXff) return fromXff;
  const client = (opts.clientAddress ?? '').trim();
  if (client && IP.test(client)) return client;
  const real = (opts.get('x-real-ip') ?? '').trim();
  if (real && IP.test(real)) return real;
  return null;
}

/**
 * Headers for forms and commerce API calls made on behalf of a visitor: `X-Loomwork-Visitor-IP` plus
 * `X-Forwarded-For` (for older API versions) and the user agent.
 */
export function visitorForwardHeaders(opts: VisitorIpOptions): Record<string, string> {
  const out: Record<string, string> = {};
  const ip = visitorIp(opts);
  if (ip) {
    out['X-Loomwork-Visitor-IP'] = ip;
    out['X-Forwarded-For'] = ip;
  }
  const ua = opts.get('user-agent');
  if (ua) out['User-Agent'] = out['X-Loomwork-Visitor-User-Agent'] = ua.slice(0, 500);
  return out;
}
