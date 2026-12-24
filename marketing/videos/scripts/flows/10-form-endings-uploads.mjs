/**
 * 10 · Forms that take files and end well (specs 080 to 082): a "Join the team" form on the Loomwork site with a
 * résumé field. The ending gets rich content with the visitor's answers and a button; on the site a PDF is
 * uploaded and the form sent; the entry and its file are in the inbox. The form ("Marketing demo") and one marked
 * entry stay, as in 03. Stills go to marketing/screenshots/079-082/.
 */
import { ADMIN_URL, SITE } from '../lib/config.mjs';
import { envHeaders, useTenant } from '../lib/session.mjs';
import { stills } from '../lib/still.mjs';

export const video = {
  id: '10',
  dir: '10-form-endings-uploads',
  slug: 'form-endings-uploads',
  kicker: 'Forms',
  title: 'Forms that take files, and end with something useful',
  subtitle: 'Real file uploads on every starter, endings with the visitor’s own answers and a button, and the file in the inbox.',
};

const KEY = 'join-the-team';
const NAME = 'Marketing demo';
const EMAIL = 'marketing-demo@example.com';
const DEFINITION = {
  version: 1,
  layout: 'single',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'role', type: 'dropdown', label: 'Role', required: true, options: [{ label: 'Developer advocate', value: 'advocate' }, { label: 'Documentation writer', value: 'writer' }, { label: 'Support engineer', value: 'support' }] },
    { key: 'resume', type: 'file', label: 'Résumé (PDF)', required: true, accept: ['application/pdf'], help: 'PDF, up to 10 MB' },
    { key: 'message', type: 'long_text', label: 'Anything else?' },
  ],
  endings: [{ id: 'end-thanks', title: 'Thank you', message: 'We have your application.' }],
};
/** A one-page PDF, small and valid */
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

export async function record({ rec, page, api }) {
  const { environmentId } = await useTenant(api, 'loomwork');
  const H = envHeaders(environmentId);
  const still = stills(rec, page, '079-082');
  // The same form on every run: made once, put back to its starting definition
  let form = (await (await api.get('/api/forms?page_size=100')).json()).data.find((f) => f.key === KEY);
  if (!form) {
    const made = await api.post('/api/forms', { headers: H, data: { key: KEY, name: 'Join the team', definition: DEFINITION } });
    if (!made.ok()) throw new Error(`create form: HTTP ${made.status()} ${(await made.text()).slice(0, 300)}`);
    form = (await made.json()).data;
  } else {
    const r = await api.patch(`/api/forms/${form.id}/`, { headers: H, data: { definition: DEFINITION } });
    if (!r.ok()) throw new Error(`reset form: HTTP ${r.status()} ${(await r.text()).slice(0, 300)}`);
  }
  const base = `${ADMIN_URL}/content/forms/${form.id}`;

  await rec.goto(base);
  await page.getByText('Résumé (PDF)').first().waitFor();
  await rec.start();
  await rec.caption('A form with a file field — here, a résumé as a PDF of up to 10 MB');
  const h1 = rec.highlight('File field');
  await rec.click(page.getByText('Résumé (PDF)').first(), { after: 1800 });
  await still('20-form-builder-file-field');
  h1.end();

  await rec.caption('Endings — what the visitor sees after sending, chosen by their answers');
  const h2 = rec.highlight('Ending editor');
  const rail = page.getByRole('list', { name: 'Endings' });
  await rec.click(rail.locator('button[aria-pressed]').first(), { after: 1200 });
  const props = page.getByRole('complementary', { name: 'Properties' });
  const content = props.getByRole('textbox', { name: /content/i }).first();
  await rec.caption('Rich content with their own answers merged in, and a button');
  await rec.click(content, { after: 300 });
  await page.keyboard.type('Thanks, {name}. We have your résumé for {role} and will write to {email} within a week.', { delay: 28 });
  await rec.hold(600);
  // The address first: a label without one is a problem the builder points out at once
  await rec.type(props.getByRole('textbox', { name: /button url or path/i }), '/built-with-loomwork', { delay: 40 });
  await rec.type(props.getByRole('textbox', { name: /button label/i }), 'See how Loomwork is built', { delay: 40, after: 900 });
  const preview = props.getByRole('region', { name: /preview/i });
  await rec.hover(preview, 1800);
  rec.markPoster();
  await still('21-ending-editor');
  h2.end();
  await rec.caption('Or send them to a page of the site, with the result shown there');
  const after = props.getByRole('radiogroup', { name: /after sending/i });
  await rec.hover(after.getByRole('radio', { name: /go to a page/i }), 1800);
  await still('22-ending-after-sending');

  await rec.offCamera(async () => {
    await page.getByText(/draft saved|up to date/i).first().waitFor({ timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const r = await api.post(`/api/forms/${form.id}/publish`, { headers: H, data: {} });
    if (!r.ok()) throw new Error(`publish: HTTP ${r.status()} ${(await r.text()).slice(0, 300)}`);
    await page.goto(`${SITE.www}/forms/${KEY}`);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.getByLabel(/Your name/).first().waitFor({ timeout: 30_000 });
  });
  const started = Date.now();
  const site = page.locator(`form[data-lw-form="${KEY}"], [data-form="${KEY}"] form`).first();
  await rec.caption('On the site — the published form, on the Loomwork site itself');
  const h3 = rec.highlight('Upload on the site');
  await rec.type(site.getByLabel(/Your name/).first(), NAME, { delay: 50 });
  await rec.type(site.getByLabel(/^Email/).first(), EMAIL, { delay: 30 });
  await site.getByLabel(/^Role/).first().selectOption('advocate');
  await rec.hover(site.getByLabel(/^Role/).first(), 700);
  const input = site.locator('[data-lw-upload="resume"]').first();
  await rec.caption('The file goes up through the site’s own server, checked for type and size');
  await rec.hover(input, 500);
  await input.setInputFiles({ name: 'resume-marketing-demo.pdf', mimeType: 'application/pdf', buffer: PDF });
  await page.locator('[data-lw-upload-remove]').first().waitFor({ state: 'visible', timeout: 20_000 });
  await rec.hold(1800);
  await still('23-site-file-attached');
  const wait = 8000 - (Date.now() - started);
  if (wait > 0) await rec.hold(wait);
  await rec.click(site.locator('button[type="submit"]').last(), { after: 0 });
  const ending = page.locator('[data-lw-ending]:not([hidden]), .form-ending').first();
  await ending.waitFor({ state: 'visible', timeout: 30_000 });
  await rec.scrollTo(ending);
  await rec.caption('The ending — their name, their role and their address, and the button');
  await rec.hold(2800);
  await still('24-site-ending');
  h3.end();

  await rec.offCamera(async () => {
    await page.goto(`${base}/entries`);
    await page.getByText(NAME).first().waitFor({ timeout: 30_000 });
    await page.waitForLoadState('networkidle').catch(() => {});
  });
  await rec.caption('In the inbox — the entry, with the file attached');
  const h4 = rec.highlight('File in the inbox');
  await rec.click(page.getByText(NAME).first(), { after: 0 });
  await rec.offCamera(async () => {
    await page.getByText(/resume-marketing-demo\.pdf/).first().waitFor({ timeout: 30_000 });
    await page.waitForLoadState('networkidle').catch(() => {});
  });
  await rec.hover(page.getByText(/resume-marketing-demo\.pdf/).first(), 1600);
  await rec.caption('Files are downloaded through the API, and unsent uploads are cleaned up daily');
  await rec.hold(2400);
  await still('25-entry-with-file');
  h4.end();
}
