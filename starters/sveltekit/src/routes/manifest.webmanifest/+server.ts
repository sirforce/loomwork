/** The web app manifest: the site's name, logo and its theme's colours (spec 060). */
import { loomwork } from '#lib/server/loomwork';
import { MANIFEST_HEADERS, siteManifest } from '#lib/loomwork/theme-head';

export const GET = async () => {
  const site = await loomwork()
    .site(false)
    .catch(() => null);
  return new Response(JSON.stringify(siteManifest(site)), { headers: MANIFEST_HEADERS });
};
