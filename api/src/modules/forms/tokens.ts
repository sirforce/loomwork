/**
 * Signed tokens for public forms (spec 053).
 *  - started token: `<issued ms>.<HMAC-SHA256(form id + issued)>`, issued when a site loads a form and sent back on
 *    submit, so the server can tell how long the respondent took (minimum-time spam check).
 *  - resume token: random, returned once for save and continue; only its SHA-256 hash is stored.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const DEV_SECRET = 'loomwork-forms-development-secret';

export function formsTokenSecret(env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): string {
  return env.FORMS_TOKEN_SECRET || env.JWT_SECRET || DEV_SECRET;
}

const sign = (formId: string, issued: number, secret: string) =>
  createHmac('sha256', secret).update(`${formId}.${issued}`).digest('base64url');

export function signStartedToken(formId: string, issuedAt: number, secret = formsTokenSecret()): string {
  return `${issuedAt}.${sign(formId, issuedAt, secret)}`;
}

/** The issue time (ms) of a valid token for this form, or null. */
export function verifyStartedToken(token: string | undefined | null, formId: string, secret = formsTokenSecret()): number | null {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  const m = /^(\d{1,15})\.([A-Za-z0-9_-]+)$/.exec(token);
  if (!m) return null;
  const issued = Number(m[1]);
  const expected = Buffer.from(sign(formId, issued, secret));
  const given = Buffer.from(m[2]!);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return issued;
}

export const newResumeToken = () => randomBytes(24).toString('base64url');
export const hashResumeToken = (token: string) => createHash('sha256').update(token).digest('hex');
