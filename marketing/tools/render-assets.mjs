#!/usr/bin/env node
/**
 * Loomwork social and OG images.
 *
 * Writes SVG sources to marketing/assets/svg/ and renders PNGs to
 * marketing/assets/png/ with sharp (Apache-2.0).
 *
 * Colors and taglines come from brand/tokens.json; the mark's shapes are copied
 * from brand/logo/mark-dark.svg and mark-light.svg.
 *
 * Usage (from the repo root):
 *   node marketing/tools/render-assets.mjs
 *
 * sharp is resolved from marketing/tools/node_modules (after `npm install` in
 * marketing/tools) or from SHARP_DIR, e.g. a pnpm store folder:
 *   SHARP_DIR=node_modules/.pnpm/sharp@0.34.5/node_modules/sharp node marketing/tools/render-assets.mjs
 *
 * Fonts: the brand faces are Space Grotesk (display) and Inter (body). The SVGs
 * name them first, with Helvetica Neue / Arial / sans-serif as fallbacks. If the
 * brand fonts are not installed where the PNGs are rendered, the fallback is used.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const tokens = JSON.parse(readFileSync(join(root, 'brand', 'tokens.json'), 'utf8'));
const C = Object.fromEntries(Object.entries(tokens.color).map(([k, v]) => [k, v.value]));
const T = tokens.tagline;

const DISPLAY = "'Space Grotesk', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const BODY = "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";

/** Inner shapes of a brand mark file (everything between the <svg> tags). */
function markInner(file) {
  const svg = readFileSync(join(root, 'brand', 'logo', file), 'utf8');
  return svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
}
const MARK = { dark: markInner('mark-dark.svg'), light: markInner('mark-light.svg') };

/** The 120×120 mark placed at (x, y) with the given size. */
const mark = (theme, x, y, size) =>
  `<g transform="translate(${x} ${y}) scale(${size / 120})">${MARK[theme]}</g>`;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Background threads: a few thin warp (vertical) and weft (horizontal) lines at
 * low opacity, echoing the mark without competing with it.
 */
function threads(w, h, theme, { fromX = 0 } = {}) {
  const warp = theme === 'dark' ? C['warp-indigo-on-dark'] : C['warp-indigo'];
  const weft = theme === 'dark' ? C['weft-saffron-on-dark'] : C['weft-saffron'];
  const out = [];
  const step = 56;
  for (let x = fromX + step / 2, i = 0; x < w; x += step, i++) {
    out.push(`<rect x="${x.toFixed(1)}" y="0" width="6" height="${h}" rx="3" fill="${warp}" opacity="${i % 3 === 0 ? 0.16 : 0.07}"/>`);
  }
  for (let y = step / 2, i = 0; y < h; y += step, i++) {
    out.push(`<rect x="${fromX}" y="${y.toFixed(1)}" width="${w - fromX}" height="6" rx="3" fill="${weft}" opacity="${i % 4 === 1 ? 0.14 : 0.05}"/>`);
  }
  return `<g aria-hidden="true">${out.join('')}</g>`;
}

const text = (x, y, size, fill, content, { family = DISPLAY, weight = 700, anchor = 'start', spacing = 0 } = {}) =>
  `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ''}>${esc(content)}</text>`;

/** Rounded "pill" label. */
function pill(x, y, label, theme, size = 22) {
  const w = Math.round(label.length * size * 0.58 + size * 1.6);
  const h = Math.round(size * 1.9);
  const stroke = theme === 'dark' ? C['muted-on-dark'] : C.muted;
  const fill = theme === 'dark' ? C['muted-on-dark'] : C.muted;
  return {
    w,
    svg: `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="none" stroke="${stroke}" stroke-opacity="0.55" stroke-width="2"/>` +
      text(x + w / 2, y + h / 2 + size * 0.36, size, fill, label, { family: BODY, weight: 500, anchor: 'middle' }),
  };
}

function pills(x, y, labels, theme, size, gap = 14) {
  let cx = x;
  return labels.map((l) => { const p = pill(cx, y, l, theme, size); cx += p.w + gap; return p.svg; }).join('');
}

