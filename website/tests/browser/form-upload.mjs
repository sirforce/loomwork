#!/usr/bin/env node
/**
 * File uploads in forms (spec 081), in a real browser. Like ending-page.mjs, not part of `pnpm website:test`: it
 * borrows the Admin UI's Playwright.
 *
 *   pnpm website:build && node website/tests/browser/form-upload.mjs                 # www
 *   node website/tests/browser/form-upload.mjs --site nextjs|sveltekit|nuxt          # a built starter
 *   … --shots <dir>   where screenshots go (default: a temporary folder, printed)
 *
 * It starts the fixture CMS (which has the two-step form `upload-test`, with a required file on the second step,
 * and the forms API's upload route) and the built site with LOOMWORK_FORM_FILES=upload, then, at 1440px and 390px,
 * light and dark: chooses a file and sees progress, then its name and size; Send is held while it travels; sends,
 * and the fixture received the upload's object as the field's answer; Remove (with the keyboard) clears it and
 * returns focus to the input; a type outside the field's list and a file over 10 MB are refused before any
 * request; a refusal for too many uploads is shown at the field; and with JavaScript off the form posts multipart,
 * keeps the file when the step is shown again, and sends it. Any console error fails.
 *
 * What it relies on in a site's markup: the file input `[data-lw-upload="<field>"]`, the status line
 * `[data-lw-upload-status]`, `<progress data-lw-upload-progress>`, the button `[data-lw-upload-remove]`, and
 * `[data-lw-upload-attached]` for a file kept without JavaScript.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFixtureCms } from '../fixtures/cms-server.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const SITE = arg('site', 'www');
const SHOTS = arg('shots', mkdtempSync(join(tmpdir(), 'lw-form-upload-')));
const PORT = Number(arg('port', 4420));
mkdirSync(SHOTS, { recursive: true });

let chromium;
try {
  ({ chromium } = createRequire(join(ROOT, 'admin/package.json'))('@playwright/test'));
} catch {
  console.error('Playwright is not installed for the Admin UI (admin/node_modules/@playwright/test): nothing run.');
  process.exit(2);
}

/** How each site is started (already built). The form is at /forms/upload-test on all of them. */
const SITES = {
  www: { cwd: 'website', cmd: [process.execPath, 'dist/server/entry.mjs'], needs: 'website/dist/server/entry.mjs' },
  nextjs: { cwd: 'starters/nextjs', cmd: [process.execPath, 'node_modules/next/dist/bin/next', 'start', '--port', String(PORT + 1)], needs: 'starters/nextjs/.next/BUILD_ID' },
  sveltekit: { cwd: 'starters/sveltekit', cmd: [process.execPath, 'build'], needs: 'starters/sveltekit/build/index.js' },
  nuxt: { cwd: 'starters/nuxt', cmd: [process.execPath, '.output/server/index.mjs'], needs: 'starters/nuxt/.output/server/index.mjs' },
};
const site = SITES[SITE];
assert.ok(site, `unknown --site ${SITE}`);
assert.ok(existsSync(join(ROOT, site.needs)), `${site.needs} not found: build ${SITE} first`);

const cms = await startFixtureCms({ port: PORT });
const base = `http://127.0.0.1:${PORT + 1}`;
const child = spawn(site.cmd[0], site.cmd.slice(1), {
  cwd: join(ROOT, site.cwd),
  env: {
    PATH: process.env.PATH,
    HOST: '127.0.0.1',
    NITRO_HOST: '127.0.0.1',
    PORT: String(PORT + 1),
    NITRO_PORT: String(PORT + 1),
    NODE_ENV: 'production',
    ORIGIN: base,
    SITE_URL: base,
    LOOMWORK_API_URL: cms.url,
    LOOMWORK_READ_TOKEN: cms.token,
    LOOMWORK_FORM_FILES: 'upload',
    // SvelteKit's Node adapter refuses bodies over 512 KB unless told otherwise; the site's own cap is the bound
    BODY_SIZE_LIMIT: 'Infinity',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (d) => (serverLog += d));
child.stderr.on('data', (d) => (serverLog += d));
let browser;
let lastPage;
const stop = async () => {
  await browser?.close().catch(() => {});
  child.kill();
  await cms.close();
};
for (let i = 0; ; i++) {
  if (child.exitCode !== null || i > 150) {
    await stop();
    throw new Error(`${SITE} did not start:\n${serverLog}`);
  }
  try {
    await fetch(`${base}/robots.txt`);
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 200));
  }
}

