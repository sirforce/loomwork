/**
 * A still from inside a recording: the drawn cursor is hidden, the viewport saved as a PNG (1920×1080), and the
 * pause is cut out of the video. Used by the feature flows (09, 10) so screenshots and clips show the same thing.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { VIDEOS_DIR } from './config.mjs';

export function stills(rec, page, folder) {
  const dir = resolve(VIDEOS_DIR, '..', 'screenshots', folder);
  mkdirSync(dir, { recursive: true });
  return async (name) => {
    const shoot = async () => {
      await page.evaluate(() => document.getElementById('__lw-cursor')?.style.setProperty('visibility', 'hidden'));
      await page.screenshot({ path: resolve(dir, `${name}.png`) });
      await page.evaluate(() => document.getElementById('__lw-cursor')?.style.removeProperty('visibility'));
    };
    await rec.assertClean();
    if (rec.cdp) await rec.offCamera(shoot);
    else await shoot();
  };
}
