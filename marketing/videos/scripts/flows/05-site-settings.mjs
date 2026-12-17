/**
 * 05 · Site settings: the theme editor (presets, live preview, light/dark, a contrast check and its Fix),
 * notification banners (live preview, scheduling; dismiss and collapse on the site) and social links and
 * sharing. Nothing is saved: every change here stays in the editor and is dropped when the page is left.
 */
import { ADMIN_URL, SITE } from '../lib/config.mjs';
import { useTenant } from '../lib/session.mjs';

export const video = {
  id: '05',
  dir: '05-site-settings',
  slug: 'site-settings',
  kicker: 'Site settings',
  title: 'Theme, banners and social, without a developer',
  subtitle: 'Presets with a live preview and contrast checks, scheduled notices, social links and share buttons.',
};

export async function record({ rec, page, api }) {
  await useTenant(api, 'relay');
  await rec.goto(`${ADMIN_URL}/settings/theme`);
  await rec.start();
  await rec.caption('The theme editor — colours, fonts and layout for the site, with a live preview');
  const h1 = rec.highlight('Theme presets');
  await rec.hover(page.getByText('Made slowly, served warm').first(), 900);
  await rec.caption('Start from a preset — every field fills in, the preview follows');
  await rec.click(page.getByRole('button', { name: /preset \(Harbor Table\)/ }), { after: 1600 });
  await rec.click(page.getByRole('button', { name: /preset \(Halcyon Hart\)/ }), { after: 1600 });
  rec.markPoster();
  await rec.click(page.getByRole('button', { name: /preset \(Ember & Oak\)/ }), { after: 1600 });
  await rec.click(page.getByText('Dark', { exact: true }).first(), { after: 1500 });
  await rec.click(page.getByText('Light', { exact: true }).first(), { after: 800 });
  h1.end();

  await rec.caption('Contrast checks — every text colour is tested against WCAG AA as you edit');
  const h2 = rec.highlight('Contrast fix');
  const muted = page.getByLabel(/Muted hex/i).first();
  await rec.scrollTo(muted);
  await rec.type(muted, '#C9B9A8', { delay: 90, after: 1200 });
  const fix = page.getByRole('button', { name: /^Fix muted text/i }).first();
  await rec.scrollTo(fix);
  await rec.hover(fix, 1400);
  await rec.caption('Fix — nudges the colour’s lightness, keeping its hue, until the pair passes');
  await rec.click(fix, { after: 2000 });
  await rec.scrollTo(muted);
  await rec.hold(1200);
  h2.end();

  // Banners (Ember & Oak has a scheduled holiday notice)
  await rec.offCamera(async () => {
    await useTenant(api, 'ember-and-oak');
    await rec.goto(`${ADMIN_URL}/settings/banners`);
    await page.getByText('Holiday shipping').first().waitFor();
  });
  await rec.caption('Banners — notices across the whole site or on chosen pages, with start and end times');
  const h3 = rec.highlight('Banners');
  await rec.hover(page.getByText('Holiday shipping').first(), 900);
  await rec.hover(page.getByText(/Showing on the site now/).first(), 1300);
  await rec.caption('Tone and wording — the preview updates as you edit; colours stay readable');
  const tone = page
    .locator('select')
    .filter({ has: page.locator('option[value="warning"]') })
    .first();
  await rec.scrollTo(tone);
  await rec.moveTo(tone);
  await tone.selectOption('warning');
  await rec.hold(1600);
  await tone.selectOption('success');
  await rec.hold(1600);
  await rec.caption('Scheduling — a time zone, a start and an end; it switches itself on and off');
  await rec.scrollTo(page.getByText('Time zone').first());
  await rec.hold(2200);
  h3.end();

  await rec.offCamera(() => rec.goto(`${SITE.coffee}/`));
  await rec.caption('On the site — the notice sits under the header; visitors can dismiss it');
  const h4 = rec.highlight('Banner on the site');
  await rec.hover(page.locator('.lw-banner').first(), 1400);
  await rec.click(page.locator('.lw-banner button').last(), { after: 1500 });
  await rec.caption('Dismissed for good — remembered in the browser, no cookie');
  await rec.hold(800);
  await rec.offCamera(() => rec.goto(`${SITE.coffee}/journal`));
  await rec.hold(1500);
  h4.end();

  await rec.offCamera(async () => {
    await page.evaluate(() => localStorage.clear()).catch(() => {});
    await rec.goto(`${ADMIN_URL}/settings/social`);
  });
  await rec.caption('Social — profiles for the footer, and which share buttons posts get');
  const h5 = rec.highlight('Social');
  await rec.hover(page.getByText('Instagram').first(), 900);
  await rec.scrollBy(900, 1600);
  const share = page.getByText('Share buttons').first();
  if (await share.count()) await rec.scrollTo(share);
  await rec.hold(1800);
  await rec.offCamera(async () => {
    await rec.goto(`${SITE.coffee}/`);
    await page.locator('nav.lw-social').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
  });
  await rec.caption('In the footer — named links with rel="me", no tracking scripts from the networks');
  await rec.hover(page.locator('nav.lw-social a').first(), 900);
  await rec.hover(page.locator('nav.lw-social a').nth(1), 900);
  await rec.hover(page.locator('nav.lw-social a').nth(2), 1200);
  h5.end();
}
