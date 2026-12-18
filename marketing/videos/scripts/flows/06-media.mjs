/**
 * 06 · Media library: upload a photo to Wayfarer Journal and open its details, then the gallery and lightbox on
 * the Astro site (captions, credits, keyboard). The Admin build the showcase runs predates the credit and licence
 * form (spec 063), so that part isn't recorded; re-run after the showcase is rebuilt to add it. The uploaded file is deleted
 * afterwards; the photo is a CC0 image from the sample content (samples/wayfarer-journal/media).
 */
import { resolve } from 'node:path';
import { ADMIN_URL, SITE, REPO_ROOT } from '../lib/config.mjs';
import { envHeaders, useTenant } from '../lib/session.mjs';

export const video = {
  id: '06',
  dir: '06-media',
  slug: 'media',
  kicker: 'Media library',
  title: 'A media library that feeds every site',
  subtitle: 'Upload to your own storage, then galleries and a lightbox with captions and credits on the site.',
};

const FILE = resolve(REPO_ROOT, 'samples/wayfarer-journal/media/lofoten-reine.jpg');

export async function record({ rec, page, api }) {
  const { environmentId } = await useTenant(api, 'wayfarer-journal');
  const listMine = async () => {
    const all = [];
    for (let p = 1; p < 20; p++) {
      const j = await (await api.get(`/api/cms/media/?page_size=100&page=${p}`)).json();
      all.push(...(j.data ?? []));
      if (!j.meta?.next_page) break;
    }
    return all.filter((m) => m.filename === 'lofoten-reine.jpg');
  };
  const before = new Set((await listMine()).map((m) => m.id));
  // Media URLs are the stack's own addresses: blur them on screen
  const mask = () => page.addStyleTag({ content: '[role="dialog"] input.font-mono{filter:blur(6px)}' }).catch(() => {});
  try {
    await rec.goto(`${ADMIN_URL}/content/media`);
    await mask();
    await rec.start();
    await rec.caption('The media library — every image, video and file of the Wayfarer Journal site');
    const h1 = rec.highlight('Media library');
    await rec.hold(1200);
    await rec.scrollBy(400, 1200);
    await rec.scrollBy(-400, 700);
    h1.end();

    await rec.caption('Upload — drop a file or import from a URL; storage can be local, Azure Blob or S3-compatible');
    const h2 = rec.highlight('Upload');
    await rec.click(page.getByRole('button', { name: 'Upload' }).first(), { after: 900 });
    await page.locator('input[type="file"]').setInputFiles(FILE);
    await page
      .getByRole('dialog')
      .waitFor({ state: 'hidden', timeout: 30_000 })
      .catch(() => {});
    await rec.offCamera(async () => {
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(800);
      await mask();
    });
    await rec.hold(800);
    h2.end();

    const tile = page.getByText('lofoten-reine.jpg').first();
    await rec.caption('Uploaded — the new photo is in the library straight away');
    const h3 = rec.highlight('Uploaded');
    rec.markPoster();
    await rec.click(tile, { after: 1000 });
    await mask();
    await rec.caption('Details — type, size and dimensions; files are served from your own storage');
    await rec.hover(page.getByRole('dialog').getByText('Dimensions:').first(), 2200);
    h3.end();
    await page.keyboard.press('Escape');
    await rec.hold(500);

    await rec.offCamera(async () => {
      await rec.goto(`${SITE.travel}/destinations/kyoto`);
      await page
        .getByRole('heading', { name: 'Gallery' })
        .first()
        .evaluate((n) => n.scrollIntoView({ block: 'start' }))
        .catch(() => {});
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(1200);
    });
    await rec.caption('On the site — a destination gallery on Wayfarer Journal’s Astro site');
    const h4 = rec.highlight('Gallery');
    await rec.hold(1500);
    const links = page.locator('.gallery a, [class*="gallery"] a.lw-lightbox-link, [data-lightbox-group] a');
    await rec.caption('The lightbox — captions, credits, previous and next, and the keyboard');
    await rec.click(links.first(), { after: 1800 });
    await page.keyboard.press('ArrowRight');
    await rec.hold(1600);
    await page.keyboard.press('ArrowRight');
    await rec.hold(1600);
    await page.keyboard.press('Escape');
    await rec.hold(800);
    h4.end();
  } finally {
    await rec.offCamera(async () => {
      for (const m of await listMine()) {
        if (before.has(m.id)) continue;
        const r = await api.delete(`/api/cms/media/${m.id}/`, { headers: envHeaders(environmentId) });
        if (!r.ok()) console.error(`delete uploaded media ${m.id}: HTTP ${r.status()}`);
      }
    });
  }
}
