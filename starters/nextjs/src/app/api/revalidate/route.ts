import { revalidatePath, revalidateTag } from 'next/cache';
import { CACHE_TAG, getPublishedIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import { affectedPaths, verifyWebhook, type WebhookPayload } from '@/lib/loomwork/site';

/**
 * Loomwork webhook → on-demand revalidation.
 * Verifies the HMAC signature on the raw body, expires every cached API response
 * (navigation and listings depend on any item), and revalidates the changed item's pages.
 */
export async function POST(request: Request) {
  const body = await request.text();
  if (!verifyWebhook(body, request.headers, config.webhookSecret)) {
    return Response.json({ ok: false, error: 'Invalid signature' }, { status: 401 });
  }
  let payload: WebhookPayload;
  try {
    payload = JSON.parse(body) as WebhookPayload;
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400 });
  }

  // Work out the affected paths from the index we had before the change (it knows old URLs).
  let paths: string[] = [];
  try {
    const index = await getPublishedIndex();
    // Default-locale URLs are rewritten to /<default locale>/… by the proxy; revalidate the route path.
    paths = affectedPaths(index, payload).map((p) =>
      index.locales.some((l) => l !== index.defaultLocale && (p === `/${l}` || p.startsWith(`/${l}/`))) ? p : `/${index.defaultLocale}${p === '/' ? '' : p}`
    );
  } catch {
    // API unreachable: expiring the tag below still refreshes everything on next request
  }
  revalidateTag(CACHE_TAG, { expire: 0 });
  for (const path of paths) revalidatePath(path);
  // Every page shares the navigation, so refresh the whole route tree in the background too.
  revalidatePath('/[lang]', 'layout');

  return Response.json({ ok: true, event: payload.event, revalidated: paths });
}
