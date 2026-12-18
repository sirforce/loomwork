import { verifyWebhook } from '../../shared/loomwork/security';

/**
 * Webhook endpoint: point a Loomwork webhook at https://your-site/api/revalidate
 * with a secret, subscribed to page.*, post.* and collection_item.* events.
 *
 * Verifies the HMAC signature on the raw body, drops the in-memory content cache
 * and Nitro's route cache, and returns the paths it affects so a CDN purge can
 * follow (see README).
 */
/** Cap webhook bodies so an unauthenticated caller cannot force the server to buffer an unbounded payload. */
const BODY_LIMIT = 100_000;

export default defineEventHandler(async (event) => {
  const body = (await readRawBody(event, 'utf8')) ?? '';
  if (body.length > BODY_LIMIT) throw createError({ statusCode: 413, statusMessage: 'Payload too large' });
  const ok = await verifyWebhook(
    body,
    { timestamp: getHeader(event, 'x-cms-timestamp'), signature: getHeader(event, 'x-cms-signature') },
    loomworkSettings().webhookSecret
  );
  if (!ok) throw createError({ statusCode: 401, statusMessage: 'Invalid signature' });

  let payload: { event?: string; data?: Record<string, unknown> } = {};
  try {
    payload = JSON.parse(body);
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON' });
  }
  const loomwork = useLoomwork();
  const paths = await loomwork.pathsForEvent(String(payload.event ?? ''), payload.data ?? {});
  loomwork.purge();
  await useStorage('cache').clear().catch(() => {});
  return { revalidated: true, event: payload.event ?? null, paths };
});
