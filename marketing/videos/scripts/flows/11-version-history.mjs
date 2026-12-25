/**
 * 11 · Version history (spec 083, step 1): the History tab of Ember & Oak's espresso guide. Before recording, a
 * change is published and a draft saved on top (through the content proxy, as the editor saves). On camera: the
 * list of versions, one read in full, two compared, the choice between a draft and publishing, and a restore as a
 * draft. Afterwards the version that was on the site before is put on it again. Stills go to
 * marketing/screenshots/083-clips/.
 */
import { ADMIN_URL } from '../lib/config.mjs';
import { envHeaders, useTenant } from '../lib/session.mjs';
import { stills } from '../lib/still.mjs';
import { pageTools } from '../lib/content.mjs';
import { bring, foldMenu, holdShell, jump, wheel } from '../lib/view.mjs';

export const video = {
  id: '11',
  dir: '11-version-history',
  slug: 'version-history',
  kicker: 'Version history',
  title: 'Version history: compare and restore',
  subtitle: 'A History tab in every editor: each version with who saved it, any two compared in words, and a restore as a draft or straight to the site.',
};

const TYPE = 'brew-guide';
const SLUG = 'espresso-at-home';

export async function record({ rec, page, api }) {
  const { environmentId } = await useTenant(api, 'ember-and-oak');
  const tools = pageTools(api, envHeaders(environmentId), TYPE, SLUG);
  const still = stills(rec, page, '083-clips');
  const first = await tools.settled();
  const original = (await tools.read()).fields;
  try {
    // A published change, then a draft that waits over it
    const steps = structuredClone(original.steps);
    steps[4] = { ...steps[4], title: 'Stop at 40 g', text: 'Stop the shot when the scale reads 40 g. Note the time: you are aiming for 28 to 32 seconds from pressing the button.' };
    await tools.save({
      status: 'published',
      fields: {
        summary: 'How to dial in espresso on a home machine with a scale and a timer. Our starting recipe is the one our cafés use: 18 g of coffee in, 40 g of espresso out, in 28 to 32 seconds at 93 °C. Adjust the grind first, then the yield.',
        steps,
        total_minutes: 6,
      },
    });
    await tools.save({
      status: 'draft',
      fields: {
        tips: `${original.tips}<p>New to this? Keep a notebook by the machine: dose, yield, time and one word about the taste.</p>`,
        servings: 2,
      },
    });
    const [older, live] = [first, first + 1];

    await rec.goto(`${ADMIN_URL}/content/pages/${TYPE}/${SLUG}`);
    const history = page.getByRole('tab', { name: 'History', exact: true });
    await history.waitFor();
    await foldMenu(page);
    await holdShell(page);
    await rec.start();
    await rec.caption('A page in the editor — its History tab is beside Content and SEO');
    await rec.hold(1200);
    await rec.click(page.getByRole('tab', { name: 'History', exact: true }), { after: 0 });
    const list = page.getByRole('list', { name: 'Versions, newest first' });
    await rec.offCamera(async () => {
      await list.waitFor({ timeout: 30_000 });
      // Restore waits until the editor holds the edit lock
      await list.getByRole('button', { name: `Restore version ${older}`, exact: true }).waitFor({ timeout: 30_000 });
      await page.waitForFunction((name) => [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name ? !b.disabled && b.getAttribute('aria-disabled') !== 'true' : false), `Restore version ${older}`, { timeout: 60_000 }).catch(() => {});
      await jump(page, history, 0.24);
    });
    await rec.caption('Every version — what it is to the site, who saved it and when, and the fields it changed');
    const h1 = rec.highlight('Versions');
    await rec.hover(list.getByRole('listitem').nth(0), 1500);
    await rec.hover(list.getByRole('listitem').nth(1), 1500);
    await still('01-history-versions');
    h1.end();

    await rec.caption('Read one version in full — values in words, never as JSON');
    await rec.click(page.getByRole('button', { name: `View version ${live}`, exact: true }), { after: 0 });
    const shown = page.getByRole('region', { name: `Version ${live}`, exact: true });
    await rec.offCamera(async () => {
      await shown.waitFor({ timeout: 30_000 });
      await jump(page, history, 0.24);
    });
    await rec.hold(1200);
    await wheel(rec, page, shown, 320);
    await rec.hold(1400);
    await still('02-history-one-version');
    await bring(rec, page, shown.getByRole('button', { name: 'Close' }).first(), 0.35);
    await rec.click(shown.getByRole('button', { name: 'Close' }).first(), { after: 500 });

    await rec.caption('Compare any two — the older on the left, what differs marked with − and +');
    const h2 = rec.highlight('Compare two versions');
    await rec.click(page.getByRole('button', { name: `Compare version ${older} with the newest one`, exact: true }), { after: 0 });
    const comparison = page.getByRole('region', { name: 'Comparison' });
    await rec.offCamera(async () => {
      await comparison.getByRole('status').filter({ hasText: /differ/ }).first().waitFor({ timeout: 30_000 });
      await jump(page, history, 0.24);
    });
    rec.markPoster();
    await rec.hold(1800);
    await still('03-history-compare');
    await wheel(rec, page, comparison, 300);
    await rec.hold(1800);
    await still('04-history-compare-words');
    h2.end();

    await rec.caption('Restore a version — as a draft by default, and the site stays as it is');
    const h3 = rec.highlight('Restore');
    const restore = comparison.getByRole('button', { name: new RegExp(`^Restore version ${older}`) }).first();
    const fromList = list.getByRole('button', { name: `Restore version ${older}`, exact: true });
    const target = (await restore.count()) ? restore : fromList;
    await bring(rec, page, target, 0.35);
    await rec.click(target, { after: 0 });
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('heading', { name: `Restore version ${older}` }).waitFor({ timeout: 15_000 });
    await rec.hold(2200);
    await still('05-history-restore-as-a-draft');
    await rec.caption('Or restore and publish — outside Development that takes a tick');
    await rec.click(dialog.getByRole('radio', { name: /Restore and publish/ }), { after: 2200 });
    await rec.hover(dialog.getByRole('checkbox', { name: /Publish to Production now/ }), 1400);
    await still('06-history-restore-and-publish');
    await rec.click(dialog.getByRole('radio', { name: /Restore as a draft/ }), { after: 900 });
    await rec.click(dialog.getByRole('button', { name: 'Restore as a draft', exact: true }), { after: 0 });
    const notice = page.getByTestId('restored-notice');
    await rec.offCamera(async () => {
      await notice.waitFor({ timeout: 30_000 });
      await jump(page, notice, 0.3);
    });
    await rec.caption('Restored — the content is a new draft in the editor; nothing was deleted');
    await rec.hover(notice, 2400);
    await still('07-history-restored-draft');
    h3.end();

    await bring(rec, page, history, 0.35);
    await rec.click(history, { after: 0 });
    await rec.offCamera(async () => {
      await list.getByRole('listitem').filter({ hasText: `Restored from version ${older}` }).first().waitFor({ timeout: 30_000 });
      await jump(page, history, 0.24);
    });
    await rec.caption('The restore is in the history too — so it can itself be undone');
    await rec.hover(list.getByRole('listitem').nth(0), 2600);
    await still('08-history-after-the-restore');
  } finally {
    await rec.offCamera(async () => {
      // Leave the editor as a person does, so the edit lock is given up at once
      await page.goto(`${ADMIN_URL}/content/pages`).catch(() => {});
      // What was on the site before the recording is on it again (as a new version: nothing is deleted)
      await tools.publishVersion(first).catch((e) => console.error(`put back ${SLUG}: ${e.message}`));
    });
  }
}
