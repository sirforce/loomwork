/**
 * The visitor's IP for per-visitor limits on forms and commerce (contract: "Visitor IP for per-visitor limits").
 * Derived from a source the platform controls, never from a header the visitor can set:
 *
 *  - Prefer the framework's own client-address API (`connection` / `getClientAddress`) when it is a public
 *    address. A private or loopback connection address is a proxy or the platform's gateway, not the visitor.
 *  - Else the right-most `X-Forwarded-For` entry after skipping `LOOMWORK_TRUSTED_PROXY_HOPS - 1` entries
 *    (site env, integer, default `1`).
 *  - Else the connection address, whatever it is (local development without a proxy).
 *  - `CF-Connecting-IP` only when `LOOMWORK_TRUST_CF_CONNECTING_IP=true` (site env, default off).
 *
 * The site server sends the result as `X-Loomwork-Visitor-IP` (one IP) and keeps sending `X-Forwarded-For` for
 * older API versions.
 */
const IP = /^[0-9a-f:.]{3,45}$/i;

export interface VisitorIpEnv {
  LOOMWORK_TRUSTED_PROXY_HOPS?: string;
  LOOMWORK_TRUST_CF_CONNECTING_IP?: string;
}

export interface VisitorIpInput {
  /** Platform connection address (Nuxt `getRequestIP`, SvelteKit `event.getClientAddress`). */
  connection?: string | null;
  /** Raw `X-Forwarded-For` header (may be a list). */
  xForwardedFor?: string | null;
  /** Cloudflare's connecting IP; used only when trusted. */
  cfConnectingIp?: string | null;
  env?: VisitorIpEnv;
}

function parseHops(raw: string | undefined): number {
  const n = Number.parseInt(String(raw ?? '1'), 10);
  return Number.isFinite(n) && n >= 1 && n <= 20 ? n : 1;
}

/** Loopback, private, link-local and shared (carrier-grade NAT) addresses: where a proxy or gateway connects from. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(v);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254);
  }
  return v === '::1' || /^f[cd][0-9a-f]{2}:/.test(v) || /^fe[89ab][0-9a-f]:/.test(v);
}

function clean(ip: string | null | undefined): string | null {
  const v = ip?.trim().replace(/^\[(.*)\]$/, '$1') ?? '';
  return v && IP.test(v) ? v : null;
}

/**
 * One visitor IP, or null when none can be trusted. Prefer `connection`; then optionally CF; then the right-most
 * XFF entry that is not one of the last `hops - 1` proxy-appended values.
 */
export function visitorIp(input: VisitorIpInput): string | null {
  const fromConnection = clean(input.connection);
  if (fromConnection && !isPrivateAddress(fromConnection)) return fromConnection;

  const env = input.env ?? {};
  if (/^(1|true|yes|on)$/i.test(env.LOOMWORK_TRUST_CF_CONNECTING_IP?.trim() ?? '')) {
    const cf = clean(input.cfConnectingIp);
    if (cf) return cf;
  }

  const parts = String(input.xForwardedFor ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return fromConnection;
  const hops = parseHops(env.LOOMWORK_TRUSTED_PROXY_HOPS);
  // Right-most hop is the one the nearest proxy added; skip `hops - 1` entries from the right, then take that one.
  const index = Math.max(0, parts.length - hops);
  return clean(parts[index] ?? null) ?? fromConnection;
}

/** Headers the site server attaches when calling the API on a visitor's behalf. */
export function visitorForwardHeaders(
  ip: string | null | undefined,
  userAgent: string | null | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  const cleanIp = clean(ip);
  if (cleanIp) {
    out['X-Loomwork-Visitor-IP'] = cleanIp;
    out['X-Forwarded-For'] = cleanIp;
  }
  const ua = userAgent?.trim();
  if (ua) out['User-Agent'] = ua.slice(0, 500);
  return out;
}
