import { formsClient } from '@/lib/cms';
import { config } from '@/lib/config';
import { forwardHeaders, handleFormDefinition, handleSubmit } from '@/lib/loomwork/forms';
import { handleNativeSubmit, isNativePost, isSameOrigin, nativeHeaders } from '@/lib/loomwork/form-native';

/**
 * A CMS form for the browser: GET returns the published definition with a fresh started token (or the built-in
 * contact form); POST submits answers through the forms API with the server-held read key. The script posts JSON;
 * a form submitted without JavaScript posts urlencoded and is answered with a redirect to the form's page
 * (`form-native.ts`). Cross-site posts are refused.
 */
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ key: string }> };
const json = (r: { status: number; body: unknown }) =>
  Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(_req: Request, { params }: Ctx) {
  return json(await handleFormDefinition(formsClient(), (await params).key));
}

export async function POST(req: Request, { params }: Ctx) {
  const get = (k: string) => req.headers.get(k);
  if (Number(req.headers.get('content-length') ?? 0) > 100_000) return json({ status: 413, body: { ok: false, message: 'Too large.' } });
  if (!isSameOrigin(get)) return json({ status: 403, body: { ok: false, code: 'CROSS_SITE', message: 'Cross-site form posts are not accepted.' } });
  const key = (await params).key;
  const client = formsClient(forwardHeaders(get));
  if (isNativePost(get('content-type'))) {
    const form = await req.formData().catch(() => null);
    const body = new URLSearchParams();
    for (const [k, v] of form ?? []) if (typeof v === 'string') body.append(k, v);
    const r = await handleNativeSubmit(client, key, body, { secret: config.readToken, get, url: req.url });
    return new Response(r.text ?? null, { status: r.status, headers: nativeHeaders(r) });
  }
  const body = await req.json().catch(() => null);
  return json(await handleSubmit(client, key, body));
}
