/** Helpers for the site's /api/commerce/* routes (spec 057). */

/** JSON body of a commerce route request (max 20 kB), or null. */
export async function readJson(req: Request): Promise<unknown> {
  if (Number(req.headers.get('content-length') ?? 0) > 20_000) return null;
  const text = await req.text().catch(() => '');
  if (text.length > 20_000) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const respond = (r: { status: number; body: unknown }) =>
  new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
