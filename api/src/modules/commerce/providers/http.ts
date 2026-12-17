/**
 * Shared plumbing for the payment provider clients (spec 057): fetch with a timeout, and one error type whose
 * message is safe to show a shopper. Provider detail goes to `detail` (for logs and the Admin connection test),
 * never secrets.
 */
export type FetchFn = typeof fetch;

export const PROVIDERS = ['stripe', 'paypal', 'shopify', 'amazon_pay'] as const;
export type Provider = (typeof PROVIDERS)[number];

export const SAFE_MESSAGE = 'The payment provider could not start the checkout. Please try again or choose another payment method.';

export class ProviderError extends Error {
  constructor(
    public readonly provider: Provider,
    public readonly detail: string,
    public readonly status: number | null = null,
    message = SAFE_MESSAGE
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface HttpResult<T = unknown> {
  status: number;
  ok: boolean;
  body: T;
  text: string;
}

export async function call<T = unknown>(
  provider: Provider,
  url: string,
  init: RequestInit,
  opts: { fetch?: FetchFn | undefined; timeoutMs?: number } = {}
): Promise<HttpResult<T>> {
  const f = opts.fetch ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  let res: Response;
  try {
    res = await f(url, { ...init, signal: controller.signal });
  } catch (e) {
    throw new ProviderError(provider, `request failed: ${(e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, ok: res.ok, body: body as T, text };
}

/** A short, secret-free description of a failed provider response. */
export function describe(result: HttpResult, pick: (body: Record<string, unknown>) => unknown): string {
  const b = (result.body && typeof result.body === 'object' ? result.body : {}) as Record<string, unknown>;
  const what = pick(b);
  return `HTTP ${result.status}${what ? `: ${redact(String(what)).slice(0, 300)}` : ''}`;
}

/** Remove anything that looks like a key or token from text bound for logs or the Admin UI. */
export function redact(text: string): string {
  return text
    .replace(/\b(sk|rk|pk|whsec)_[A-Za-z0-9_*]+/g, '[redacted]')
    .replace(/\b(shpat|shpss|shpca)_[A-Za-z0-9]+/g, '[redacted]')
    .replace(/-----BEGIN[\s\S]*?-----END[^-]*-----/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, 'Bearer [redacted]');
}

/** What every provider checkout needs: the re-quoted lines and where to send the shopper afterwards. */
export interface CheckoutInput {
  orderId: string;
  currency: string;
  subtotal: number;
  lines: Array<{ sku: string; title: string; variant_title: string; quantity: number; unit_price: number; image: string | null; shopify_variant_id: string | null }>;
  successUrl: string;
  cancelUrl: string;
  email?: string | undefined;
  locale?: string | undefined;
  storeName?: string | undefined;
}

export type Mode = 'test' | 'live';
