#!/usr/bin/env node
/**
 * Generate a set's graphics from content/brand.json: logo (SVG + PNG), mark,
 * default and per-page share images (1200×630 PNG), author avatars and icons.
 * Everything generated is listed in media/generated.json (CC0, made for Loomwork).
 *
 *   node samples/tools/generate-graphics.mjs [slug ...]     (all sets when none given)
 *
 * brand.json:
 *   {
 *     "name": "Ember & Oak Coffee", "wordmark": "Ember & Oak", "tagline": "…", "domain": "emberandoak.example",
 *     "mark": "flame" | "compass" | "relay" | "harbor" | "northstar" | "halcyon" | "volt" | "monogram",
 *     "font": "serif" | "sans",
 *     "colors": { "primary": "#…", "accent": "#…", "background": "#…", "ink": "#…" },
 *     "og_cards": [{ "file": "og-home.png", "kicker": "…", "title": "…", "subtitle": "…", "alt": "…" }],
 *     "avatars":  [{ "file": "avatar-jo-lee.png", "initials": "JL", "alt": "…" }],
 *     "icons":    [{ "file": "icon-calendar.svg", "glyph": "calendar", "alt": "…" }]
 *   }
 *
 * A set can draw more (UI mockups, maps, menus) in samples/tools/sets/<slug>.mjs;
 * see that hook below.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SAMPLES_DIR, listSets } from './lib/pack.mjs';
import { loadSharp } from './lib/media.mjs';
import { closeExiftool, stampSet } from './lib/metadata.mjs';

/** generated.json kinds written by the audio/video generator, which this script leaves alone. */
const AV_KINDS = new Set(['video', 'audio', 'document', 'archive', 'video-poster']);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONTS = {
  serif: "Georgia, 'Times New Roman', serif",
  sans: "'Helvetica Neue', Helvetica, Arial, sans-serif",
};

