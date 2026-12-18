/** Cloudflare Turnstile server-side verification (spec 052). */
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstile({
  secret,
  token,
  ip,
  expectedHostname,
  expectedAction,
  fetchImpl = fetch,
}: {
  secret: string;
  token: string | undefined;
  ip?: string;
  /** When set, the hostname Cloudflare reports must match (L11). */
  expectedHostname?: string;
  /** When set, the action Cloudflare reports must match. */
  expectedAction?: string;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set('remoteip', ip);
  try {
    const res = await fetchImpl(VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return false;
    const json = (await res.json()) as { success?: boolean; hostname?: string; action?: string };
    if (json.success !== true) return false;
    if (expectedHostname && json.hostname && json.hostname !== expectedHostname) return false;
    if (expectedAction && json.action && json.action !== expectedAction) return false;
    return true;
  } catch {
    return false;
  }
}
