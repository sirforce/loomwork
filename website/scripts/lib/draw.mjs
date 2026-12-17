/**
 * Drawing helpers for the website graphics: brand colors, text as SVG paths
 * (opentype.js + the self-hosted brand fonts, so renders don't depend on system
 * fonts), the Weave mark, and small shapes (cards, pills, arrows, threads).
 */
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const WEBSITE = resolve(here, '..', '..');
export const ROOT = resolve(WEBSITE, '..');

/**
 * Resolve the website's dependencies (sharp, opentype.js, @fontsource). Set
 * WEBSITE_MODULES_FROM to another checkout's website/package.json to borrow its
 * node_modules (for example from a git worktree without an install).
 */
const requirers = [join(WEBSITE, 'package.json'), process.env.WEBSITE_MODULES_FROM].filter(Boolean).map((p) => createRequire(p));
export function need(id) {
  for (const req of requirers) {
    try {
      return req(id);
    } catch {
      // try the next one
    }
  }
  throw new Error(`Cannot load ${id}. Run \`pnpm install\` (or set WEBSITE_MODULES_FROM).`);
}
const resolvePkgDir = (pkg) => {
  for (const req of requirers) {
    try {
      return dirname(req.resolve(`${pkg}/package.json`));
    } catch {
      // next
    }
  }
  throw new Error(`Cannot find ${pkg}`);
};

const tokens = JSON.parse(readFileSync(join(ROOT, 'brand', 'tokens.json'), 'utf8'));
const T = Object.fromEntries(Object.entries(tokens.color).map(([k, v]) => [k, v.value]));

/** Light and dark palettes, from brand/tokens.json. */
export const THEMES = {
  light: {
    name: 'light',
    bg: T.linen,
    surface: T.white,
    sunken: '#EDEAE2',
    border: T.border,
    text: T.ink,
    muted: T.muted,
    indigo: T['warp-indigo'],
    saffron: T['weft-saffron'],
    indigoSoft: '#E3E6FA',
    saffronSoft: '#FBEBD2',
    gap: T.white,
    green: '#1F9D55',
    amber: '#C67C12',
    red: '#D64545',
  },
  dark: {
    name: 'dark',
    bg: T.night,
    surface: '#1D2040',
    sunken: '#171A33',
    border: '#2C3050',
    text: T.white,
    muted: T['muted-on-dark'],
    indigo: T['warp-indigo-on-dark'],
    saffron: T['weft-saffron-on-dark'],
    indigoSoft: '#262B5A',
    saffronSoft: '#3A3020',
    gap: T.night,
    green: '#4ACB83',
    amber: '#F2B654',
    red: '#F07272',
  },
};