/** Marks drawn in a 100×100 box. */
export const MARKS = {
  flame: ({ primary, accent, background }) => `
    <circle cx="50" cy="50" r="48" fill="${primary}"/>
    <path d="M50 16c9 13 21 23 20 42-1 15-10 25-20 25S30 73 30 59c0-10 6-18 12-23 0 9 3 15 9 17-2-12 0-25-1-37z" fill="${accent}"/>
    <path d="M50 52c5 6 9 10 8 17-1 6-4 9-8 9s-8-3-8-9c0-6 4-11 8-17z" fill="${background}"/>`,
  compass: ({ primary, accent, background }) => `
    <circle cx="50" cy="50" r="48" fill="${background}" stroke="${primary}" stroke-width="4"/>
    <circle cx="50" cy="50" r="36" fill="none" stroke="${primary}" stroke-width="1.5" stroke-dasharray="2 4"/>
    <polygon points="50,8 58,42 50,50 42,42" fill="${accent}"/>
    <polygon points="92,50 58,58 50,50 58,42" fill="${primary}"/>
    <polygon points="50,92 42,58 50,50 58,58" fill="${primary}"/>
    <polygon points="8,50 42,42 50,50 42,58" fill="${primary}"/>
    <circle cx="50" cy="50" r="5" fill="${background}" stroke="${primary}" stroke-width="2"/>`,
  relay: ({ primary, accent, background }) => `
    <rect x="2" y="2" width="96" height="96" rx="24" fill="${primary}"/>
    <path d="M26 62h48" stroke="${background}" stroke-width="8" stroke-linecap="round" opacity="0.35"/>
    <path d="M26 38h30" stroke="${background}" stroke-width="8" stroke-linecap="round"/>
    <path d="M56 38c12 0 18 8 18 12s-6 12-18 12" fill="none" stroke="${background}" stroke-width="8" stroke-linecap="round"/>
    <circle cx="26" cy="62" r="9" fill="${accent}"/>
    <circle cx="74" cy="38" r="9" fill="${accent}"/>`,
  harbor: ({ primary, accent, background }) => `
    <circle cx="50" cy="50" r="48" fill="${primary}"/>
    <circle cx="50" cy="46" r="26" fill="none" stroke="${background}" stroke-width="4"/>
    <path d="M38 46h24" stroke="${background}" stroke-width="3" stroke-linecap="round"/>
    <path d="M14 70c6-5 12-5 18 0s12 5 18 0 12-5 18 0 12 5 18 0" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round"/>
    <path d="M22 81c5-4 10-4 14 0s10 4 14 0 10-4 14 0 10 4 14 0" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linecap="round" opacity="0.7"/>`,
  northstar: ({ primary, accent, background }) => `
    <rect x="2" y="2" width="96" height="96" rx="18" fill="${primary}"/>
    <path d="M66 14l4 16 16 4-16 4-4 16-4-16-16-4 16-4z" fill="${accent}"/>
    <path d="M14 86c8-24 26-38 48-40" fill="none" stroke="${background}" stroke-width="5" stroke-linecap="round"/>
    <path d="M14 86c14-14 30-20 52-18" fill="none" stroke="${background}" stroke-width="3" stroke-linecap="round" opacity="0.55"/>`,
  halcyon: ({ primary, accent, background }) => `
    <circle cx="50" cy="50" r="48" fill="${background}"/>
    <circle cx="50" cy="50" r="44" fill="none" stroke="${primary}" stroke-width="4"/>
    ${[[24, 18], [34, 30], [44, 44], [54, 34], [64, 24], [74, 14]].map(([x, h]) => `<rect x="${x - 3}" y="${50 - h / 2}" width="6" height="${h}" rx="3" fill="${accent}"/>`).join('')}
    <path d="M18 72 Q50 58 82 72" fill="none" stroke="${primary}" stroke-width="4" stroke-linecap="round"/>`,
  volt: ({ primary, accent, background }) => `
    <rect x="2" y="2" width="96" height="96" rx="26" fill="${primary}"/>
    <path d="M24 28l26 46 26-46" fill="none" stroke="${background}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M58 18l-9 15h11l-10 16" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
  monogram: ({ primary, background, letter, font }) => `
    <circle cx="50" cy="50" r="48" fill="${primary}"/>
    <text x="50" y="66" text-anchor="middle" font-family="${font}" font-size="48" font-weight="700" fill="${background}">${esc(letter)}</text>`,
};

/** Simple line icons drawn on a 24×24 grid (stroke = currentColor). */
export const GLYPHS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M7 14h2M11 14h2M15 14h2M7 17h2M11 17h2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  swap: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-4 3.2-6 6.5-6s6 2 6.5 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c3 0 5 2 5.5 5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9z"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v3"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/>',
  sparkle: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/><path d="M19 3v3M17.5 4.5h3"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  pin: '<path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  leaf: '<path d="M5 19c0-9 5-14 15-15-1 10-6 15-15 15z"/><path d="M5 19l8-8"/>',
  wheat: '<path d="M12 21V8"/><path d="M12 12c-3 0-4-2-4-4 2 0 4 1 4 4zM12 12c3 0 4-2 4-4-2 0-4 1-4 4zM12 8c-2 0-3-2-3-4 2 0 3 2 3 4zM12 8c2 0 3-2 3-4-2 0-3 2-3 4z"/>',
  fish: '<path d="M3 12c3-4 7-6 11-6 3 0 5 3 7 6-2 3-4 6-7 6-4 0-8-2-11-6z"/><path d="M3 12l-1-3M3 12l-1 3"/><circle cx="16" cy="11" r="1"/>',
  flame: '<path d="M12 3c2 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-5 1-8z"/>',
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
  camera: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7l2-3h4l2 3"/><circle cx="12" cy="13.5" r="3.5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  megaphone: '<path d="M4 10v4h3l8 4V6L7 10z"/><path d="M18 9a4 4 0 0 1 0 6"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  cup: '<path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M9 3v2M12 3v2"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v8a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2z"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>',
  arrows: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 2h6l1-2h5"/>',
};

const markSvg = (brand, size = 100) => {
  const draw = MARKS[brand.mark] ?? MARKS.monogram;
  return draw({ ...brand.colors, letter: (brand.wordmark ?? brand.name)[0], font: FONTS[brand.font] ?? FONTS.sans })
    .replace(/^/, `<g transform="scale(${size / 100})">`)
    .concat('</g>');
};

function logoSvg(brand) {
  const font = FONTS[brand.font] ?? FONTS.sans;
  const word = brand.wordmark ?? brand.name;
  const textW = Math.round(word.length * (brand.font === 'serif' ? 27 : 26)) + 20;
  const w = 120 + textW;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="100" viewBox="0 0 ${w} 100" role="img" aria-label="${esc(brand.name)}">
  <title>${esc(brand.name)}</title>
  ${markSvg(brand, 88).replace('<g transform', '<g transform="translate(6 6)"><g transform')}</g>
  <text x="112" y="64" font-family="${font}" font-size="46" font-weight="700" letter-spacing="-0.5" fill="${brand.colors.ink}">${esc(word)}</text>
</svg>
`;
}

