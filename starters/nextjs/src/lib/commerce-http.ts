import 'server-only';

/** JSON body of a commerce route request (max 20 kB), or null. */
export async function readJson(req: Request): Promise<unknown> {
  if (Number(req.headers.get('content-length') ?? 0) > 20_000) return null;
  return req.json().catch(() => null);
}

export const respond = (r: { status: number; body: unknown }) => Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