// --- Text -------------------------------------------------------------------------------------
const opentype = need('opentype.js');
const fontCache = new Map();
function font(kind) {
  if (!fontCache.has(kind)) {
    const [pkg, file] = {
      display: ['@fontsource/space-grotesk', 'space-grotesk-latin-700-normal.woff'],
      displayMedium: ['@fontsource/space-grotesk', 'space-grotesk-latin-500-normal.woff'],
      body: ['@fontsource/inter', 'inter-latin-400-normal.woff'],
      medium: ['@fontsource/inter', 'inter-latin-500-normal.woff'],
      bold: ['@fontsource/inter', 'inter-latin-600-normal.woff'],
    }[kind];
    const path = join(resolvePkgDir(pkg), 'files', file);
    if (!existsSync(path)) throw new Error(`font not found: ${path}`);
    const buf = readFileSync(path);
    fontCache.set(kind, opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
  }
  return fontCache.get(kind);
}

export const measure = (s, size, kind = 'body') => font(kind).getAdvanceWidth(String(s), size);

/**
 * Text as a filled path. opts: { font: display|displayMedium|body|medium|bold, anchor: start|middle|end, opacity, spacing }
 */
export function text(s, x, y, size, fill, opts = {}) {
  const f = font(opts.font ?? 'body');
  const str = String(s);
  for (const ch of str) if (ch.trim() && f.charToGlyphIndex(ch) === 0) throw new Error(`"${ch}" (U+${ch.codePointAt(0).toString(16)}) is not in the ${opts.font ?? 'body'} font: "${str}"`);
  const w = f.getAdvanceWidth(str, size, { letterSpacing: (opts.spacing ?? 0) / size });
  const dx = opts.anchor === 'middle' ? -w / 2 : opts.anchor === 'end' ? -w : 0;
  // Each glyph is defined once per SVG (<defs>, see svg()) and placed with <use>, which keeps files small.
  const kind = opts.font ?? 'body';
  const k = size / f.unitsPerEm;
  const uses = [];
  f.forEachGlyph(str, x + dx, y, size, { letterSpacing: (opts.spacing ?? 0) / size }, (glyph, gx, gy) => {
    if (!glyph.path?.commands?.length) return;
    const id = `${kind}-${glyph.index}`;
    if (!usedGlyphs.has(id)) usedGlyphs.set(id, glyph.getPath(0, 0, f.unitsPerEm).toPathData(0));
    uses.push(`<use href="#${id}" transform="translate(${+gx.toFixed(1)} ${+gy.toFixed(1)}) scale(${+k.toFixed(5)})"/>`);
  });
  return `<g fill="${fill}"${opts.opacity ? ` opacity="${opts.opacity}"` : ''}>${uses.join('')}</g>`;
}

const usedGlyphs = new Map();
/** The <defs> for every glyph placed since the last call, and reset. */
function glyphDefs() {
  const defs = [...usedGlyphs].map(([id, d]) => `<path id="${id}" d="${d}"/>`).join('');
  usedGlyphs.clear();
  return defs ? `<defs>${defs}</defs>` : '';
}

/** Greedy word wrap to a pixel width. */
export function wrap(s, size, width, kind = 'body') {
  const lines = [];
  let line = '';
  for (const word of String(s).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next, size, kind) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export function paragraph(s, x, y, size, width, fill, opts = {}) {
  const lh = opts.lineHeight ?? size * 1.4;
  return wrap(s, size, width, opts.font ?? 'body')
    .map((l, i) => text(l, x, y + i * lh, size, fill, opts))
    .join('');
}

// --- Shapes -----------------------------------------------------------------------------------
export const rect = (x, y, w, h, { r = 0, fill = 'none', stroke, sw = 1, opacity, dash } = {}) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : ''}${dash ? ` stroke-dasharray="${dash}"` : ''}${opacity !== undefined ? ` opacity="${opacity}"` : ''}/>`;

export const circle = (cx, cy, r, fill, extra = '') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${extra}/>`;

/** A raised card with a soft shadow. */
export function card(th, x, y, w, h, { r = 18, fill, stroke, shadow = true, accent } = {}) {
  const s = shadow
    ? `<rect x="${x}" y="${y + 6}" width="${w}" height="${h}" rx="${r}" fill="${th.name === 'dark' ? '#000' : th.text}" opacity="${th.name === 'dark' ? 0.35 : 0.06}"/>`
    : '';
  const top = accent ? rect(x + r, y - 1, w - 2 * r, 5, { r: 2.5, fill: accent }) : '';
  return s + rect(x, y, w, h, { r, fill: fill ?? th.surface, stroke: stroke ?? th.border, sw: 1.5 }) + top;
}

/** A pill with centered text. */
export function pill(th, label, cx, cy, { size = 18, fill, color, font: f = 'bold', padX = 16, h } = {}) {
  const w = measure(label, size, f) + padX * 2;
  const hh = h ?? size * 1.9;
  return rect(cx - w / 2, cy - hh / 2, w, hh, { r: hh / 2, fill: fill ?? th.indigoSoft }) + text(label, cx, cy + size * 0.36, size, color ?? th.indigo, { font: f, anchor: 'middle' });
}
export const pillWidth = (label, size = 18, f = 'bold', padX = 16) => measure(label, size, f) + padX * 2;

/** Line with an arrowhead at the end. */
export function arrow(x1, y1, x2, y2, color, { sw = 3, head = 12, dash } = {}) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const hx = x2 - head * Math.cos(a);
  const hy = y2 - head * Math.sin(a);
  const p1 = [hx + (head / 1.8) * Math.sin(a), hy - (head / 1.8) * Math.cos(a)];
  const p2 = [hx - (head / 1.8) * Math.sin(a), hy + (head / 1.8) * Math.cos(a)];
  return `<line x1="${x1}" y1="${y1}" x2="${hx}" y2="${hy}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/><path d="M${x2} ${y2}L${p1.join(' ')}L${p2.join(' ')}z" fill="${color}"/>`;
}

