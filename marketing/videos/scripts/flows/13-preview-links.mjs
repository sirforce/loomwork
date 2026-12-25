/**
 * 13 · Preview links (spec 083, step 3): Ember & Oak's piston brewer guide has a draft that is not on the site. On
 * camera two links are made from the editor (anyone with the link; the same with a password), the preview page is
 * opened as a reviewer would open it, a response is sent, and the editor shows it under "Views and responses".
 * The links' addresses are blurred on screen and never written anywhere; both links are deleted afterwards and
 * the version that was on the site before is put on it again. Stills go to marketing/screenshots/083-clips/.
 */
import { ADMIN_URL } from '../lib/config.mjs';
import { envHeaders, useTenant } from '../lib/session.mjs';
import { stills } from '../lib/still.mjs';
import { pageTools } from '../lib/content.mjs';
import { bring, foldMenu, holdShell, jump } from '../lib/view.mjs';

export const video = {
  id: '13',
  dir: '13-preview-links',
  slug: 'preview-links',
  kicker: 'Preview links',
  title: 'Preview links for reviewers',
  subtitle: 'Show a draft to someone without an account: a link from the editor, a plain preview page, and their response back beside the content.',
};

const TYPE = 'brew-guide';
const SLUG = 'inverted-press';
const TITLE = 'Winter recipe for the piston brewer';
const LOCKED = 'For the agency';
/** Made up for the recording; the link it opens is deleted at the end */
const PASSWORD = 'beans-before-nine';