const doc = (w, h, title, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">\n<title>${esc(title)}</title>\n${body}\n</svg>\n`;

const FACTS = ['Open source · AGPL-3.0', 'Self-hosted', 'Headless CMS'];

const assets = [
  {
    name: 'og-1200x630',
    w: 1200, h: 630,
    use: 'Open Graph / LinkedIn / X summary_large_image card',
    svg: (w, h) => doc(w, h, `loomwork: ${T.primary}`, [
      `<rect width="${w}" height="${h}" fill="${C.night}"/>`,
      threads(w, h, 'dark', { fromX: 760 }),
      `<rect x="0" y="0" width="760" height="${h}" fill="${C.night}"/>`,
      `<rect x="760" y="0" width="${w - 760}" height="${h}" fill="url(#fade)"/>`,
      `<defs><linearGradient id="fade" x1="0" x2="1"><stop offset="0" stop-color="${C.night}" stop-opacity="1"/><stop offset="0.5" stop-color="${C.night}" stop-opacity="0"/></linearGradient></defs>`,
      mark('dark', 850, 185, 260),
      mark('dark', 80, 80, 64),
      text(160, 128, 44, C.white, 'loomwork', { spacing: -0.5 }),
      text(80, 290, 64, C.white, 'Weave your content.', { spacing: -1 }),
      text(80, 370, 64, C['weft-saffron-on-dark'], 'Ship it anywhere.', { spacing: -1 }),
      text(80, 440, 28, C['muted-on-dark'], 'The open-source headless CMS you run yourself.', { family: BODY, weight: 400 }),
      pills(80, 500, FACTS, 'dark', 22),
    ].join('\n')),
  },
  {
    name: 'square-1080x1080',
    w: 1080, h: 1080,
    use: 'Instagram / LinkedIn square post',
    svg: (w, h) => doc(w, h, `loomwork: ${T.developer}`, [
      `<rect width="${w}" height="${h}" fill="${C.linen}"/>`,
      threads(w, h, 'light'),
      `<rect x="90" y="90" width="${w - 180}" height="${h - 180}" rx="40" fill="${C.white}" stroke="${C.border}" stroke-width="2"/>`,
      mark('light', 390, 190, 300),
      text(w / 2, 600, 64, C.ink, 'loomwork', { anchor: 'middle', spacing: -1 }),
      text(w / 2, 700, 52, C['warp-indigo'], 'Model once.', { anchor: 'middle', spacing: -0.5 }),
      text(w / 2, 770, 52, C.ink, 'Deliver everywhere.', { anchor: 'middle', spacing: -0.5 }),
      text(w / 2, 860, 28, C.muted, 'Open-source headless CMS · AGPL-3.0 · Self-hosted', { family: BODY, weight: 400, anchor: 'middle' }),
    ].join('\n')),
  },
  {
    name: 'x-header-1500x500',
    w: 1500, h: 500,
    use: 'X profile header (keep text out of the bottom-left avatar area)',
    svg: (w, h) => doc(w, h, `loomwork: ${T.social}`, [
      `<rect width="${w}" height="${h}" fill="${C.night}"/>`,
      threads(w, h, 'dark'),
      `<rect x="560" y="110" width="880" height="280" rx="28" fill="${C.night}" opacity="0.92"/>`,
      mark('dark', 600, 170, 160),
      text(800, 235, 64, C.white, 'loomwork', { spacing: -1 }),
      text(800, 300, 38, C['weft-saffron-on-dark'], T.social, { weight: 600 }),
      text(800, 350, 24, C['muted-on-dark'], 'Open-source headless CMS · AGPL-3.0 · Self-hosted', { family: BODY, weight: 400 }),
    ].join('\n')),
  },
  {
    name: 'producthunt-1270x760',
    w: 1270, h: 760,
    use: 'Product Hunt gallery cover',
    svg: (w, h) => doc(w, h, `loomwork: ${T['open-source']}`, [
      `<rect width="${w}" height="${h}" fill="${C.linen}"/>`,
      threads(w, h, 'light', { fromX: 820 }),
      `<rect x="0" y="0" width="820" height="${h}" fill="${C.linen}"/>`,
      mark('light', 900, 250, 260),
      mark('light', 90, 90, 60),
      text(166, 135, 42, C.ink, 'loomwork', { spacing: -0.5 }),
      text(90, 290, 58, C.ink, 'The open-source CMS', { spacing: -1 }),
      text(90, 362, 58, C['warp-indigo'], 'that holds it all together.', { spacing: -1 }),
      text(90, 440, 26, C.muted, 'Tenants and dev/staging/production environments,', { family: BODY, weight: 400 }),
      text(90, 478, 26, C.muted, 'a REST API, backups and storage that runs anywhere.', { family: BODY, weight: 400 }),
      pills(90, 560, ['Open source', 'docker compose up', 'Self-hosted'], 'light', 22),
    ].join('\n')),
  },
];

async function loadSharp() {
  const req = createRequire(join(here, 'package.json'));
  try {
    return process.env.SHARP_DIR ? req(resolve(process.env.SHARP_DIR)) : req('sharp');
  } catch {
    throw new Error('sharp not found: run `npm install` in marketing/tools or set SHARP_DIR');
  }
}

const svgDir = join(root, 'marketing', 'assets', 'svg');
const pngDir = join(root, 'marketing', 'assets', 'png');
mkdirSync(svgDir, { recursive: true });
mkdirSync(pngDir, { recursive: true });

const sharp = await loadSharp();
for (const a of assets) {
  const svg = a.svg(a.w, a.h);
  writeFileSync(join(svgDir, `${a.name}.svg`), svg);
  const out = join(pngDir, `${a.name}.png`);
  const info = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out);
  console.log(`${a.name}: ${info.width}x${info.height} (${a.use})`);
}
