/**
 * Draw one share card (spec 070): a 1200x630 PNG. Text is laid out by the image library's text engine, which
 * shapes Arabic, orders right-to-left runs and falls back between the bundled fonts; measuring a text means
 * laying it out, so wrapping and the ellipsis are exact.
 */
import type { Sharp, SharpOptions, OverlayOptions } from 'sharp';
import { fontDescription, prepareFonts, type FontSetup } from './fonts.js';
import { CARD_HEIGHT, CARD_WIDTH, type CardInputs } from './plan.js';
import { escapeMarkup } from './scripts.js';

type SharpFactory = (input?: Buffer | SharpOptions, options?: SharpOptions) => Sharp;

const PAD = 72;
const BAR = 16;
/** From the bar to where the text starts. */
const INSET = BAR + 24;
const TEXT_WIDTH = CARD_WIDTH - PAD * 2 - INSET;
const FOOTER_HEIGHT = 64;
const GAP = 28;
/** Title sizes in pixels with the most lines each may take; the last is cut to fit. */
const TITLE_STEPS: Array<{ size: number; lines: number }> = [
  { size: 68, lines: 2 },
  { size: 56, lines: 3 },
  { size: 46, lines: 4 },
];
const DESCRIPTION_SIZE = 30;
const DESCRIPTION_LINES = 3;
const LOGO_MAX_WIDTH = 240;
const LOGO_FORMATS = new Set(['png', 'jpeg', 'webp', 'heif', 'gif']);
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

let factory: Promise<{ sharp: SharpFactory; fonts: FontSetup }> | null = null;

/** The image library, loaded after the fonts are in place (it reads FONTCONFIG_FILE once, on load). */
function engine(): Promise<{ sharp: SharpFactory; fonts: FontSetup }> {
  if (!factory) {
    const loading = (async () => {
      const fonts = prepareFonts();
      const mod = await import('sharp');
      return { sharp: mod.default as unknown as SharpFactory, fonts };
    })();
    // A failure (a temporary folder that cannot be written) is not kept: the next card tries again
    loading.catch(() => {
      if (factory === loading) factory = null;
    });
    factory = loading;
  }
  return factory;
}

interface Block {
  png: Buffer;
  width: number;
  height: number;
}

