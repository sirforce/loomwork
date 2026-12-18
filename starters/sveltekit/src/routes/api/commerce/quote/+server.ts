/** POST { lines } → the cart re-priced by the CMS (`POST /v2/commerce/quote/`) with the server-held key (spec 057). */
import { commerce } from '#lib/server/loomwork';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request, url, getClientAddress }) => {
  let connection: string | null = null;
  try { connection = getClientAddress(); } catch { /* adapter without address */ }
  return commerce('quote', request, url.origin, connection);
};
