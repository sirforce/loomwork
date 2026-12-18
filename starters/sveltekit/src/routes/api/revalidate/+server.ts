/**
 * Webhook endpoint: point a Loomwork webhook at https://your-site/api/revalidate
 * with a secret, subscribed to page.*, post.* and collection_item.* events.
 *
 * Verifies the HMAC signature on the raw body, drops the in-memory content
 * cache, and returns the paths it affects so a CDN purge can follow (see README).
 */
import { error, json } from '@sveltejs/kit';
import { loomwork, settings } from '#lib/server/loomwork';
import { verifyWebhook } from '#lib/loomwork/security';

const BODY_LIMIT = 100_000;

export const POST = async ({ request }) => {
  const body = await request.text();
  if (body.length > BODY_LIMIT) error(413, 'Payload too large');
  const ok = await verifyWebhook(
    body,
    { timestamp: request.headers.get('x-cms-timestamp'), signature: request.headers.get('x-cms-signature') },
    settings().webhookSecret
  );
  if (!ok) error(401, 'Invalid signature');
  let payload: { event?: string; data?: Record<string, unknown> };
  try {
    payload = JSON.parse(body);
  } catch {
    error(400, 'Invalid JSON');
  }
  const paths = await loomwork().pathsForEvent(String(payload.event ?? ''), payload.data ?? {});
  loomwork().purge();
  return json({ revalidated: true, event: payload.event ?? null, paths }, { headers: { 'cache-control': 'private, no-store' } });
};