function standaloneMark(brand) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100" role="img" aria-label="${esc(brand.name)}">
  <title>${esc(brand.name)}</title>
  ${markSvg(brand, 100)}
</svg>
`;
}

/** Greedy word wrap by an estimated character width. */
function wrap(text, maxChars) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    if (line && (line + ' ' + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

function ogSvg(brand, card) {
  const { primary, accent, background, ink } = brand.colors;
  const font = FONTS[brand.font] ?? FONTS.sans;
  const title = card.title ?? brand.tagline ?? brand.name;
  const size = title.length > 70 ? 52 : title.length > 42 ? 60 : 70;
  const lines = wrap(title, Math.floor(1000 / (size * 0.52))).slice(0, 4);
  const subtitleLines = card.subtitle ? wrap(card.subtitle, 62).slice(0, 2) : [];
  const titleTop = 250 - (lines.length - 1) * size * 0.45;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${background}"/>
  <rect x="0" y="0" width="24" height="630" fill="${primary}"/>
  <circle cx="1130" cy="560" r="220" fill="${accent}" opacity="0.14"/>
  <circle cx="1130" cy="560" r="140" fill="${accent}" opacity="0.16"/>
  <g transform="translate(84 64)">${markSvg(brand, 76)}</g>
  <text x="180" y="114" font-family="${font}" font-size="30" font-weight="700" fill="${ink}">${esc(card.kicker ?? brand.name)}</text>
  ${lines.map((l, i) => `<text x="84" y="${Math.round(titleTop + i * size * 1.12)}" font-family="${font}" font-size="${size}" font-weight="700" fill="${ink}" letter-spacing="-1">${esc(l)}</text>`).join('\n  ')}
  ${subtitleLines.map((l, i) => `<text x="84" y="${Math.round(titleTop + (lines.length - 1) * size * 1.12 + 76 + i * 40)}" font-family="${FONTS.sans}" font-size="30" fill="${ink}" opacity="0.78">${esc(l)}</text>`).join('\n  ')}
  <rect x="84" y="548" width="64" height="6" rx="3" fill="${accent}"/>
  <text x="168" y="558" font-family="${FONTS.sans}" font-size="26" fill="${ink}" opacity="0.7">${esc(brand.domain ?? '')}</text>
</svg>`;
}

