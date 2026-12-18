/**
 * 03 · Form builder: Harbor Table's catering form (three steps, a calculated estimate, a conditional ending),
 * its processing pipeline (branch on party size, tag, assign, notify), then a real submission on the
 * restaurant site, marked "Marketing demo", arriving in the inbox where it's given a status and disposition.
 * The field added in the builder is undone on camera; nothing is published.
 */
import { ADMIN_URL, SITE } from '../lib/config.mjs';
import { envHeaders, useTenant } from '../lib/session.mjs';

export const video = {
  id: '03',
  dir: '03-forms',
  slug: 'forms',
  kicker: 'Form builder',
  title: 'Forms with logic, and a pipeline behind them',
  subtitle: 'Drag-and-drop fields, steps, calculations and conditional endings; then branch, assign and notify every entry.',
};

const NAME = 'Marketing demo';
const EMAIL = 'marketing-demo@example.com';

export async function record({ rec, page, api }) {
  const { environmentId } = await useTenant(api, 'harbor-table');
  const form = (await (await api.get('/api/forms?page_size=100')).json()).data.find((f) => f.key === 'catering-inquiry');
  const base = `${ADMIN_URL}/content/forms/${form.id}`;
  // The builder saves its working draft as you edit (and normalises it): put the exact original back afterwards
  const original = (await (await api.get(`/api/forms/${form.id}`)).json()).data.definition;
  try {
    await rec.goto(base);
    await page.getByText('Your event').first().waitFor();
    await rec.start();
    await rec.caption('The form builder — Harbor Table’s catering inquiry: 12 questions on 3 steps');
    const h1 = rec.highlight('Form builder');
    await rec.hover(page.getByText('Guests and budget').first(), 900);
    await rec.hover(page.getByText('What are you planning?').first(), 900);

    await rec.caption('Drag a field in — 25 field types, from short text to ratings, files and calculations');
    const tile = page.getByText('Rating', { exact: true }).first();
    const tb = await rec.moveTo(tile);
    await page.mouse.down();
    await rec.hold(150);
    const target = page.getByText('What are you planning?').first();
    const gb = await target.boundingBox();
    await rec.moveToPoint(tb.x + 30, tb.y + 4, 200);
    await rec.moveToPoint(gb.x + 120, gb.y + 70, 900);
    await rec.moveToPoint(gb.x + 140, gb.y + 80, 300);
    await page.mouse.up();
    await rec.hold(1800);
    h1.end();
    await rec.caption('Undo is one keystroke — nothing reaches the site until you publish');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Z' : 'Control+Z');
    await rec.hold(1800);

    await rec.caption('Calculations and steps — the estimate is guests × budget, worked out as people type');
    await rec.scrollTo(page.getByText('Estimated total (USD)').first());
    await rec.hover(page.getByText('Estimated total (USD)').first(), 1600);

    await rec.caption('Preview — try the form step by step before it goes live');
    await rec.click(page.getByRole('button', { name: 'Preview' }), { after: 2200 });
    await page.keyboard.press('Escape');
    await rec.hold(600);

    await rec.caption('The pipeline — what happens to every entry: branch, tag, assign, notify');
    const h2 = rec.highlight('Pipeline');
    await rec.click(
      page
        .getByRole('link', { name: 'Pipeline' })
        .or(page.getByRole('tab', { name: 'Pipeline' }))
        .first(),
      { after: 0 },
    );
    await rec.offCamera(async () => {
      await page.getByText('Large parties').first().waitFor();
      await page.waitForLoadState('networkidle').catch(() => {});
    });
    await rec.hover(page.getByText('Large parties').first(), 900);
    await rec.hover(page.getByText('40 guests or more').first(), 1200);
    await rec.caption('Branches — 40 guests or more goes to the events team, with a 24-hour deadline');
    rec.markPoster();
    await rec.click(page.getByText('Large parties').first(), { after: 2200 });
    await rec.hover(page.getByText('Events team').first(), 1000);
    await rec.scrollBy(260, 900);
    await rec.hover(page.getByText('Front of house').first(), 1200);
    h2.end();

    // The site
    await rec.offCamera(async () => {
      await page.goto(`${SITE.restaurant}/forms/catering-inquiry`);
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.getByText('Step 1 of 3').first().waitFor();
    });
    const started = Date.now();
    await rec.caption('On the site — the same form, step by step, on Harbor Table’s Nuxt site');
    const h3 = rec.highlight('Fill the form');
    await rec.click(page.getByText('Wedding or rehearsal dinner').first());
    await rec.click(page.getByLabel(/^Date/).first(), { after: 200 });
    await page.getByLabel(/^Date/).first().fill('2027-06-19');
    await rec.hold(500);
    await rec.click(page.getByRole('button', { name: /next/i }).first(), { after: 300 });
    await rec.scrollTo(page.getByText(/Step \d of 3/).first(), 'start');
    await rec.hold(500);
    await rec.type(page.getByLabel(/Number of guests/).first(), '60', { delay: 120 });
    await rec.type(page.getByLabel(/Budget per guest/).first(), '85', { delay: 120, after: 900 });
    await rec.caption('The estimate updates as you type — 60 guests × $85');
    await rec.hover(page.getByText(/5,?100/).first(), 1500);
    await rec.click(page.getByRole('button', { name: /next/i }).first(), { after: 300 });
    await rec.scrollTo(page.getByText(/Step \d of 3/).first(), 'start');
    await rec.hold(500);
    await rec.type(page.getByLabel(/name/i).first(), NAME, { delay: 50 });
    await rec.type(page.getByLabel(/email/i).first(), EMAIL, { delay: 35 });
    // Faster than a person is treated as spam
    const wait = 8000 - (Date.now() - started);
    if (wait > 0) await rec.hold(wait);
    await rec.click(page.getByRole('button', { name: /send|submit|request/i }).last(), { after: 0 });
    await page
      .getByText(/events team/i)
      .first()
      .waitFor({ timeout: 30_000 });
    await rec.scrollTo(page.getByText(/events team/i).first());
    await rec.caption('A conditional ending — large parties hear from the events team');
    await rec.hold(2600);
    h3.end();

    // The inbox
    await rec.offCamera(async () => {
      await page.goto(`${base}/entries`);
      await page.getByText(NAME).first().waitFor({ timeout: 30_000 });
      await page.waitForLoadState('networkidle').catch(() => {});
    });
    await rec.caption('The inbox — the entry is in, spam-checked, scored, tagged and assigned');
    const h4 = rec.highlight('Inbox');
    await rec.hover(page.getByText(NAME).first(), 1500);
    await rec.click(page.getByText(NAME).first(), { after: 0 });
    await rec.offCamera(async () => {
      await page.getByText('Workflow').first().waitFor();
      await page.waitForLoadState('networkidle').catch(() => {});
    });
    await rec.hover(page.getByText('large-party', { exact: true }).first(), 1400);
    await rec.caption('Status and disposition — track every inquiry to an outcome');
    const status = page.getByLabel('Status').or(page.locator('select').nth(0)).first();
    await rec.moveTo(status);
    const statuses = await status.locator('option').allTextContents();
    await status.selectOption({ label: statuses.find((s) => /progress|contact|open/i.test(s)) ?? statuses[1] });
    await rec.hold(1000);
    const disp = page.getByLabel('Disposition').or(page.locator('select').nth(1)).first();
    await rec.moveTo(disp);
    const disps = await disp.locator('option').allTextContents();
    await disp.selectOption({ label: disps.find((s) => /qualif|won|booked|follow/i.test(s)) ?? disps[1] });
    await rec.hold(2000);
    h4.end();
  } finally {
    await rec.offCamera(async () => {
      const r = await api.patch(`/api/forms/${form.id}/`, { data: { definition: original }, headers: envHeaders(environmentId) });
      if (!r.ok()) console.error(`restore form definition: HTTP ${r.status()}`);
    });
  }
}
