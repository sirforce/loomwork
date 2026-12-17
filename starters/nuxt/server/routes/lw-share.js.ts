/** The share bar's browser script (spec 062), loaded (deferred) on pages with a share bar. */
import { SHARE_SCRIPT } from '../../shared/loomwork/social';

export default defineEventHandler((event) => {
  setResponseHeader(event, 'content-type', 'text/javascript; charset=utf-8');
  setResponseHeader(event, 'cache-control', 'public, max-age=3600, stale-while-revalidate=86400');
  return SHARE_SCRIPT;
});