function avatarSvg(brand, avatar, i) {
  const palette = [brand.colors.primary, brand.colors.accent, brand.colors.ink];
  const bg = avatar.color ?? palette[i % palette.length];
  const fg = bg === brand.colors.accent ? brand.colors.ink : brand.colors.background;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="${bg}"/>
  <circle cx="330" cy="70" r="120" fill="${fg}" opacity="0.08"/>
  <text x="200" y="245" text-anchor="middle" font-family="${FONTS[brand.font] ?? FONTS.sans}" font-size="150" font-weight="700" fill="${fg}">${esc(avatar.initials)}</text>
</svg>`;
}

function iconSvg(brand, icon) {
  const glyph = GLYPHS[icon.glyph];
  if (!glyph) throw new Error(`Unknown icon glyph "${icon.glyph}". Glyphs: ${Object.keys(GLYPHS).join(', ')}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="${icon.color ?? brand.colors.primary}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${esc(icon.alt ?? icon.glyph)}">${glyph}</svg>
`;
}

export async function generateGraphics(slug, { log = console.log } = {}) {
  const sharp = await loadSharp();
  const brand = JSON.parse(fs.readFileSync(path.join(SAMPLES_DIR, slug, 'content', 'brand.json'), 'utf8'));
  const mediaDir = path.join(SAMPLES_DIR, slug, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const generated = [];
  const png = async (svg, file, alt, kind) => {
    await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: kind !== 'og' }).toFile(path.join(mediaDir, file));
    generated.push({ file, kind, alt });
  };
  /** Photographic or gradient-heavy art: JPEG keeps gradients smooth where a palette PNG would band. */
  const jpg = async (svg, file, alt, kind, quality = 82) => {
    await sharp(Buffer.from(svg)).jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(path.join(mediaDir, file));
    generated.push({ file, kind, alt });
  };
  const svgFile = (svg, file, alt, kind) => {
    fs.writeFileSync(path.join(mediaDir, file), svg);
    generated.push({ file, kind, alt });
  };
  /** Write an already encoded file (WebP, JPEG, PNG) and list it; `extra` adds metadata such as layer alignment. */
  const write = (buf, file, alt, kind, extra = {}) => {
    fs.writeFileSync(path.join(mediaDir, file), buf);
    generated.push({ file, kind, alt, ...extra });
  };

  svgFile(logoSvg(brand), 'logo.svg', `${brand.name} logo`, 'logo');
  svgFile(standaloneMark(brand), 'mark.svg', `${brand.name} mark`, 'logo');
  await png(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="${brand.colors.background}"/><g transform="translate(56 56)">${markSvg(brand, 400)}</g></svg>`,
    'logo.png',
    `${brand.name} logo`,
    'logo'
  );
  await png(ogSvg(brand, { title: brand.tagline, subtitle: brand.og_subtitle }), 'og-default.png', `${brand.name}: ${brand.tagline}`, 'og');
  for (const card of brand.og_cards ?? []) await png(ogSvg(brand, card), card.file, card.alt ?? `${card.kicker ?? brand.name}: ${card.title}`, 'og');
  for (const [i, a] of (brand.avatars ?? []).entries()) await png(avatarSvg(brand, a, i), a.file, a.alt ?? `Initials ${a.initials}`, 'avatar');
  for (const icon of brand.icons ?? []) svgFile(iconSvg(brand, icon), icon.file, icon.alt ?? `${icon.glyph} icon`, 'icon');

  // Set-specific graphics (UI mockups, maps, …): samples/tools/sets/<slug>.mjs exporting
  // default async ({ sharp, brand, mediaDir, png, jpg, svgFile, write, helpers }) => void
  const extra = path.join(SAMPLES_DIR, 'tools', 'sets', `${slug}.mjs`);
  if (fs.existsSync(extra)) {
    const { default: run } = await import(pathToFileURL(extra).href);
    await run({ sharp, brand, mediaDir, png, jpg, svgFile, write, helpers: { esc, wrap, markSvg, FONTS, GLYPHS } });
  }

  // Video, audio and downloads come from their own generator (e.g. `pnpm samples:av`); keep their entries.
  const listFile = path.join(mediaDir, 'generated.json');
  const previous = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')) : [];
  const kept = previous.filter(
    (g) => AV_KINDS.has(g.kind) && fs.existsSync(path.join(mediaDir, g.file)) && !generated.some((x) => x.file === g.file)
  );
  fs.writeFileSync(listFile, JSON.stringify([...generated, ...kept], null, 2) + '\n');
  log(`✓ ${slug}: ${generated.length} graphics generated`);
  // Embedded metadata (spec 063): Loomwork as creator, the alt text as description
  await stampSet(slug, { only: generated.map((g) => g.file), log });
  return generated;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const named = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const sets = named.length ? named : listSets().filter((s) => fs.existsSync(path.join(SAMPLES_DIR, s, 'content', 'brand.json')));
  for (const slug of sets) await generateGraphics(slug);
  await closeExiftool();
}