export async function record({ rec, page, api }) {
  const { environmentId } = await useTenant(api, 'ember-and-oak');
  const headers = envHeaders(environmentId);
  const tools = pageTools(api, headers, TYPE, SLUG);
  const still = stills(rec, page, '083-clips');
  const first = await tools.settled();
  const id = await tools.id();
  const removeLinks = async () => {
    const r = await api.get(`/api/cms/content/page/${id}/preview/?include_expired=true`, { headers });
    for (const link of r.ok() ? (await r.json()).data : []) await api.delete(`/api/cms/preview/${link.id}/`, { headers });
  };
  await removeLinks();
  /** A link's address is its secret: it is kept in memory only, and an error never repeats it */
  const open = async (address) => {
    await page.goto(address).catch(() => { throw new Error('the preview page did not open'); });
    await page.waitForLoadState('networkidle').catch(() => {});
  };
  /** The made link is shown selected in the dialog: blurred on screen */
  const mask = () => page.addStyleTag({ content: '[role="dialog"] input[readonly]{filter:blur(7px)}' }).catch(() => {});
  try {
    await tools.save({
      status: 'draft',
      fields: {
        summary: 'A piston brewer used upside down makes a sweet, concentrated cup in three minutes, with no dripping through before you are ready. New this winter: we steep until 2:00 for the darker seasonal roast.',
        total_minutes: 3,
      },
    });

    const editor = `${ADMIN_URL}/content/pages/${TYPE}/${SLUG}`;
    const card = page.getByTestId('preview-links-card');
    const ready = async () => {
      await card.waitFor({ timeout: 30_000 });
      await card.getByText('Loading the preview links…').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
      await page.waitForLoadState('networkidle').catch(() => {});
      await mask();
      await holdShell(page);
    };
    await rec.goto(editor);
    await ready();
    await foldMenu(page);
    await page.waitForFunction(() => { const t = document.querySelector('main textarea'); return t && !t.matches(':disabled'); }, null, { timeout: 60_000 }).catch(() => {});
    await rec.start();
    await rec.caption('Preview links — a card in every editor, to show a draft to someone without an account');
    await rec.hover(page.getByTestId('unpublished-changes').first(), 900);
    await bring(rec, page, card, 0.55);
    await rec.hold(900);
    await still('21-preview-links-card');

    const h1 = rec.highlight('Make a preview link');
    const dialog = page.getByRole('dialog');
    await rec.click(card.getByRole('button', { name: 'New preview link…' }), { after: 0 });
    await dialog.getByRole('heading', { name: 'New preview link' }).waitFor({ timeout: 15_000 });
    await rec.caption('Who may open it — anyone with the link, people on a list by emailed code, or your team');
    await rec.hover(dialog.getByText('Anyone with the link', { exact: true }), 700);
    await rec.hover(dialog.getByText('People on a list', { exact: true }), 700);
    await rec.hover(dialog.getByText('Team members', { exact: true }), 700);
    await still('22-new-preview-link-who');
    await rec.caption('A title and a message for the reviewer — and the link expires by itself');
    await rec.type(dialog.getByLabel('Title for the reviewer (optional)'), TITLE, { delay: 28, after: 250 });
    await rec.type(dialog.getByLabel('Message for the reviewer (optional)'), 'Does the new recipe read right? Comments by Friday, please.', { delay: 18, after: 400 });
    await rec.hover(dialog.getByLabel('Expires in'), 600);
    await rec.caption('One sentence says what you hand out, to whom, and until when');
    await rec.hover(dialog.getByTestId('hand-out'), 1600);
    await still('23-new-preview-link-sentence');
    await rec.click(dialog.getByRole('button', { name: 'Make link' }), { after: 0 });
    await dialog.getByRole('heading', { name: 'Preview link made' }).waitFor({ timeout: 30_000 });
    const address = await dialog.getByLabel('Link').inputValue();
    await rec.caption('The link is made — you send it yourself, nobody is emailed (its address is blurred here)');
    await rec.hold(1800);
    await still('24-preview-link-made');
    await rec.click(dialog.getByRole('button', { name: 'Done' }), { after: 600 });
    h1.end();

    await rec.caption('A second link, with a password — shown only while it is typed, and never again');
    await rec.click(card.getByRole('button', { name: 'New preview link…' }), { after: 0 });
    await dialog.getByRole('heading', { name: 'New preview link' }).waitFor({ timeout: 15_000 });
    await rec.click(dialog.getByLabel('Password (optional)'), { after: 200 });
    await page.keyboard.type(PASSWORD, { delay: 35 });
    await rec.hold(400);
    await rec.type(dialog.getByLabel('Title for the reviewer (optional)'), LOCKED, { delay: 30, after: 300 });
    await rec.click(dialog.getByRole('button', { name: 'Make link' }), { after: 0 });
    await dialog.getByRole('heading', { name: 'Preview link made' }).waitFor({ timeout: 30_000 });
    const locked = await dialog.getByLabel('Link').inputValue();
    await rec.hold(900);
    await rec.click(dialog.getByRole('button', { name: 'Done' }), { after: 500 });
    await rec.hover(card.getByTestId('preview-link').first(), 1000);
    await still('25-preview-links-two');

    // The reviewer: the first link, opened as its address alone opens it
    await rec.offCamera(async () => {
      await open(address);
      await page.getByText('This is a preview of a draft. It is not what is on the site.').waitFor({ timeout: 30_000 });
    });
    await rec.caption('What the reviewer opens — a page that says it is a preview of a draft, not the site');
    const h2 = rec.highlight('The preview page');
    rec.markPoster();
    await rec.hold(2000);
    await still('26-preview-page');
    await rec.caption('The draft, field by field as plain text — it is not the design of the site');
    await rec.moveToPoint(640, 420);
    await rec.scrollBy(430, 1400);
    await rec.hold(1400);
    await still('27-preview-page-fields');
    h2.end();

    const form = page.getByRole('region', { name: 'Your response' });
    await rec.offCamera(() => jump(page, form, 0.5));
    await rec.caption('The reviewer answers — looks good, needs changes, or just a comment');
    const h3 = rec.highlight('A response');
    await rec.click(form.getByText('Needs changes', { exact: true }), { after: 500 });
    await rec.type(form.getByLabel('Comment (optional)'), 'Step 6 still says to steep until 1:30. Should that be 2:00 now?', { delay: 18, after: 300 });
    await rec.type(form.getByLabel('Your name (optional)'), 'Sam, at the agency', { delay: 30, after: 500 });
    await still('28-preview-page-response');
    await rec.click(form.getByRole('button', { name: 'Send response' }), { after: 0 });
    await page.getByRole('heading', { name: 'Thank you' }).waitFor({ timeout: 30_000 });
    await rec.hold(1600);
    await still('29-preview-page-thanks');
    h3.end();

    await rec.offCamera(async () => {
      await open(locked);
      await page.getByRole('heading', { level: 1, name: 'This preview needs a password' }).waitFor({ timeout: 30_000 });
    });
    await rec.caption('With a password — the page asks first, and says nothing about the draft until it is right');
    await rec.hold(1200);
    await still('30-preview-page-password');
    await rec.click(page.getByLabel('Password', { exact: true }), { after: 200 });
    await page.keyboard.type(PASSWORD, { delay: 45 });
    await rec.hold(400);
    await rec.click(page.getByRole('button', { name: 'Open the preview' }), { after: 0 });
    await rec.offCamera(() => page.getByText('This is a preview of a draft. It is not what is on the site.').waitFor({ timeout: 30_000 }));
    await rec.hold(1500);

    await rec.offCamera(async () => {
      await page.goto(editor);
      await ready();
      await jump(page, card, 0.5);
    });
    await rec.caption('Back in the editor — each link says how often it was opened, and what came back');
    const h4 = rec.highlight('Views and responses');
    const row = card.getByTestId('preview-link').filter({ hasText: TITLE });
    await rec.hover(row, 1500);
    await still('31-preview-links-with-a-response');
    await rec.click(row.getByRole('button', { name: new RegExp(`Views and responses: ${TITLE}`) }), { after: 0 });
    await rec.offCamera(() => page.getByRole('list', { name: 'Views and responses' }).waitFor({ timeout: 30_000 }));
    await rec.caption('Views and responses — when it was opened, the verdict and the comment');
    await rec.hold(2400);
    await still('32-views-and-responses');
    h4.end();
  } finally {
    await rec.offCamera(async () => {
      await page.goto(`${ADMIN_URL}/content/pages`).catch(() => {});
      // Deleting a link stops it at once, with its views and responses
      await removeLinks().catch((e) => console.error(`delete the links of ${SLUG}: ${e.message}`));
      await tools.publishVersion(first).catch((e) => console.error(`put back ${SLUG}: ${e.message}`));
    });
  }
}
