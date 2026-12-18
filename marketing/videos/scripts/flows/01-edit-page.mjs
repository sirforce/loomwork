/**
 * 01 · Editing a page: open Ember & Oak's wholesale landing page, change the headline, check the search and
 * share preview, save, and see the Next.js site update. The original headline is put back afterwards.
 */
import { ADMIN_URL, SITE } from '../lib/config.mjs';
import { envHeaders, useTenant } from '../lib/session.mjs';

export const video = {
  id: '01',
  dir: '01-edit-page',
  slug: 'edit-page',
  kicker: 'Editing a page',
  title: 'Change a page, see the site update',
  subtitle: 'Typed fields, autosave, search and share previews, and a webhook that refreshes the site.',
};

const TYPE = 'landing-page';
const SLUG = 'wholesale';
const NEW_HEADLINE = 'Fresh-roasted coffee and a trainer who comes to your café';

export async function record({ rec, page, api }) {
  const { environmentId } = await useTenant(api, 'ember-and-oak');
  const original = (await (await api.get(`/api/cms/pages/${TYPE}/${SLUG}/`)).json()).data;
  try {
    await rec.goto(`${ADMIN_URL}/content/pages`);
    await rec.start();
    await rec.caption('Pages — every page of the Ember & Oak site, each with its own type and fields');
    const h1 = rec.highlight('Pages list');
    await rec.hover(page.getByText('subscriptions', { exact: true }).first(), 500);
    await rec.hover(page.getByText('stovetop-pot', { exact: true }).first(), 700);
    h1.end();
    await rec.click(page.getByText(SLUG, { exact: true }).first(), { after: 0 });
    await rec.offCamera(async () => {
      await page.waitForURL(/\/content\/pages\/landing-page\/wholesale/);
      await page.getByText('Headline').first().waitFor();
      await page.waitForLoadState('networkidle').catch(() => {});
    });

    await rec.caption('A landing page — headline, text, hero image and buttons come from the page type');
    await rec.hold(1800);

    const headline = page.locator('input').first();
    await rec.caption('Change the headline — changes save automatically as you type');
    const h2 = rec.highlight('Edit the headline');
    await rec.type(headline, NEW_HEADLINE, { delay: 40 });
    await page
      .getByText(/Last saved/)
      .first()
      .waitFor({ timeout: 15_000 });
    await rec.hover(page.getByText(/Last saved/).first(), 1400);
    h2.end();

    await rec.caption('Search and share preview — how the page looks in search results and when it is shared');
    await rec.click(page.getByRole('tab', { name: 'SEO' }));
    await rec.hold(1500);
    await rec.scrollBy(380, 1200);
    await rec.hold(1800);
    await rec.scrollBy(-380, 700);
    await rec.click(page.getByRole('tab', { name: 'Content' }));

    await rec.caption('Save — the page is live, so the change is published straight away');
    await rec.click(page.getByRole('button', { name: 'Save', exact: true }), { after: 1500 });

    // The site: wait (off camera) for the webhook to revalidate it
    await rec.offCamera(async () => {
      for (let i = 0; i < 30; i++) {
        await page.goto(`${SITE.coffee}/${SLUG}`);
        if (
          (
            await page
              .locator('h1')
              .first()
              .innerText()
              .catch(() => '')
          ).includes('trainer who comes')
        )
          break;
        await page.waitForTimeout(1500);
      }
      await page.waitForLoadState('networkidle').catch(() => {});
    });
    await rec.caption('On the site — a webhook tells the Next.js site to refresh the page; no rebuild, no deploy');
    const h3 = rec.highlight('The site updates');
    rec.markPoster();
    await rec.hover(page.locator('h1').first(), 2200);
    await rec.scrollBy(300, 1000);
    await rec.hold(1200);
    h3.end();
  } finally {
    await rec.offCamera(async () => {
      // Put the original content back exactly as it was
      const r = await api.patch(`/api/cms/pages/${TYPE}/${SLUG}/`, { data: { fields: original.fields, seo: original.seo_fields ?? {} }, headers: envHeaders(environmentId) });
      if (!r.ok()) console.error(`restore ${SLUG}: HTTP ${r.status()}`);
    });
  }
}
