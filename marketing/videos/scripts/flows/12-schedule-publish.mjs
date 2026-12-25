/**
 * 12 · Scheduling (spec 083, step 2): Ember & Oak's batch brewer guide has saved changes that are not on the site.
 * On camera they are scheduled for a minute or two ahead, the card and Content → Scheduled show the schedule, and
 * the job worker really runs it: the wait is cut out of the recording, nothing else. Afterwards the version that
 * was on the site before is put on it again. Stills go to marketing/screenshots/083-clips/.
 */
import { ADMIN_URL } from '../lib/config.mjs';
import { envHeaders, useTenant } from '../lib/session.mjs';
import { stills } from '../lib/still.mjs';
import { pageTools } from '../lib/content.mjs';
import { bring, foldMenu, holdShell, jump } from '../lib/view.mjs';

export const video = {
  id: '12',
  dir: '12-schedule-publish',
  slug: 'schedule-publish',
  kicker: 'Scheduling',
  title: 'Schedule a publish',
  subtitle: 'A date, a time and a time zone from the editor; a sentence that says what will happen; one list of everything scheduled.',
};

const TYPE = 'brew-guide';
const SLUG = 'batch-brewer';
const two = (n) => String(n).padStart(2, '0');

export async function record({ rec, page, api }) {
  const { environmentId } = await useTenant(api, 'ember-and-oak');
  const headers = envHeaders(environmentId);
  const tools = pageTools(api, headers, TYPE, SLUG);
  const still = stills(rec, page, '083-clips');
  const first = await tools.settled();
  const id = await tools.id();
  const schedulePath = `/api/cms/content/page/${id}/schedule/`;
  const waiting = async () => {
    const r = await api.get(schedulePath, { headers });
    const s = r.ok() ? (await r.json()).data : null;
    return s && ['pending', 'active', 'inactive'].includes(s.status) ? s : null;
  };
  if (await waiting()) await api.delete(schedulePath, { headers });
  try {
    await tools.save({
      status: 'draft',
      fields: {
        summary: 'A good automatic brewer with a flat-bottom basket can make coffee as good as pour-over, a litre at a time. The secret is the right ratio, a medium grind and drinking it within half an hour. From January, Juniper Hill brews a litre and a half at a time at weekends, at the same 60 g per litre.',
        servings: 6,
      },
    });

    const editor = `${ADMIN_URL}/content/pages/${TYPE}/${SLUG}`;
    const card = page.getByRole('region', { name: 'Schedule' });
    const ready = async () => {
      await card.waitFor({ timeout: 30_000 });
      await card.getByText('Loading the schedule…').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
      await page.waitForLoadState('networkidle').catch(() => {});
      await holdShell(page);
    };
    await rec.goto(editor);
    await ready();
    await foldMenu(page);
    // The fields are greyed until this browser holds the edit lock
    await page.waitForFunction(() => { const t = document.querySelector('main textarea'); return t && !t.matches(':disabled'); }, null, { timeout: 60_000 }).catch(() => {});
    await rec.start();
    await rec.caption('A page that is on the site — with saved changes that are not on it yet');
    await rec.hover(page.getByTestId('unpublished-changes').first(), 1800);

    await rec.caption('Schedule… — beside Publish in every page, post and collection item editor');
    const h1 = rec.highlight('Schedule a publish');
    await rec.click(page.getByTestId('schedule-button'), { after: 0 });
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('heading', { name: 'Schedule this page' }).waitFor({ timeout: 15_000 });
    await rec.hold(1200);
    // A minute or two from now, on the minute: near enough to wait for, far enough for the next scenes
    const at = new Date(Math.ceil((Date.now() + 85_000) / 60_000) * 60_000);
    await rec.caption('A date, a time and a time zone — yours is chosen, and every zone is listed by city');
    await rec.click(dialog.getByLabel('Date', { exact: true }), { after: 200 });
    await dialog.getByLabel('Date', { exact: true }).fill(`${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`);
    await rec.hold(500);
    await rec.click(dialog.getByLabel('Time', { exact: true }), { after: 200 });
    await dialog.getByLabel('Time', { exact: true }).fill(`${two(at.getHours())}:${two(at.getMinutes())}`);
    await rec.hold(500);
    await rec.hover(dialog.getByLabel('Time zone'), 1400);
    await rec.caption('Before you confirm — a sentence says exactly what will happen, and how far off it is');
    await rec.hover(dialog.getByTestId('schedule-sentence'), 2000);
    rec.markPoster();
    await still('11-schedule-dialog');
    await rec.hover(dialog.getByRole('checkbox', { name: 'Also take it down at a time' }), 900);
    await rec.click(dialog.getByRole('button', { name: 'Schedule', exact: true }), { after: 0 });
    await rec.offCamera(() => dialog.waitFor({ state: 'detached', timeout: 30_000 }));
    h1.end();

    await rec.caption('Scheduled — the card says when, in which zone, and who scheduled it');
    await bring(rec, page, card, 0.5);
    await rec.hover(card.locator('time').first(), 2200);
    await still('12-schedule-card');

    await rec.caption('Content → Scheduled — everything scheduled in the environment, soonest first');
    const h2 = rec.highlight('Scheduled list');
    await rec.click(page.getByRole('link', { name: 'Scheduled', exact: true }).first(), { after: 0 });
    const row = page.getByTestId('scheduled-list').getByRole('listitem').filter({ has: page.locator(`a[href$="/${SLUG}"]`) });
    await rec.offCamera(async () => {
      await row.first().waitFor({ timeout: 30_000 });
      await page.waitForLoadState('networkidle').catch(() => {});
    });
    await rec.hover(row.first(), 2400);
    await still('13-content-scheduled');
    await rec.click(row.first().getByRole('link').first(), { after: 0 });
    h2.end();

    // The minute comes. The card looks by itself; the wait is cut out, the run is the worker's own
    await rec.offCamera(async () => {
      await ready();
      await jump(page, card, 0.5);
      await card.getByTestId('schedule-said').filter({ hasText: 'The schedule ran' }).waitFor({ timeout: 300_000 });
      await page.waitForLoadState('networkidle').catch(() => {});
      await jump(page, card, 0.5);
    });
    await rec.caption('At its time (the wait is cut here) — the job worker published it, and the card says so by itself');
    const h3 = rec.highlight('The schedule ran');
    await rec.hover(card.getByTestId('schedule-said'), 2600);
    await still('14-schedule-ran');
    h3.end();

    await rec.caption('In the history — the scheduled publish is a version like any other, saved by Loomwork');
    const history = page.getByRole('tab', { name: 'History', exact: true });
    await bring(rec, page, history, 0.3);
    await rec.click(history, { after: 0 });
    const list = page.getByRole('list', { name: 'Versions, newest first' });
    await rec.offCamera(async () => {
      await list.waitFor({ timeout: 30_000 });
      await jump(page, history, 0.24);
    });
    await rec.hover(list.getByRole('listitem').nth(0), 2600);
    await still('15-schedule-in-the-history');
  } finally {
    await rec.offCamera(async () => {
      await page.goto(`${ADMIN_URL}/content/pages`).catch(() => {});
      if (await waiting().catch(() => null)) await api.delete(schedulePath, { headers }).catch(() => {});
      await tools.publishVersion(first).catch((e) => console.error(`put back ${SLUG}: ${e.message}`));
    });
  }
}
