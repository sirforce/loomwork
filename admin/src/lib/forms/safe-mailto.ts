/**
 * Build a mailto: href that cannot inject extra headers (bcc, cc, subject) through the address.
 * Only a plain email address becomes a link; anything else is shown as text.
 */
const PLAIN_EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function plainEmailAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 320) return null;
  if (/[\s<>()[\]\\,;:\n\r]/.test(trimmed)) return null;
  if (trimmed.includes('?') || trimmed.includes('&') || trimmed.includes('#')) return null;
  if (!PLAIN_EMAIL.test(trimmed)) return null;
  return trimmed;
}

/** A mailto: URL for a plain address, or null when the value must not be linked. */
export function safeMailtoHref(value: unknown): string | null {
  const email = plainEmailAddress(value);
  return email ? `mailto:${encodeURI(email)}` : null;
}
