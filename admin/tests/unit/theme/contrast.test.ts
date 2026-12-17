import { describe, it, expect } from 'vitest';
import {
  AA_TEXT,
  contrastRatio,
  formatRatio,
  hexToRgb,
  hslToHex,
  hexToHsl,
  nudgeForContrast,
  relativeLuminance,
  checkPalette,
  fixPair,
  CONTRAST_PAIRS,
} from '@/lib/theme/contrast';

describe('colour maths', () => {
  it('parses #RRGGBB', () => {
    expect(hexToRgb('#ff8000')).toEqual([255, 128, 0]);
    expect(hexToRgb('#FFFFFF')).toEqual([255, 255, 255]);
    expect(hexToRgb('nope')).toBeNull();
    expect(hexToRgb('#fff')).toBeNull();
  });

  it('computes WCAG relative luminance', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBe(1);
    expect(relativeLuminance('#808080')).toBeCloseTo(0.2159, 3);
  });

  it('computes WCAG contrast ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    // order does not matter
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(contrastRatio('#ffffff', '#767676'), 10);
    // #767676 on white is the classic just-passing grey (4.54:1)
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('never rounds a failing ratio up to a pass when displayed', () => {
    expect(formatRatio(4.4999)).toBe('4.49:1');
    expect(formatRatio(21)).toBe('21.00:1');
  });

  it('round-trips through HSL', () => {
    for (const hex of ['#b8501c', '#0f6e6e', '#ffffff', '#000000', '#5b5bd6']) {
      const [h, s, l] = hexToHsl(hex)!;
      expect(hslToHex(h, s, l).toLowerCase()).toBe(hex);
    }
  });
});

describe('nudgeForContrast', () => {
  it('returns the colour unchanged when it already passes', () => {
    expect(nudgeForContrast('#000000', '#ffffff')).toBe('#000000');
  });

  it('darkens a light-on-light colour just enough to reach AA', () => {
    const fixed = nudgeForContrast('#F25C19', '#FFFFFF');
    expect(contrastRatio(fixed, '#FFFFFF')).toBeGreaterThanOrEqual(AA_TEXT);
    // keeps the hue (still an orange), and stays close: not black
    const [h] = hexToHsl(fixed)!;
    expect(Math.abs(h - hexToHsl('#F25C19')![0])).toBeLessThan(3);
    expect(relativeLuminance(fixed)).toBeGreaterThan(0.1);
  });

  it('lightens text on a dark background', () => {
    const fixed = nudgeForContrast('#555555', '#111111');
    expect(contrastRatio(fixed, '#111111')).toBeGreaterThanOrEqual(AA_TEXT);
    expect(relativeLuminance(fixed)).toBeGreaterThan(relativeLuminance('#555555'));
  });

  it('falls back to black or white when lightness alone cannot get there', () => {
    const fixed = nudgeForContrast('#777777', '#777777', 21);
    expect(['#000000', '#ffffff']).toContain(fixed);
  });
});

describe('palette checks', () => {
  const palette = {
    background: '#FFFFFF',
    surface: '#F3F4F6',
    text: '#17181C',
    muted: '#5D6068',
    primary: '#F25C19',
    on_primary: '#FFFFFF',
    accent: '#2E3138',
    border: '#E3E5EA',
  };

  it('checks the four pairs the spec names', () => {
    expect(CONTRAST_PAIRS.map((p) => p.id)).toEqual(['text-background', 'text-surface', 'on_primary-primary', 'muted-background']);
    const results = checkPalette(palette);
    expect(results.find((r) => r.id === 'text-background')!.passes).toBe(true);
    const button = results.find((r) => r.id === 'on_primary-primary')!;
    expect(button.passes).toBe(false);
    expect(button.ratio).toBeLessThan(AA_TEXT);
  });

  it('skips a pair when a colour is not a valid hex yet', () => {
    const results = checkPalette({ ...palette, text: '#12' });
    expect(results.find((r) => r.id === 'text-background')!.ratio).toBeNull();
  });

  it('fixes a pair by nudging the colour the pair names (the button colour for on_primary/primary)', () => {
    const fixed = fixPair(palette, 'on_primary-primary');
    expect(fixed.on_primary).toBe(palette.on_primary);
    expect(fixed.primary).not.toBe(palette.primary);
    expect(contrastRatio(fixed.on_primary, fixed.primary)).toBeGreaterThanOrEqual(AA_TEXT);
    // everything else untouched
    expect({ ...fixed, primary: palette.primary }).toEqual(palette);
  });

  it('fixes text so it passes on both background and surface', () => {
    const p = { ...palette, background: '#FFFFFF', surface: '#E9E9E9', text: '#808080' };
    const fixed = fixPair(p, 'text-background');
    expect(contrastRatio(fixed.text, fixed.background)).toBeGreaterThanOrEqual(AA_TEXT);
    const fixed2 = fixPair(p, 'text-surface');
    expect(contrastRatio(fixed2.text, fixed2.surface)).toBeGreaterThanOrEqual(AA_TEXT);
  });
});