async function layout(sharp: SharpFactory, text: string, font: string, color: string, width: number, spacing = 0): Promise<Block> {
  const { data, info } = await sharp({
    text: { text: `<span foreground="${color}">${escapeMarkup(text)}</span>`, font, width, dpi: 72, rgba: true, wrap: 'word-char', spacing },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { png: data, width: info.width, height: info.height };
}

const advances = new Map<string, { one: number; step: number }>();

/** Height of one line and of each further line for a font, measured once. */
/** Letters to measure a line with: line height differs between the fonts of different scripts. */
function sampleFor(text: string): string {
  if (/[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/.test(text)) return 'أبجد';
  if (/[\u0590-\u05ff\ufb1d-\ufb4f]/.test(text)) return 'אבגד';
  return 'Ágjy';
}

async function lineMetrics(sharp: SharpFactory, font: string, text: string): Promise<{ one: number; step: number }> {
  const sample = sampleFor(text);
  const key = `${font}|${sample}`;
  const known = advances.get(key);
  if (known) return known;
  const one = (await layout(sharp, sample, font, '#000000', 4000)).height;
  const two = (await layout(sharp, `${sample}\n${sample}`, font, '#000000', 4000)).height;
  const metrics = { one, step: Math.max(1, two - one) };
  advances.set(key, metrics);
  return metrics;
}

async function lineCount(sharp: SharpFactory, block: Block, font: string, text: string): Promise<number> {
  const { one, step } = await lineMetrics(sharp, font, text);
  return Math.max(1, Math.round((block.height - one) / step) + 1);
}

/** The longest cut of `units` (joined by `joiner`, ending in an ellipsis) that fits `maxLines`, or null when not even one unit does. */
async function longestCut(sharp: SharpFactory, text: string, units: string[], joiner: string, font: string, color: string, maxLines: number, width: number): Promise<Block | null> {
  let low = 1;
  let high = units.length - 1;
  let best: Block | null = null;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const cut = units.slice(0, mid).join(joiner).replace(/[\s.,;:!?-]+$/u, '');
    const candidate = cut ? await layout(sharp, `${cut}…`, font, color, width) : null;
    if (candidate && (await lineCount(sharp, candidate, font, text)) <= maxLines) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

/**
 * `text` in at most `maxLines` lines of `width`: whole, or cut at a word with an ellipsis, or, when its first
 * word alone is too long (a pasted address), cut inside that word. Null when nothing of it fits.
 */
async function fitLines(sharp: SharpFactory, text: string, font: string, color: string, maxLines: number, width = TEXT_WIDTH): Promise<Block | null> {
  const whole = await layout(sharp, text, font, color, width);
  if ((await lineCount(sharp, whole, font, text)) <= maxLines) return whole;
  const words = text.split(' ');
  const byWord = words.length > 1 ? await longestCut(sharp, text, words, ' ', font, color, maxLines, width) : null;
  return byWord ?? (await longestCut(sharp, text, [...text], '', font, color, maxLines, width));
}

/** What the file says it is, from its first bytes. Anything else (SVG above all) is never handed to a decoder. */
function rasterKind(bytes: Buffer): boolean {
  const ascii = (from: number, to: number) => bytes.toString('latin1', from, to);
  if (bytes.length < 12) return false;
  return (
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || // PNG
    (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || // JPEG
    (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') ||
    ascii(0, 6) === 'GIF87a' ||
    ascii(0, 6) === 'GIF89a' ||
    (ascii(4, 8) === 'ftyp' && /^(avif|avis|mif1|heic)$/.test(ascii(8, 12)))
  );
}

const prepared = new WeakMap<Buffer, Promise<Block | null>>();

/** A logo scaled to the footer, or null when it is not an image the card may use. Decoded once per buffer. */
export function prepareLogo(logo: Buffer | null | undefined): Promise<Block | null> {
  if (!logo || logo.length === 0 || logo.length > LOGO_MAX_BYTES || !rasterKind(logo)) return Promise.resolve(null);
  let pending = prepared.get(logo);
  if (!pending) {
    pending = decodeLogo(logo);
    prepared.set(logo, pending);
  }
  return pending;
}

async function decodeLogo(logo: Buffer): Promise<Block | null> {
  const { sharp } = await engine();
  try {
    const image = sharp(logo, { limitInputPixels: 16_000_000, animated: false });
    const meta = await image.metadata();
    if (!meta.format || !LOGO_FORMATS.has(meta.format)) return null;
    const { data, info } = await image
      .resize({ width: LOGO_MAX_WIDTH, height: FOOTER_HEIGHT, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer({ resolveWithObject: true });
    return { png: data, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

export interface DrawnCard {
  png: Buffer;
  /** What the drawing decided, for tests and logs. */
  layout: { titleSize: number; titleLines: number; descriptionLines: number; logo: boolean; direction: 'ltr' | 'rtl' };
}

export async function drawCard(inputs: CardInputs, logoBytes?: Buffer | null): Promise<DrawnCard> {
  const { sharp } = await engine();
  const { colors } = inputs;
  const rtl = inputs.direction === 'rtl';
  const bodyHeight = CARD_HEIGHT - PAD * 2 - FOOTER_HEIGHT - GAP;

  // The plan guarantees one of the two has something to see
  const titleText = inputs.title || inputs.siteName;
  if (!titleText) throw new Error('A card needs a title or a site name');
  // Title: the largest size at which it fits its line budget; at the smallest, cut
  let title: Block | null = null;
  let titleSize = TITLE_STEPS[TITLE_STEPS.length - 1]!.size;
  let titleLines = 1;
  for (const [i, step] of TITLE_STEPS.entries()) {
    const font = fontDescription(inputs.headingFont, true, step.size);
    const last = i === TITLE_STEPS.length - 1;
    const block = last
      ? await fitLines(sharp, titleText, font, colors.text, step.lines)
      : await layout(sharp, titleText, font, colors.text, TEXT_WIDTH);
    if (!block) break;
    const lines = await lineCount(sharp, block, font, titleText);
    if (lines <= step.lines) {
      title = block;
      titleSize = step.size;
      titleLines = lines;
      break;
    }
  }
  if (!title) throw new Error('The title does not fit the card');

  // Description: as many lines (at most three) as the space under the title allows
  let description: Block | null = null;
  let descriptionLines = 0;
  if (inputs.description) {
    const font = fontDescription(inputs.bodyFont, false, DESCRIPTION_SIZE);
    const { one, step } = await lineMetrics(sharp, font, inputs.description);
    const room = bodyHeight - title.height - GAP;
    const allowed = Math.min(DESCRIPTION_LINES, Math.floor((room - one) / step) + 1);
    if (allowed >= 1) {
      description = await fitLines(sharp, inputs.description, font, colors.muted, allowed);
      descriptionLines = description ? await lineCount(sharp, description, font, inputs.description) : 0;
    }
  }

  const logo = await prepareLogo(logoBytes);
  const footerFont = fontDescription(inputs.bodyFont, true, 30);
  const hostFont = fontDescription(inputs.bodyFont, false, 26);
  const nameRoom = TEXT_WIDTH - (logo ? logo.width + 20 : 0);
  // One line each. The host is laid out without wrapping and left out when it is too wide; the name is cut to its room
  const hostLine = inputs.host ? await layout(sharp, inputs.host, hostFont, colors.muted, 4000) : null;
  const host = hostLine && hostLine.width <= Math.floor(TEXT_WIDTH * 0.4) && hostLine.height <= FOOTER_HEIGHT ? hostLine : null;
  const name = inputs.siteName ? await fitLines(sharp, inputs.siteName, footerFont, colors.text, 1, nameRoom) : null;

  // Positions. Left-to-right: bar on the left, text starts after it. Right-to-left: mirrored.
  const startX = (w: number): number => (rtl ? CARD_WIDTH - PAD - INSET - w : PAD + INSET);
  const endX = (w: number): number => (rtl ? PAD : CARD_WIDTH - PAD - w);
  const blockHeight = title.height + (description ? GAP + description.height : 0);
  const top = PAD + Math.max(0, Math.round((bodyHeight - blockHeight) / 2));
  const footerTop = CARD_HEIGHT - PAD - FOOTER_HEIGHT;
  const middle = (h: number): number => footerTop + Math.round((FOOTER_HEIGHT - h) / 2);

  const bar = await sharp({ create: { width: BAR, height: CARD_HEIGHT - PAD * 2, channels: 4, background: colors.primary } })
    .png()
    .toBuffer();

  const layers: OverlayOptions[] = [
    { input: bar, left: rtl ? CARD_WIDTH - PAD - BAR : PAD, top: PAD },
    { input: title.png, left: Math.max(0, startX(title.width)), top },
  ];
  if (description) layers.push({ input: description.png, left: Math.max(0, startX(description.width)), top: top + title.height + GAP });
  let cursor = 0;
  if (logo) {
    layers.push({ input: logo.png, left: startX(logo.width), top: middle(logo.height) });
    cursor = logo.width + 20;
  }
  if (name && name.width <= nameRoom && name.height <= FOOTER_HEIGHT) {
    layers.push({ input: name.png, left: rtl ? startX(name.width) - cursor : startX(name.width) + cursor, top: middle(name.height) });
    cursor += name.width + 20;
  }
  // The host sits at the far end; left out when it would run into the site name
  if (host && cursor + host.width + 40 <= TEXT_WIDTH) layers.push({ input: host.png, left: endX(host.width), top: middle(host.height) });

  const png = await sharp({ create: { width: CARD_WIDTH, height: CARD_HEIGHT, channels: 4, background: colors.background } })
    .composite(layers.filter((l) => (l.left ?? 0) >= 0))
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toBuffer();

  return { png, layout: { titleSize, titleLines, descriptionLines, logo: !!logo, direction: inputs.direction } };
}
