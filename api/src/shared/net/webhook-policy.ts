/**
 * Where a tenant's webhooks may go (outgoing content webhooks and the form pipeline's webhook step). These
 * rules come on top of the outbound guard, which blocks private and internal addresses.
 *
 * - In production the URL must be https. Plain http is accepted only for a host the operator has exempted in
 *   `OUTBOUND_ALLOWED_HOSTS` (a site reached over a private network).
 * - `WEBHOOK_ALLOWED_HOSTS` (comma-separated host names and `.suffix` patterns), when set, is the complete list of
 *   hosts webhooks may call. A write key can register a webhook and read its delivery history, so without the
 *   list the API will call any public address a key holder names, from the API's own network address.
 * - Delivery history says what the receiver answered, never how a connection failed: "refused", "timed out" and
 *   "no such host" would let a key holder map hosts and ports from the API's network position.
 */
import { OutboundRequestError, parseAllowedHosts } from './outbound.js';

type Env = Record<string, string | undefined>;

const matches = (host: string, list: { hosts: string[]; suffixes: string[] }) =>
  list.hosts.includes(host) || list.suffixes.some((s) => host.endsWith(s));

/** Throws `OutboundRequestError` (`INVALID_URL` or `BLOCKED`) when a webhook may not call this URL. */
export function checkWebhookDestination(input: string, env: Env = process.env): void {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new OutboundRequestError('INVALID_URL', 'Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new OutboundRequestError('INVALID_URL', 'Only http and https URLs are allowed');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) throw new OutboundRequestError('INVALID_URL', 'Invalid URL');

  const allowed = parseAllowedHosts(env.WEBHOOK_ALLOWED_HOSTS);
  if ((allowed.hosts.length || allowed.suffixes.length) && !matches(host, allowed)) {
    throw new OutboundRequestError('BLOCKED', 'Destination not allowed');
  }
  if (env.NODE_ENV === 'production' && url.protocol !== 'https:' && !matches(host, parseAllowedHosts(env.OUTBOUND_ALLOWED_HOSTS))) {
    throw new OutboundRequestError('INVALID_URL', 'Webhook URLs must use https');
  }
}

/** What delivery history records for a failed delivery. */
export function deliveryFailureText(err: unknown): string {
  if (err instanceof OutboundRequestError && (err.code === 'BLOCKED' || err.code === 'INVALID_URL')) return 'Destination not allowed';
  if (err instanceof Error && !(err instanceof OutboundRequestError) && /^(Client|Server) error: \d{3}$/.test(err.message)) return err.message;
  return 'No response';
}
