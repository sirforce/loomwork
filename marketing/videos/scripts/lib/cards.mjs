/**
 * Title cards, end cards, lower-third captions and the square/vertical frames, drawn as HTML in Loomwork's
 * brand (brand/tokens.json; Space Grotesk and Inter from @fontsource, both OFL) and screenshot to PNG. ffmpeg
 * then lays them over the recording, so no font support is needed in ffmpeg itself.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BRAND, REPO_ROOT } from './config.mjs';

const require = createRequire(import.meta.url);
const font = (pkg, file) => pathToFileURL(resolve(dirname(require.resolve(`${pkg}/package.json`)), 'files', file)).href;
const MARK = readFileSync(resolve(REPO_ROOT, 'brand/logo/mark-dark.svg'), 'utf8');

export const FORMATS = {
  '16x9': { width: 1920, height: 1080 },
  '1x1': { width: 1080, height: 1080 },
  '9x16': { width: 1080, height: 1920 },
};

/** Where the 16:9 recording sits inside the square and vertical frames (scaled to 1080 wide: 1080×608). */
export const VIDEO_BOX = {
  '1x1': { x: 0, y: 176, width: 1080, height: 608 },
  '9x16': { x: 0, y: 500, width: 1080, height: 911, crop: { width: 1280, height: 1080 } },
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const HEAD = () => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:'Space Grotesk';font-weight:700;src:url(${font('@fontsource/space-grotesk', 'space-grotesk-latin-700-normal.woff2')})}
@font-face{font-family:'Space Grotesk';font-weight:500;src:url(${font('@fontsource/space-grotesk', 'space-grotesk-latin-500-normal.woff2')})}
@font-face{font-family:'Inter';font-weight:400;src:url(${font('@fontsource/inter', 'inter-latin-400-normal.woff2')})}
@font-face{font-family:'Inter';font-weight:600;src:url(${font('@fontsource/inter', 'inter-latin-600-normal.woff2')})}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:transparent;font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased}
.night{background:${BRAND.night};color:#fff}
.mark{display:inline-block}
.mark svg{width:100%;height:100%;display:block}
.word{font-family:'Space Grotesk';font-weight:700;letter-spacing:-.01em}
.kicker{font-family:'Space Grotesk';font-weight:500;color:${BRAND.saffronOnDark};text-transform:uppercase;letter-spacing:.14em}
.title{font-family:'Space Grotesk';font-weight:700;line-height:1.05;letter-spacing:-.02em}
.sub{color:${BRAND.mutedOnDark};line-height:1.35}
.threads{position:absolute;inset:0;overflow:hidden;opacity:.32}
.threads i{position:absolute;display:block;border-radius:999px}
</style></head><body>`;

function threads(w, h) {
  // Decorative warp (indigo) and weft (saffron) threads at the edge of the card
  const out = [];
  for (let i = 0; i < 6; i++)
    out.push(`<i style="left:${w - 70 - i * 46}px;top:-40px;width:22px;height:${h + 80}px;background:${BRAND.indigoOnDark}"></i>`);
  for (let i = 0; i < 5; i++)
    out.push(`<i style="left:${w - 360}px;top:${70 + i * 46}px;width:400px;height:22px;background:${BRAND.saffronOnDark}"></i>`);
  return `<div class="threads">${out.join('')}</div>`;
}

function logo(size) {
  return `<span style="display:inline-flex;align-items:center;gap:${size * 0.4}px"><span class="mark" style="width:${size}px;height:${size}px">${MARK}</span><span class="word" style="font-size:${size * 0.82}px">loomwork</span></span>`;
}

export function titleCardHtml(format, { kicker, title, subtitle }) {
  const { width: w, height: h } = FORMATS[format];
  const s = format === '16x9' ? 1 : format === '1x1' ? 0.82 : 0.92;
  const pad = format === '16x9' ? 140 : 90;
  return `${HEAD()}<div class="night" style="position:relative;width:${w}px;height:${h}px;padding:${pad}px;display:flex;flex-direction:column;justify-content:${format === '9x16' ? 'center' : 'center'}">
${threads(w, h)}
<div style="position:relative;margin-bottom:${56 * s}px">${logo(56 * s)}</div>
<div class="kicker" style="position:relative;font-size:${28 * s}px;margin-bottom:${22 * s}px">${esc(kicker)}</div>
<div class="title" style="position:relative;font-size:${(format === '16x9' ? 96 : 84) * s}px;max-width:${w - pad * 2 - (format === '16x9' ? 260 : 0)}px">${esc(title)}</div>
<div class="sub" style="position:relative;font-size:${36 * s}px;margin-top:${30 * s}px;max-width:${w - pad * 2 - (format === '16x9' ? 400 : 0)}px">${esc(subtitle)}</div>
</div></body></html>`;
}

export function endCardHtml(
  format,
  { line = 'Open-source headless CMS', url = 'loomwork.link', note = 'AGPL-3.0 server · MIT clients and starters' } = {},
) {
  const { width: w, height: h } = FORMATS[format];
  const s = format === '16x9' ? 1 : 0.8;
  return `${HEAD()}<div class="night" style="position:relative;width:${w}px;height:${h}px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:60px">
${threads(w, h)}
<div style="position:relative">${logo(110 * s)}</div>
<div class="title" style="position:relative;font-size:${58 * s}px;margin-top:${44 * s}px">${esc(line)}</div>
<div class="word" style="position:relative;font-size:${64 * s}px;margin-top:${28 * s}px;color:${BRAND.saffronOnDark}">${esc(url)}</div>
<div class="sub" style="position:relative;font-size:${26 * s}px;margin-top:${36 * s}px">${esc(note)}</div>
</div></body></html>`;
}

/** A caption. 16:9: a lower third over the recording. Square/vertical: text in the band under the video. */
export function captionHtml(format, text, { step } = {}) {
  const { width: w, height: h } = FORMATS[format];
  const [head, ...rest] = String(text).split(' — ');
  const body = rest.join(' — ');
  const stepHtml = step
    ? `<span style="display:inline-block;background:${BRAND.saffron};color:${BRAND.night};font-family:'Space Grotesk';font-weight:700;border-radius:8px;padding:2px 12px;margin-right:14px">${esc(step)}</span>`
    : '';
  if (format === '16x9') {
    return `${HEAD()}<div style="position:relative;width:${w}px;height:${h}px">
<div style="position:absolute;left:56px;bottom:56px;max-width:1240px;background:rgba(20,22,43,.94);border-left:10px solid ${BRAND.saffron};border-radius:14px;padding:24px 34px;color:#fff;box-shadow:0 10px 40px rgba(0,0,0,.35)">
<div class="word" style="font-size:40px;line-height:1.2">${stepHtml}${esc(head)}</div>
${body ? `<div style="font-size:29px;line-height:1.35;margin-top:8px;color:${BRAND.mutedOnDark}">${esc(body)}</div>` : ''}
</div></div></body></html>`;
  }
  const box = VIDEO_BOX[format];
  const top = box.y + box.height + (format === '1x1' ? 28 : 64);
  const fs = format === '1x1' ? 40 : 52;
  return `${HEAD()}<div style="position:relative;width:${w}px;height:${h}px">
<div style="position:absolute;left:60px;right:60px;top:${top}px;color:#fff">
<div class="word" style="font-size:${fs}px;line-height:1.15">${stepHtml}${esc(head)}</div>
${body ? `<div style="font-size:${fs * 0.66}px;line-height:1.35;margin-top:${fs * 0.3}px;color:${BRAND.mutedOnDark}">${esc(body)}</div>` : ''}
</div></div></body></html>`;
}

/** Background of the square and vertical cuts: Night, the logo and the video's title above the recording. */
export function frameHtml(format, { kicker, title }) {
  const { width: w, height: h } = FORMATS[format];
  const box = VIDEO_BOX[format];
  const v = format === '9x16';
  return `${HEAD()}<div class="night" style="position:relative;width:${w}px;height:${h}px">
<div style="position:absolute;left:60px;right:60px;top:${v ? 110 : 40}px">
<div style="margin-bottom:${v ? 40 : 18}px">${logo(v ? 54 : 40)}</div>
${v ? `<div class="kicker" style="font-size:26px;margin-bottom:14px">${esc(kicker)}</div>` : ''}
<div class="title" style="font-size:${v ? 58 : 0}px;${v ? '' : 'display:none'}">${esc(title)}</div>
</div>
<div style="position:absolute;left:${box.x}px;top:${box.y - 3}px;width:${box.width}px;height:${box.height + 6}px;background:${BRAND.saffron}"></div>
<div style="position:absolute;left:60px;right:60px;bottom:${v ? 90 : 26}px;display:flex;justify-content:space-between;color:${BRAND.mutedOnDark};font-size:${v ? 30 : 24}px">
<span>Open-source headless CMS</span><span class="word" style="color:${BRAND.saffronOnDark}">loomwork.link</span></div>
</div></body></html>`;
}

/** Render HTML to a PNG of the format's size (transparent where the HTML is). */
export async function renderPng(browser, format, html, file) {
  const { width, height } = FORMATS[format];
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  // Loaded from a file so the @fontsource files (file: URLs) are allowed
  const htmlFile = file.replace(/\.png$/, '.html');
  writeFileSync(htmlFile, html);
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file, omitBackground: true });
  await page.close();
}
