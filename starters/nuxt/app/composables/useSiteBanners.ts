import { BANNER_SCRIPT_PATH } from '../../shared/loomwork/banners';
import type { Chrome } from '../../shared/loomwork/types';

/**
 * The notification banners' browser script (spec 061) for the page head, when the site has banners: a plain
 * `<script src>` (not async or deferred), so it hides dismissed banners before they are painted. The `key` lets
 * the client claim the server-rendered tag instead of adding a second one.
 */
export function bannerHeadInput(chrome: Pick<Chrome, 'bannerScript'> | undefined) {
  return { script: chrome?.bannerScript ? [{ key: 'lw-banners', src: BANNER_SCRIPT_PATH }] : [] };
}
