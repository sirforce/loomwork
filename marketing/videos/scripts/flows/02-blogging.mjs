/**
 * 02 · Blogging: open a post on Ember & Oak, write a new opening paragraph in the rich-text editor, swap the
 * featured image and its alt text, save, then see it on the site with the share bar, previous/next links and
 * the image lightbox. The post is put back exactly as it was afterwards.
 *
 * Why an existing post and not a new one: in this build the Admin's "Create Post" dialog sends
 * author_slug/category_slugs (the API wants author/categories, so it answers 400), the post editor can't open
 * a draft (it reads without preview=1), and a deleted post keeps its slug (soft delete), so a create-and-delete
 * demo would leave rows behind. Editing and restoring leaves nothing.
 */
import { ADMIN_URL, SITE } from '../lib/config.mjs';
import { envHeaders, useTenant } from '../lib/session.mjs';

export const video = {
  id: '02',
  dir: '02-blogging',
  slug: 'blogging',
  kicker: 'Blogging',
  title: 'Write, illustrate, publish, share',
  subtitle: 'A rich-text editor, featured images with alt text, then share links, previous/next and a lightbox on the site.',
};

const SLUG = 'decaf-done-properly';
const TITLE = 'Decaf, done properly';
const ALT = 'Green coffee drying on raised beds before it is decaffeinated';

export async function record({ rec, page, api }) {
  const { environmentId } = await useTenant(api, 'ember-and-oak');
  const original = (await (await api.get(`/api/cms/posts/${SLUG}/`)).json()).data;
  const media = (await (await api.get('/api/cms/posts/washed-natural-honey/')).json()).data.featured_image;
  // The media URL is the stack's own address: blur it on screen
  const mask = () => page.addStyleTag({ content: 'input[placeholder="https://example.com/image.jpg"]{filter:blur(6px)}' }).catch(() => {});
  try {
    await rec.goto(`${ADMIN_URL}/content/posts`);
    await rec.start();
    await rec.caption('Blog posts — authors, categories, tags, scheduling and an SEO check for every post');
    await rec.hover(page.getByText('Reading a roast curve').first(), 700);
    await rec.click(page.getByText(TITLE).first(), { after: 0 });
    await rec.offCamera(async () => {
      await page.waitForURL(new RegExp(`/content/posts/${SLUG}`));
      await page.getByPlaceholder('Post title').waitFor();
      await page.waitForLoadState('networkidle').catch(() => {});
      await mask();
    });

    await rec.caption('A post — title, summary and a rich-text body with headings, links and images');
    await rec.hold(1200);
    const editor = page.locator('.ProseMirror').first();
    await rec.caption('Write — add a note at the top of the post');
    const h1 = rec.highlight('Write');
    rec.markPoster();
    const first = editor.locator('p').first();
    const box = await rec.moveTo(first, { dx: 0.02, dy: 0.3 });
    await page.mouse.click(box.x + 2, box.y + 6);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await rec.click(page.getByTitle('Bold'), { after: 200 });
    await editor.pressSequentially('Back this week: ', { delay: 45 });
    await rec.click(page.getByTitle('Bold'), { after: 200 });
    await editor.pressSequentially('Lantern Decaf from the new harvest, in 250 g and 1 kg bags, roasted every Tuesday.', { delay: 32 });
    await rec.hold(900);
    h1.end();

    await rec.caption('Featured image — pick an image and describe it for screen readers and search');
    const h2 = rec.highlight('Featured image');
    const img = page
      .locator('img')
      .filter({ has: page.locator('xpath=.') })
      .locator('xpath=//h3[contains(.,"Featured Image")]/ancestor::div[contains(@class,"rounded")][1]//img')
      .first();
    const featured = (await img.count()) ? img : page.getByRole('heading', { name: 'Featured Image' });
    await rec.scrollTo(featured);
    await rec.hover(featured, 600);
    await rec.click(page.getByRole('button', { name: 'Replace' }));
    await mask();
    await page.getByPlaceholder('https://example.com/image.jpg').fill(media);
    await rec.hold(800);
    await rec.click(page.getByRole('dialog').getByRole('button', { name: 'Select' }), { after: 900 });
    await rec.type(page.getByPlaceholder('Describe the image...'), ALT, { delay: 30 });
    await rec.hold(700);
    h2.end();

    await rec.caption('Save — the post is published, so the site, its feeds and sitemap update');
    await rec.click(page.getByRole('button', { name: 'Save', exact: true }), { after: 1600 });

    await rec.offCamera(async () => {
      for (let i = 0; i < 30; i++) {
        const r = await page.goto(`${SITE.coffee}/journal/${SLUG}`);
        if (r?.ok() && (await page.getByText('Back this week').count()) > 0) break;
        await page.waitForTimeout(1500);
      }
      await page.waitForLoadState('networkidle').catch(() => {});
    });
    await rec.caption('On the site — the new note and image, with the author, date and categories');
    const h3 = rec.highlight('On the site');
    await rec.hover(page.locator('h1').first(), 900);
    await rec.scrollBy(420, 1100);
    await rec.hover(page.getByText('Back this week').first(), 1400);
    h3.end();

    const share = page.locator('.lw-share').first();
    await rec.scrollTo(share);
    await rec.caption('A share bar on every post — plain links, no tracking scripts from social networks');
    const h4 = rec.highlight('Share bar');
    await rec.hover(share.locator('.lw-share__link').first(), 700);
    await rec.hover(share.locator('.lw-share__link').nth(2), 700);
    const copy = share.getByRole('button', { name: /Copy link/i });
    if (await copy.count()) await rec.click(copy, { after: 1400 });
    h4.end();

    const nav = page.locator('.post-nav__item').first();
    await rec.scrollTo(nav);
    await rec.caption('Previous and next posts — so readers keep going');
    await rec.hover(nav, 1000);
    await rec.hover(page.locator('.post-nav__item').nth(1), 1000);

    await rec.caption('Images open in a lightbox — zoom, captions and keyboard support; without JavaScript it is a plain link');
    const h5 = rec.highlight('Lightbox');
    const link = page.locator('main article .lw-lightbox-link').nth(1);
    await rec.click((await link.count()) ? link : page.locator('main .lw-lightbox-link').first(), { after: 2400 });
    await page.keyboard.press('Escape');
    await rec.hold(900);
    h5.end();
  } finally {
    await rec.offCamera(async () => {
      const r = await api.patch(`/api/cms/posts/${SLUG}/`, {
        data: {
          title: original.title,
          summary: original.summary,
          body: original.body,
          featured_image: original.featured_image,
          featured_image_alt: original.featured_image_alt,
          seo: original.seo_fields ?? {},
        },
        headers: envHeaders(environmentId),
      });
      if (!r.ok()) console.error(`restore ${SLUG}: HTTP ${r.status()} ${await r.text()}`);
    });
  }
}
