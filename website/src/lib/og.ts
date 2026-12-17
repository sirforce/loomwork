/**
 * Build-time share images (1200×630 PNG). Text is converted to SVG paths with
 * opentype.js (MIT) from the self-hosted brand fonts, then rasterised by sharp
 * (Apache-2.0), so no system fonts or headless browser are needed.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import opentype from 'opentype.js';
import sharp from 'sharp';

const fontDir = (pkg: string) => join(process.cwd(), 'node_modules', '@fontsource', pkg, 'files');
const load = (pkg: string, file: string) => {
  const buf = readFileSync(join(fontDir(pkg), file));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
};

let fonts: { display: opentype.Font; body: opentype.Font; bodyBold: opentype.Font } | undefined;
function getFonts() {
  fonts ??= {
    display: load('space-grotesk', 'space-grotesk-latin-700-normal.woff'),
    body: load('inter', 'inter-latin-400-normal.woff'),
    bodyBold: load('inter', 'inter-latin-600-normal.woff'),
  };
  return fonts;
}

/** Greedy word wrap to a pixel width; the last allowed line gets an ellipsis if text remains. */
function wrap(font: opentype.Font, text: string, size: number, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (font.getAdvanceWidth(next, size) <= width || !line) {
      line = next;
      continue;
    }
    lines.push(line);
    line = words[i];
    if (lines.length === maxLines) {
      line = '';
      let last = lines[maxLines - 1];
      while (font.getAdvanceWidth(`${last}…`, size) > width && last.includes(' ')) last = last.slice(0, last.lastIndexOf(' '));
      lines[maxLines - 1] = `${last}…`;
      break;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const textPath = (font: opentype.Font, text: string, x: number, y: number, size: number, fill: string) =>
  `<path d="${font.getPath(text, x, y, size).toPathData(2)}" fill="${fill}"/>`;

const C = {
  night: '#14162B',
  indigo: '#8A97FF',
  saffron: '#F2B654',
  white: '#FFFFFF',
  muted: '#B4B8CC',
  line: '#2C3050',
};

/** The Weave mark (dark variant) at x, y, scale s (mark is 120 units square). */
function mark(x: number, y: number, s: number): string {
  const warp = [12, 48, 84].map((v) => `<rect x="${v}" y="4" width="24" height="112" rx="12" fill="${C.indigo}"/>`).join('');
  const weft = [12, 48, 84]
    .map((v) => `<rect x="4" y="${v}" width="112" height="24" rx="12" fill="${C.saffron}" stroke="${C.night}" stroke-width="4"/>`)
    .join('');
  const overs = [
    [12, 8],
    [12, 80],
    [48, 44],
    [84, 8],
    [84, 80],
  ]
    .map(([ox, oy]) => `<rect x="${ox - 2}" y="${oy + 2}" width="28" height="28" fill="${C.night}"/><rect x="${ox}" y="${oy}" width="24" height="32" fill="${C.indigo}"/>`)
    .join('');
  return `<g transform="translate(${x} ${y}) scale(${s})">${warp}${weft}${overs}</g>`;
}

/** Decorative woven field on the right edge. */
function weaveField(): string {
  const parts: string[] = [];
  for (let i = 0; i < 7; i++) {
    const x = 860 + i * 52;
    parts.push(`<rect x="${x}" y="-20" width="22" height="540" rx="11" fill="${C.indigo}" opacity="0.16"/>`);
  }
  for (let j = 0; j < 10; j++) {
    const y = 10 + j * 52;
    parts.push(`<rect x="840" y="${y}" width="400" height="22" rx="11" fill="${C.saffron}" opacity="${j % 3 === 1 ? 0.2 : 0.09}"/>`);
  }
  return parts.join('');
}

export async function renderOgImage(opts: { eyebrow: string; title: string; description?: string }): Promise<Buffer> {
  const f = getFonts();
  const W = 1200;
  const H = 630;
  const left = 80;
  const textWidth = 760;

  const titleSize = opts.title.length > 48 ? 58 : 68;
  const titleLines = wrap(f.display, opts.title, titleSize, textWidth, 3);
  const descLines = opts.description ? wrap(f.body, opts.description, 27, textWidth, titleLines.length > 2 ? 1 : 2) : [];

  let y = 250;
  const titleSvg = titleLines
    .map((l, i) => textPath(f.display, l, left, y + i * titleSize * 1.12, titleSize, C.white))
    .join('');
  y += (titleLines.length - 1) * titleSize * 1.12 + 62;
  const descSvg = descLines.map((l, i) => textPath(f.body, l, left, y + i * 38, 27, C.muted)).join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${C.night}"/>
  ${weaveField()}
  <rect x="0" y="0" width="${W}" height="8" fill="${C.saffron}"/>
  ${mark(left, 64, 0.5)}
  ${textPath(f.display, 'loomwork', left + 76, 108, 40, C.white)}
  <rect x="${left}" y="168" width="28" height="6" rx="3" fill="${C.saffron}"/>
  ${textPath(f.bodyBold, opts.eyebrow.toUpperCase(), left + 42, 178, 22, C.saffron)}
  ${titleSvg}
  ${descSvg}
  <line x1="${left}" y1="548" x2="${W - left}" y2="548" stroke="${C.line}" stroke-width="2"/>
  ${textPath(f.bodyBold, 'loomwork.link', left, 588, 24, C.white)}
  ${textPath(f.body, 'Open source · AGPL-3.0 · Self-hosted', W - left - f.body.getAdvanceWidth('Open source · AGPL-3.0 · Self-hosted', 24), 588, 24, C.muted)}
</svg>`;
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}

/** Rasterise an SVG file from the brand kit to a square PNG. */
export async function svgToPng(svg: string, size: number): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png().toBuffer();
}
