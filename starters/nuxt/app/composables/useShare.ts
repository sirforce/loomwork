import { SHARE_SCRIPT_PATH } from '../../shared/loomwork/social';
import type { Chrome } from '../../shared/loomwork/types';

/**
 * The share bar's browser script (spec 062) for the page head, only on pages with a share bar: deferred, as it
 * only reveals "Copy link" and the device's share sheet and reports share events. The `key` lets the client claim
 * the server-rendered tag instead of adding a second one.
 */
export function shareHeadInput(chrome: Pick<Chrome, 'share'> | undefined) {
  return { script: chrome?.share ? [{ key: 'lw-share', src: SHARE_SCRIPT_PATH, defer: true }] : [] };
}
