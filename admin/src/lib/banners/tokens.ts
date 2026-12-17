/**
 * Banner tone colours for the preview (spec 061), computed exactly as the starters do
 * (`starters/nextjs/src/lib/loomwork/theme.ts`: `guardPalette` then `bannerTokens`), so the preview matches the
 * site. The contrast maths is the theme editor's (`@/lib/theme/contrast`), which is the same as the starters'.
 */
import { CONTRAST_PAIRS, checkPalette, fixPair, hexToRgb, isHex, rgbToHex, type Palette } from '@/lib/theme/contrast';
import { contrastRatio, nudgeForContrast } from '@/lib/theme/contrast';
import { fromStored, type SiteTheme } from '@/lib/theme/model';
import type { BannerTone } from './model';

/** `a` moved `t` (0 … 1) of the way to `b`, in sRGB. */
export function mixColors(a: string, b: string, t: number): string {
  const ca = hexToRgb(a) ?? [0, 0, 0];
  const cb = hexToRgb(b) ?? [0, 0, 0];
  return rgbToHex([0, 1, 2].map((i) => ca[i] + (cb[i] - ca[i]) * t) as [number, number, number]);
}

const BANNER_HUES = { success: '#1f7a3a', warning: '#b45309', critical: '#b3261e' } as const;

export interface ToneColours {
  bg: string;
  fg: string;
  accent: string;
}

/** Tinted background, text at AA (4.5:1) and accent at 3:1; critical is solid with white or black text at AA. */
export function bannerTokens(p: Palette): Record<BannerTone, ToneColours> {
  const out = {} as Record<BannerTone, ToneColours>;
  for (const tone of ['info', 'success', 'warning', 'critical'] as const) {
    const hue = tone === 'info' ? p.primary : BANNER_HUES[tone];
    if (tone === 'critical') {
      const solid = nudgeForContrast(hue, p.background, 3);
      const fg = contrastRatio('#ffffff', solid) >= contrastRatio('#000000', solid) ? '#ffffff' : '#000000';
      out[tone] = { bg: nudgeForContrast(solid, fg), fg, accent: fg };
    } else {
      const bg = mixColors(p.background, hue, tone === 'warning' ? 0.16 : 0.14);
      out[tone] = { bg, fg: nudgeForContrast(p.text, bg), accent: nudgeForContrast(hue, bg, 3) };
    }
  }
  return out;
}

/** The palette with failing pairs nudged in order, as the starters do before deriving tokens. */
export function guardPalette(palette: Palette): Palette {
  let p: Palette = Object.fromEntries(Object.entries(palette).map(([k, v]) => [k, isHex(v) ? v.toLowerCase() : v])) as unknown as Palette;
  for (const pair of CONTRAST_PAIRS) {
    const result = checkPalette(p).find((r) => r.id === pair.id);
    if (result && result.ratio !== null && !result.passes) p = fixPair(p, pair.id);
  }
  return p;
}

/** Light and dark palettes the site renders with: the stored theme over the starter defaults, guarded. */
export function previewPalettes(theme: SiteTheme | null | undefined): { light: Palette; dark: Palette } {
  const form = fromStored(theme ?? null);
  return { light: guardPalette(form.colors), dark: guardPalette(form.dark) };
}
