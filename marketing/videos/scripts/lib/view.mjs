/**
 * What the feature flows 11 to 13 share on screen: the menu folded to icons (the editors' header needs the width
 * at 1280 px), and scrolling that moves only the column the content is in. (The Admin's shell can itself be
 * scrolled by the height of its top bar once that column is at its end, which leaves an empty strip at the
 * bottom: these helpers never scroll further than the column goes.)
 */
import { VIEWPORT } from './config.mjs';

/** Fold the Admin's menu to icons, before recording starts (kept in this browser's storage only) */
export async function foldMenu(page) {
  const fold = page.getByRole('button', { name: 'Collapse the menu to icons' });
  if (await fold.count()) {
    await fold.first().click();
    await page.waitForTimeout(500);
  }
}

/** How far the element's scrolling column must move to bring the element's middle to `at`, and no further than it can */
const plan = (el, at, apply) =>
  el.evaluate(
    (node, [at, height, apply]) => {
      let c = node.parentElement;
      while (c && c !== document.body && c !== document.documentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(c).overflowY) && c.scrollHeight > c.clientHeight + 4) break;
        c = c.parentElement;
      }
      const own = Boolean(c) && c !== document.body && c !== document.documentElement;
      const box = own ? c : document.scrollingElement;
      const r = node.getBoundingClientRect();
      const want = r.top + r.height / 2 - height * at;
      const dy = want > 0 ? Math.min(want, box.scrollHeight - box.clientHeight - box.scrollTop) : Math.max(want, -box.scrollTop);
      if (apply) box.scrollTop += dy;
      if (own) window.scrollTo(0, 0);
      const b = box.getBoundingClientRect();
      return { dy, x: own ? b.left + Math.min(b.width / 2, 460) : innerWidth / 2, y: own ? Math.max(b.top, 0) + 300 : innerHeight / 2 };
    },
    [at, VIEWPORT.height, apply],
  );

/** Wheel-scroll, on camera, until the element's middle is at `at` of the viewport's height (0 top, 1 bottom) */
export async function bring(rec, page, locator, at = 0.5) {
  const el = locator.first();
  await el.waitFor({ state: 'visible', timeout: 30_000 });
  const { dy, x, y } = await plan(el, at, false);
  if (Math.abs(dy) < 30) return;
  // The wheel moves what is under the pointer
  await rec.moveToPoint(x, Math.min(y, VIEWPORT.height - 120));
  await rec.scrollBy(dy, Math.min(1400, 500 + Math.abs(dy)));
}

/** The same, at once and unseen (inside offCamera) */
export async function jump(page, locator, at = 0.5) {
  const el = locator.first();
  await el.waitFor({ state: 'visible', timeout: 30_000 });
  await plan(el, at, true);
  await page.waitForTimeout(250);
}

/** Wheel-scroll the column under the element by `dy`, on camera, stopping where the column ends */
export async function wheel(rec, page, locator, dy) {
  const el = locator.first();
  const room = await el.evaluate((node) => {
    let c = node.parentElement;
    while (c && c !== document.body && c !== document.documentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(c).overflowY) && c.scrollHeight > c.clientHeight + 4) break;
      c = c.parentElement;
    }
    const box = c && c !== document.body && c !== document.documentElement ? c : document.scrollingElement;
    return box.scrollHeight - box.clientHeight - box.scrollTop;
  });
  const by = Math.min(dy, Math.max(0, room - 2));
  if (by > 20) await rec.scrollBy(by, Math.min(1500, 500 + by * 2));
}

/**
 * Keep the Admin's shell where it is. Bringing a control into view (as a click does here) can scroll the shell
 * itself by the height of its top bar, which hides that bar and leaves an empty strip at the bottom. Call after
 * each Admin page has loaded; never on the preview page, which scrolls as a document.
 */
export async function holdShell(page) {
  await page
    .evaluate(() => {
      if (window.__lwHeld) return;
      window.__lwHeld = true;
      window.addEventListener('scroll', () => { if (window.scrollY) window.scrollTo(0, 0); }, { passive: true });
      window.scrollTo(0, 0);
    })
    .catch(() => {});
}
