/** The web app manifest: the site's name, logo and its theme's colours (spec 060). */
import { MANIFEST_HEADERS, siteManifest } from '../../shared/loomwork/theme-head';

export default defineEventHandler(async (event) => {
  const site = await useLoomwork()
    .site(false)
    .catch(() => null);
  for (const [k, v] of Object.entries(MANIFEST_HEADERS)) setResponseHeader(event, k, v);
  return JSON.stringify(siteManifest(site));
});
