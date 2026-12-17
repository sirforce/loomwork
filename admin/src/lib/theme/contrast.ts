/**
 * WCAG contrast for the theme editor (spec 060): the ratio between two colours,
 * the pairs a site theme must keep readable, and a "fix" that nudges one colour's
 * lightness, keeping its hue, until the pair reaches AA.
 */

/** WCAG AA for normal text. */
export const AA_TEXT = 4.5;

export type Rgb = [number, number, number];

const HEX = /^#([0-9a-fA-F]{6})$/;

export function isHex(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value);
}

export function hexToRgb(hex: string): Rgb | null {
  const m = HEX.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}

/** WCAG 2.x relative luminance (0 black … 1 white). */
export function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return NaN;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two colours, 1 … 21 (order does not matter). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** "4.49:1": truncated, so a failing ratio never displays as a pass. */
export function formatRatio(ratio: number): string {
  return `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1`;
}

/** Hue in degrees, saturation and lightness 0 … 1 (unrounded, so hex round-trips exactly). */
export function hexToHsl(hex: string): [number, number, number] | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] =
    hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return rgbToHex([(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255]);
}

/**
 * Move `color`'s lightness (hue and saturation kept) the shortest distance, darker
 * or lighter, until it reaches `min` contrast against `against`. Unchanged when it
 * already passes; black or white when no lightness gets there.
 */
export function nudgeForContrast(color: string, against: string, min = AA_TEXT): string {
  if (contrastRatio(color, against) >= min) return color;
  const hsl = hexToHsl(color);
  if (!hsl) return color;
  const [h, s, l] = hsl;
  const STEP = 0.005;
  for (let delta = STEP; delta <= 1 + STEP; delta += STEP) {
    for (const next of [l - delta, l + delta]) {
      if (next < 0 || next > 1) continue;
      const candidate = hslToHex(h, s, next);
      if (contrastRatio(candidate, against) >= min) return candidate;
    }
  }
  return contrastRatio('#000000', against) >= contrastRatio('#ffffff', against) ? '#000000' : '#ffffff';
}

export interface Palette {
  background: string;
  surface: string;
  text: string;
  muted: string;
  primary: string;
  on_primary: string;
  accent: string;
  border: string;
}

export type PaletteKey = keyof Palette;

export interface ContrastPair {
  id: string;
  label: string;
  fg: PaletteKey;
  bg: PaletteKey;
  /** The colour the fix changes. */
  adjust: PaletteKey;
}

/** The pairs spec 060 guards (each AA 4.5:1). */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  { id: 'text-background', label: 'Text on background', fg: 'text', bg: 'background', adjust: 'text' },
  { id: 'text-surface', label: 'Text on surface', fg: 'text', bg: 'surface', adjust: 'text' },
  // The brand colour moves rather than the button label, so the label stays white or black
  { id: 'on_primary-primary', label: 'Button text on primary', fg: 'on_primary', bg: 'primary', adjust: 'primary' },
  { id: 'muted-background', label: 'Muted text on background', fg: 'muted', bg: 'background', adjust: 'muted' },
];

export interface PairResult extends ContrastPair {
  ratio: number | null;
  passes: boolean;
}

export function checkPalette(palette: Palette): PairResult[] {
  return CONTRAST_PAIRS.map((pair) => {
    const fg = palette[pair.fg];
    const bg = palette[pair.bg];
    const ratio = isHex(fg) && isHex(bg) ? contrastRatio(fg, bg) : null;
    return { ...pair, ratio, passes: ratio !== null && ratio >= AA_TEXT };
  });
}

/** The palette with one pair nudged to AA. */
export function fixPair(palette: Palette, pairId: string): Palette {
  const pair = CONTRAST_PAIRS.find((p) => p.id === pairId);
  if (!pair) return palette;
  const other = pair.adjust === pair.fg ? pair.bg : pair.fg;
  if (!isHex(palette[pair.adjust]) || !isHex(palette[other])) return palette;
  return { ...palette, [pair.adjust]: nudgeForContrast(palette[pair.adjust], palette[other]) };
}
