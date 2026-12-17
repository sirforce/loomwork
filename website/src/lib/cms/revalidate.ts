import { verifyWebhook } from '../loomwork/site';

/**
 * POST /api/revalidate: a Loomwork webhook (any page, post, collection item or form event) signed with
 * LOOMWORK_WEBHOOK_SECRET (`X-CMS-Timestamp`, `X-CMS-Signature`: HMAC-SHA256 of `{timestamp}.{raw body}`).
 * A valid one makes the whole content cache stale, so the next request renders fresh content; the last good copy
 * stays as a fallback in case the CMS is briefly unreachable.
 */
export async function handleRevalidate(request: Request, o: { secret: string; invalidate: () => void }): Promise<Response> {
  const body = await request.text();
  if (!verifyWebhook(body, request.headers, o.secret)) return Response.json({ ok: false, error: 'Invalid signature' }, { status: 401 });
  let payload: { event?: unknown };
  try {
    payload = JSON.parse(body) as { event?: unknown };
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400 });
  }
  o.invalidate();
  return Response.json({ ok: true, event: typeof payload.event === 'string' ? payload.event : null });
}
