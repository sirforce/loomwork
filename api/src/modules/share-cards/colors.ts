/**
 * Card colours from the site theme (spec 060), with a contrast floor (spec 070): text that the theme would make
 * unreadable is drawn black or white instead.
 */
import type { SiteTheme, ThemeColors } from '../seo/seo.types.js';

export interface CardColors {
  background: string;
  text: string;
  muted: string;
  primary: string;
}

export const DEFAULT_COLORS: CardColors = { background: '#ffffff', text: '#111827', muted: '#4b5563', primary: '#2563eb' };
/** WCAG AA for normal text. */
export const MIN_CONTRAST = 4.5;

const HEX = /^#[0-9a-fA-F]{6}$/;
const valid = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio of two #RRGGBB colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on `background`. */
export function readableOn(background: string): string {
  return contrast('#000000', background) >= contrast('#ffffff', background) ? '#000000' : '#ffffff';
}

export function cardColors(theme: SiteTheme | null | undefined): CardColors {
  const base: ThemeColors = theme?.colors ?? {};
  const set: ThemeColors = theme?.mode === 'dark' ? { ...base, ...(theme.dark ?? {}) } : base;
  const pick = (key: keyof CardColors): string => (valid(set[key]) ? set[key].toLowerCase() : DEFAULT_COLORS[key]);
  const background = pick('background');
  let text = pick('text');
  if (contrast(text, background) < MIN_CONTRAST) text = readableOn(background);
  let muted = pick('muted');
  if (contrast(muted, background) < MIN_CONTRAST) muted = text;
  return { background, text, muted, primary: pick('primary') };
}
