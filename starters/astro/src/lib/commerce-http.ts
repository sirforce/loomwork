/** Helpers for the site's /api/commerce/* routes (spec 057). */
import { readJsonWithLimit } from './loomwork/security';

/** JSON body of a commerce route request (max 20 kB), or null. */
export async function readJson(req: Request): Promise<unknown> {
  const parsed = await readJsonWithLimit(req, 20_000);
  return parsed.ok ? parsed.value : null;
}

export const respond = (r: { status: number; body: unknown }) =>
  new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
