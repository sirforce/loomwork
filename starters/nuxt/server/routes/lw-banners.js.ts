/** The notification banners' browser script (spec 061), loaded from the page head when the site has banners. */
import { BANNER_SCRIPT } from '../../shared/loomwork/banners';

export default defineEventHandler((event) => {
  setResponseHeader(event, 'content-type', 'text/javascript; charset=utf-8');
  setResponseHeader(event, 'cache-control', 'public, max-age=3600, stale-while-revalidate=86400');
  return BANNER_SCRIPT;
});