/** Orthogonal connector (horizontal, then vertical, then horizontal) with an arrowhead. */
export function elbow(x1, y1, x2, y2, color, { sw = 3, r = 14, head = 11 } = {}) {
  const mx = (x1 + x2) / 2;
  const dy = Math.sign(y2 - y1);
  const rr = Math.min(r, Math.abs(y2 - y1) / 2, Math.abs(mx - x1));
  const d = dy === 0
    ? `M${x1} ${y1}H${x2 - head}`
    : `M${x1} ${y1}H${mx - rr}Q${mx} ${y1} ${mx} ${y1 + dy * rr}V${y2 - dy * rr}Q${mx} ${y2} ${mx + rr} ${y2}H${x2 - head}`;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/><path d="M${x2} ${y2}l-${head} -${head / 1.8}v${(head / 1.8) * 2}z" fill="${color}"/>`;
}

/** The Weave mark (120 units square) at x, y with the given size. */
export function mark(th, x, y, size) {
  const warp = [12, 48, 84].map((v) => rect(v, 4, 24, 112, { r: 12, fill: th.indigo })).join('');
  const weft = [12, 48, 84].map((v) => `<rect x="4" y="${v}" width="112" height="24" rx="12" fill="${th.saffron}" stroke="${th.gap}" stroke-width="4"/>`).join('');
  const overs = [[12, 8], [12, 80], [48, 44], [84, 8], [84, 80]]
    .map(([ox, oy]) => rect(ox - 2, oy + 2, 28, 28, { fill: th.gap }) + rect(ox, oy, 24, 32, { fill: th.indigo }))
    .join('');
  return `<g transform="translate(${x} ${y}) scale(${size / 120})">${warp}${weft}${overs}</g>`;
}

/**
 * A woven panel: `cols` warp threads and `rows` weft threads in an over-under
 * pattern, inside (x, y, w, h). weftColors cycles per row.
 */
export function weave(th, x, y, w, h, { cols = 8, rows = 6, thread = 18, weftColors, warpColor, gapColor } = {}) {
  const warp = warpColor ?? th.indigo;
  const gap = gapColor ?? th.bg;
  const colors = weftColors ?? [th.saffron];
  const cx = (i) => x + (w / cols) * (i + 0.5);
  const cy = (j) => y + (h / rows) * (j + 0.5);
  const out = [];
  for (let i = 0; i < cols; i++) out.push(rect(cx(i) - thread / 2, y, thread, h, { r: thread / 2, fill: warp }));
  for (let j = 0; j < rows; j++) out.push(`<rect x="${x}" y="${cy(j) - thread / 2}" width="${w}" height="${thread}" rx="${thread / 2}" fill="${colors[j % colors.length]}" stroke="${gap}" stroke-width="3"/>`);
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      if ((i + j) % 2) continue;
      out.push(rect(cx(i) - thread / 2 - 2, cy(j) - thread / 2 - 1, thread + 4, thread + 2, { fill: gap }));
      out.push(rect(cx(i) - thread / 2, cy(j) - thread / 2 - 4, thread, thread + 8, { fill: warp }));
    }
  }
  return out.join('');
}

/** Faint background threads, like the share images. */
export function threads(th, w, h, { step = 64, opacity = 0.06 } = {}) {
  const out = [];
  for (let x = step / 2, i = 0; x < w; x += step, i++) out.push(rect(x, 0, 4, h, { r: 2, fill: th.indigo, opacity: i % 3 === 0 ? opacity * 1.8 : opacity }));
  for (let y = step / 2, i = 0; y < h; y += step * 2, i++) out.push(rect(0, y, w, 4, { r: 2, fill: th.saffron, opacity: i % 2 ? opacity : opacity * 1.6 }));
  return out.join('');
}

export const svg = (w, h, body, { title, bg } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img"${title ? ` aria-label="${title.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"` : ''}>${title ? `<title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>` : ''}${glyphDefs()}${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${body}</svg>\n`;
