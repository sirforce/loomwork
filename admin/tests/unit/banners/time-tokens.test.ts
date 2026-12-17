import { describe, it, expect } from 'vitest';
import { formatUtc, fromZonedInput, isValidTimeZone, timeZones, toZonedInput } from '@/lib/banners/time';
import { bannerTokens, mixColors, previewPalettes } from '@/lib/banners/tokens';
import { contrastRatio } from '@/lib/theme/contrast';
import { STARTER_THEME, THEME_PRESETS } from '@/lib/theme/model';

describe('time zones', () => {
  it('converts a wall-clock time in a zone to UTC and back', () => {
    expect(fromZonedInput('2026-12-24T09:00', 'America/New_York')).toBe('2026-12-24T14:00:00.000Z');
    expect(fromZonedInput('2026-07-01T09:00', 'America/New_York')).toBe('2026-07-01T13:00:00.000Z');
    expect(fromZonedInput('2026-12-24T09:00', 'Asia/Kolkata')).toBe('2026-12-24T03:30:00.000Z');
    expect(fromZonedInput('2026-12-24T09:00', 'UTC')).toBe('2026-12-24T09:00:00.000Z');
    expect(toZonedInput('2026-12-24T14:00:00.000Z', 'America/New_York')).toBe('2026-12-24T09:00');
    expect(toZonedInput('2026-12-24T03:30:00Z', 'Asia/Kolkata')).toBe('2026-12-24T09:00');
  });

  it('handles empty and invalid values', () => {
    expect(fromZonedInput('', 'UTC')).toBeNull();
    expect(fromZonedInput('nonsense', 'UTC')).toBeNull();
    expect(toZonedInput(null, 'UTC')).toBe('');
  });

  it('formats UTC for display', () => {
    expect(formatUtc('2026-12-24T14:00:00.000Z')).toBe('2026-12-24 14:00 UTC');
  });

  it('knows the IANA zones', () => {
    expect(isValidTimeZone('Europe/London')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(timeZones()).toContain('America/New_York');
    expect(timeZones()).toContain('UTC');
  });
});

describe('banner tone colours (same maths as the starters)', () => {
  it('mixes in sRGB', () => {
    expect(mixColors('#ffffff', '#000000', 0.5)).toBe('#808080');
    expect(mixColors('#ffffff', '#1f7a3a', 0)).toBe('#ffffff');
  });

  it('meets AA for text and 3:1 for the accent on every tone, preset and scheme', () => {
    const themes = [STARTER_THEME, ...THEME_PRESETS.map((p) => p.theme)];
    for (const theme of themes) {
      const palettes = previewPalettes(theme as never);
      for (const scheme of ['light', 'dark'] as const) {
        const tokens = bannerTokens(palettes[scheme]);
        for (const tone of ['info', 'success', 'warning', 'critical'] as const) {
          const t = tokens[tone];
          expect(contrastRatio(t.fg, t.bg)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(t.accent, t.bg)).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it('tints the background for non-critical tones and makes critical solid', () => {
    const p = { ...STARTER_THEME.colors, background: '#ffffff', text: '#111111', primary: '#2563eb' };
    const t = bannerTokens(p);
    expect(t.success.bg).toBe(mixColors('#ffffff', '#1f7a3a', 0.14));
    expect(t.warning.bg).toBe(mixColors('#ffffff', '#b45309', 0.16));
    expect(t.info.bg).toBe(mixColors('#ffffff', '#2563eb', 0.14));
    expect(t.critical.fg).toBe('#ffffff');
    expect(t.critical.accent).toBe('#ffffff');
    expect(t.critical.bg).toBe('#b3261e');
  });

  it('uses the starter defaults when the site has no theme', () => {
    const palettes = previewPalettes(null);
    expect(palettes.light.background.toLowerCase()).toBe(STARTER_THEME.colors.background.toLowerCase());
  });
});
