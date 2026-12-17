import type { APIRoute } from 'astro';
import { LOOMWORK_BUILD_HOOK_URL, LOOMWORK_WEBHOOK_SECRET } from 'astro:env/server';
import { clearCache, getIndex } from '@/lib/cms';
import { affectedPaths, verifyWebhook, type WebhookPayload } from '@/lib/loomwork/site';

/**
 * Loomwork webhook (server mode). Verifies the HMAC signature on the raw body, clears the
 * in-memory content cache so the next request renders fresh content, and, when
 * LOOMWORK_BUILD_HOOK_URL is set, triggers a static rebuild on your host: a signed
 * alternative to pointing the webhook straight at an unauthenticated build hook.
 */
export const POST: APIRoute = async ({ request }) => {
  const body = await request.text();
  if (!verifyWebhook(body, request.headers, LOOMWORK_WEBHOOK_SECRET)) {
    return Response.json({ ok: false, error: 'Invalid signature' }, { status: 401 });
  }
  let payload: WebhookPayload;
  try {
    payload = JSON.parse(body) as WebhookPayload;
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400 });
  }
  const paths = affectedPaths(await getIndex().catch(() => null as never), payload);
  clearCache();
  let rebuild: number | null = null;
  if (LOOMWORK_BUILD_HOOK_URL) {
    rebuild = (await fetch(LOOMWORK_BUILD_HOOK_URL, { method: 'POST' }).catch(() => null))?.status ?? 0;
  }
  return Response.json({ ok: true, event: payload.event, revalidated: paths, rebuild });
};