const PAGE = '/forms/upload-test';
const FORM = 'form[data-lw-form="upload-test"], [data-form="upload-test"] form';
const ENDING = '[data-lw-ending]:not([hidden]), .form-ending';
const WORDS = {
  tooLarge: 'This file is larger than 10 MB. Please choose a smaller one.',
  type: 'This type of file is not accepted here.',
  rate: 'Too many uploads from your network. Please wait a few minutes and try again.',
  wait: 'Please wait until the file has finished uploading.',
};
const PDF = { name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(300 * 1024, 1) };
let checks = 0;
const ok = (what) => (checks++, console.log(`  ok  ${what}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(context, problems) {
  await context.route(/^https:\/\/samples\.loomwork\.local\//, (r) => r.abort());
  const page = await context.newPage();
  lastPage = page;
  page.on('console', (m) => {
    // artefacts of the fixture (see ending-page.mjs): media over http against the https-only policy, the placeholder host
    if (m.text().includes(`${cms.url}/media/`) && /Content Security Policy/.test(m.text())) return;
    if (/^https:\/\/samples\.loomwork\.local\//.test(m.location()?.url ?? '')) return;
    // a refusal the test asked for: the browser logs every 4xx and 502 answer of the upload route
    if (/\/files\?field=/.test(m.location()?.url ?? '') && /status of (4\d\d|502)/.test(m.text())) return;
    if (m.type() === 'error' || (m.type() === 'warning' && /hydrat|mismatch/i.test(m.text()))) problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return page;
}

/** Open the form, wait for its script (it reports a view), fill step one and go on to the step with the file. */
async function toFileStep(page, { script = true } = {}) {
  const taken = script ? page.waitForRequest((r) => /\/api\/forms\/upload-test\/events/.test(r.url()), { timeout: 15_000 }).catch(() => null) : null;
  await page.goto(`${base}${PAGE}`);
  await taken;
  const form = page.locator(FORM).first();
  await form.locator('[name="name"]').fill('Ada Lovelace');
  await form.locator('[name="email"]').fill('ada@example.com');
  await form.locator('button[type="submit"]').click();
  const input = page.locator(`${FORM.split(', ').map((f) => `${f} [data-lw-upload="resume"]`).join(', ')}`).first();
  await input.waitFor({ state: 'visible', timeout: 15_000 });
  return { form: page.locator(FORM).first(), input };
}
/** Requests for an uploaded file itself: there must never be one. */
const fetched = [];
const uploadRequests = (page) => {
  const seen = [];
  page.on('request', (r) => {
    if (/\/api\/forms\/upload-test\/files/.test(r.url())) seen.push(r.url());
    if (/form-uploads\//.test(r.url())) fetched.push(r.url());
  });
  return seen;
};
const status = (page) => page.locator('[data-lw-upload-status]').first();
/**
 * Is the upload's address shown, linked or loaded anywhere on the page? (It may sit in the state the form's script
 * starts from, as it sits in the script's memory after an upload: it is the answer the script sends back.)
 */
const addressShown = (page) =>
  page.evaluate(() => {
    const inText = /form-uploads\//.test(document.body.innerText);
    const linked = [...document.querySelectorAll('[href], [src], [action], [poster], [srcset]')].some((el) => ['href', 'src', 'action', 'poster', 'srcset'].some((a) => /form-uploads\//.test(el.getAttribute(a) ?? '')));
    return inText || linked;
  });

browser = await chromium.launch();
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const colorScheme of ['light', 'dark']) {
      const name = `${SITE}-${width}-${colorScheme}`;
      const problems = [];
      const context = await browser.newContext({ viewport: { width, height }, colorScheme });
      const page = await open(context, problems);
      const requests = uploadRequests(page);

      console.log(`${name}: choose a file, see it travel, send`);
      cms.refuseUploads(null);
      let { form, input } = await toFileStep(page);
      assert.match((await page.locator('label', { has: page.locator('xpath=self::*[@for]') }).filter({ hasText: 'Résumé' }).first().textContent()) ?? '', /Résumé\s*\*/, 'the input keeps its label and its required mark');
      assert.equal(await input.getAttribute('name'), 'resume');
      assert.equal(await input.getAttribute('accept'), 'application/pdf,image/png');
      // hold the upload back a little, to see it travel
      await page.route('**/api/forms/upload-test/files*', async (r) => {
        await sleep(1500);
        await r.continue();
      });
      const before = cms.state.uploads.length;
      await input.setInputFiles(PDF);
      await page.waitForFunction(() => /^Uploading resume\.pdf… \d+%$/.test(document.querySelector('[data-lw-upload-status]')?.textContent ?? ''), null, { timeout: 5000 });
      assert.equal(await page.locator('[data-lw-upload-progress]').first().isVisible(), true, 'the progress bar shows while the file travels');
      assert.equal(await status(page).getAttribute('aria-live'), 'polite', 'progress is announced');
      // Send is held while the file travels
      const submissionsBefore = cms.state.submissions.length;
      await form.locator('[name="message"]').fill('Hello from a browser test.');
      // pressed from the keyboard: the Nuxt and SvelteKit starters mark the button aria-disabled while a file travels
      // (it still takes the press and says why), and Playwright's click would wait for that mark to go
      await form.locator('button[type="submit"]').focus();
      await page.keyboard.press('Enter');
      await page.getByText(WORDS.wait).first().waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(cms.state.submissions.length, submissionsBefore, 'nothing is sent while the file travels');
      ok('progress is shown and announced; Send is held while the file travels');
      await page.waitForFunction(() => document.querySelector('[data-lw-upload-status]')?.textContent === 'resume.pdf (300 KB)', null, { timeout: 15_000 });
      await page.unroute('**/api/forms/upload-test/files*');
      assert.equal(await page.getByText(WORDS.wait).first().isVisible().catch(() => false), false, 'the request to wait goes when the file has arrived');
      assert.equal(await page.locator('[data-lw-upload-progress]').first().isVisible(), false, 'the progress bar goes when the file has arrived');
      const remove = page.locator('[data-lw-upload-remove]').first();
      assert.equal(await remove.isVisible(), true);
      assert.ok((await remove.boundingBox()).height >= 44, 'Remove is at least 44px high');
      assert.equal(cms.state.uploads.length, before + 1, 'the fixture received one upload');
      const received = cms.state.uploads.at(-1);
      assert.equal(received.field, 'resume');
      assert.ok(received.visitorIp || received.forwardedFor, 'the visitor’s address travels with the upload, for the API’s per-visitor limit');
      assert.deepEqual(received.parts.map((x) => [x.name, x.filename, x.size]), [['file', 'resume.pdf', PDF.buffer.length]], 'the site passed on the one file and nothing else');
      assert.equal(await addressShown(page), false, 'the upload’s address is neither shown nor linked');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no horizontal scrolling');
      await input.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: join(SHOTS, `${name}-chosen.png`) });
      ok(`the name and size are shown, Remove is there (screenshot ${name}-chosen.png)`);
      await form.locator('button[type="submit"]').click();
      await page.locator(ENDING).first().waitFor({ state: 'visible', timeout: 15_000 });
      assert.match((await page.locator(ENDING).first().textContent()) ?? '', /Application received/);
      const sent = cms.state.submissions.at(-1);
      assert.equal(sent.form, 'upload-test');
      assert.deepEqual(sent.body.answers.resume, received.upload, 'the fixture received the upload’s object as the field’s answer');
      assert.equal(sent.body.answers.email, 'ada@example.com');
      ok('sent: the upload’s object is the field’s answer');

      console.log(`${name}: Remove, with the keyboard`);
      ({ form, input } = await toFileStep(page));
      await input.setInputFiles(PDF);
      await page.waitForFunction(() => document.querySelector('[data-lw-upload-status]')?.textContent === 'resume.pdf (300 KB)', null, { timeout: 15_000 });
      await page.locator('[data-lw-upload-remove]').first().focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => !(document.querySelector('[data-lw-upload-status]')?.textContent ?? '').trim(), null, { timeout: 5000 });
      assert.equal(await page.locator('[data-lw-upload-remove]').first().isVisible(), false, 'Remove goes with the file');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-lw-upload')), 'resume', 'focus returns to the file input');
      const held = cms.state.submissions.length;
      await form.locator('[name="message"]').fill('Hello again.');
      await form.locator('button[type="submit"]').click();
      await page.waitForFunction(() => document.querySelector('[data-lw-upload="resume"]')?.getAttribute('aria-invalid') === 'true', null, { timeout: 5000 });
      assert.equal(cms.state.submissions.length, held, 'a required file that was removed stops the form');
      ok('Remove clears the file, returns focus to the input, and the required field stops the form');

      console.log(`${name}: refusals`);
      ({ form, input } = await toFileStep(page));
      const sentBefore = requests.length;
      await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('plain text') });
      await page.getByText(WORDS.type).first().waitFor({ state: 'visible', timeout: 5000 });
      await input.setInputFiles({ name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 1) });
      await page.getByText(WORDS.tooLarge).first().waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(requests.length, sentBefore, 'a wrong type and a file over 10 MB are refused before any request');
      assert.equal(await input.getAttribute('aria-invalid'), 'true', 'the error is at the field');
      ok('a wrong type and a file over 10 MB are refused before any request');
      cms.refuseUploads({ status: 429 });
      await input.setInputFiles(PDF);
      await page.getByText(WORDS.rate).first().waitFor({ state: 'visible', timeout: 15_000 });
      assert.equal(await page.locator('[data-lw-upload-remove]').first().isVisible(), false);
      await input.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: join(SHOTS, `${name}-error.png`) });
      cms.refuseUploads({ status: 500, message: 'S3 AccessDenied at /srv/api/uploads.ts' });
      await input.setInputFiles(PDF);
      await page.getByText('The file could not be uploaded. Please try again.').first().waitFor({ state: 'visible', timeout: 15_000 });
      assert.doesNotMatch(await page.content(), /AccessDenied|srv\/api/, 'nothing of the API’s insides is shown');
      cms.refuseUploads(null);
      ok(`too many uploads and a failure of the API are said at the field, in plain words (screenshot ${name}-error.png)`);
      await context.close();

      console.log(`${name}: without JavaScript`);
      // (reduced motion, as in ending-page.mjs: with scripts off, smooth scrolling keeps Playwright waiting)
      const plain = await browser.newContext({ viewport: { width, height }, colorScheme, javaScriptEnabled: false, reducedMotion: 'reduce' });
      const noJs = await open(plain, problems);
      uploadRequests(noJs);
      const uploadsBefore = cms.state.uploads.length;
      const submissions = cms.state.submissions.length;
      ({ form, input } = await toFileStep(noJs, { script: false }));
      assert.equal(await form.getAttribute('enctype'), 'multipart/form-data', 'the form posts multipart');
      // the file, but not the required message: the step comes back, and keeps the file
      await input.setInputFiles(PDF);
      await form.locator('button[type="submit"]').click();
      const attached = noJs.locator('[data-lw-upload-attached]').first();
      await attached.waitFor({ state: 'visible', timeout: 15_000 });
      assert.match((await attached.textContent()) ?? '', /Attached: resume\.pdf \(300 KB\)/);
      assert.equal(cms.state.uploads.length, uploadsBefore + 1, 'the file was uploaded with the post');
      assert.equal(cms.state.submissions.length, submissions, 'the form was not sent: the message is missing');
      assert.equal(await addressShown(noJs), false, 'the upload’s address is neither shown nor linked');
      await attached.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await noJs.screenshot({ path: join(SHOTS, `${name}-no-js-attached.png`) });
      ok(`the step comes back with the file attached (screenshot ${name}-no-js-attached.png)`);
      form = noJs.locator(FORM).first();
      await form.locator('[name="message"]').fill('Hello without JavaScript.');
      await form.locator('button[type="submit"]').click();
      await noJs.locator(ENDING).first().waitFor({ state: 'visible', timeout: 15_000 });
      assert.equal(cms.state.uploads.length, uploadsBefore + 1, 'the file was not uploaded a second time');
      const last = cms.state.submissions.at(-1);
      assert.deepEqual(last.body.answers.resume, cms.state.uploads.at(-1).upload, 'the fixture received the upload’s object as the field’s answer');
      assert.equal(last.body.answers.message, 'Hello without JavaScript.');
      ok('sent without JavaScript: the upload’s object is the field’s answer');
      await plain.close();

      assert.deepEqual(fetched, [], 'the browser never asked for an uploaded file');
      assert.deepEqual(problems, [], `console errors in ${name}`);
      ok('no console errors');
    }
  }
  console.log(`\n${SITE}: ${checks} checks passed. Screenshots: ${SHOTS}`);
} catch (e) {
  // what the page looked like when it failed
  await lastPage?.screenshot({ path: join(SHOTS, `${SITE}-failure.png`) }).catch(() => {});
  console.error('message region:', await lastPage?.evaluate(() => [...document.querySelectorAll('[role=alert], .form-message, [data-lw-upload-status]')].map((e) => e.className + '=' + e.textContent).join(' | ')).catch(() => ''));
  console.error(`\n${SITE}: FAILED after ${checks} checks\n`, e, serverLog ? `\n--- server log ---\n${serverLog.slice(-3000)}` : '');
  process.exitCode = 1;
} finally {
  await stop();
}
