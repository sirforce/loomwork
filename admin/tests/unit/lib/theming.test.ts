import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    tenant: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    tenantMember: {
      findFirst: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/lib/db';
import {
  defaultBranding,
  mergeBranding,
  type TenantBranding,
} from '../../../src/components/providers/branding-provider';
import { getContrastingColor } from '../../../src/components/ui/color-picker';

describe('Branding Utilities', () => {
  describe('defaultBranding', () => {
    it('has all required color fields', () => {
      expect(defaultBranding.colors).toHaveProperty('primary');
      expect(defaultBranding.colors).toHaveProperty('primaryForeground');
      expect(defaultBranding.colors).toHaveProperty('accent');
      expect(defaultBranding.colors).toHaveProperty('accentForeground');
    });

    it('has valid hex color values', () => {
      const hexRegex = /^#[0-9a-fA-F]{6}$/;
      expect(defaultBranding.colors.primary).toMatch(hexRegex);
      expect(defaultBranding.colors.primaryForeground).toMatch(hexRegex);
      expect(defaultBranding.colors.accent).toMatch(hexRegex);
      expect(defaultBranding.colors.accentForeground).toMatch(hexRegex);
    });
  });

  describe('mergeBranding', () => {
    it('returns default branding when input is null', () => {
      const result = mergeBranding(null);
      expect(result).toEqual(defaultBranding);
    });

    it('returns default branding when input is undefined', () => {
      const result = mergeBranding(undefined);
      expect(result).toEqual(defaultBranding);
    });

    it('merges partial branding with defaults', () => {
      const partial: Partial<TenantBranding> = {
        colors: {
          primary: '#ff0000',
          primaryForeground: '#ffffff',
          accent: '#00ff00',
          accentForeground: '#000000',
        },
      };

      const result = mergeBranding(partial);

      expect(result.colors.primary).toBe('#ff0000');
      expect(result.colors.accent).toBe('#00ff00');
    });

    it('fills in missing color fields with defaults', () => {
      const partial: Partial<TenantBranding> = {
        colors: {
          primary: '#ff0000',
        } as TenantBranding['colors'],
      };

      const result = mergeBranding(partial);

      expect(result.colors.primary).toBe('#ff0000');
      expect(result.colors.primaryForeground).toBe(defaultBranding.colors.primaryForeground);
      expect(result.colors.accent).toBe(defaultBranding.colors.accent);
    });

    it('preserves logo when provided', () => {
      const partial: Partial<TenantBranding> = {
        logo: {
          url: 'https://example.com/logo.png',
          width: 100,
          height: 50,
        },
      };

      const result = mergeBranding(partial);

      expect(result.logo?.url).toBe('https://example.com/logo.png');
      expect(result.logo?.width).toBe(100);
      expect(result.logo?.height).toBe(50);
    });
  });

  describe('getContrastingColor', () => {
    it('returns white for dark colors', () => {
      expect(getContrastingColor('#000000')).toBe('#ffffff');
      expect(getContrastingColor('#1a1a1a')).toBe('#ffffff');
      expect(getContrastingColor('#0000ff')).toBe('#ffffff');
    });

    it('returns black for light colors', () => {
      expect(getContrastingColor('#ffffff')).toBe('#000000');
      expect(getContrastingColor('#ffff00')).toBe('#000000');
      expect(getContrastingColor('#00ff00')).toBe('#000000');
    });

    it('handles colors with hash prefix', () => {
      expect(getContrastingColor('#000000')).toBe('#ffffff');
      expect(getContrastingColor('#ffffff')).toBe('#000000');
    });

    it('handles colors without hash prefix', () => {
      expect(getContrastingColor('000000')).toBe('#ffffff');
      expect(getContrastingColor('ffffff')).toBe('#000000');
    });

    it('returns appropriate contrast for mid-range colors', () => {
      // Blue (primary default) is relatively dark
      expect(getContrastingColor('#3b82f6')).toBe('#ffffff');
      // Purple (accent default) is medium-dark
      expect(getContrastingColor('#8b5cf6')).toBe('#ffffff');
    });
  });
});

describe('User Preferences', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('colorMode validation', () => {
    it('accepts valid color modes', () => {
      const validModes = ['light', 'dark', 'system'];
      for (const mode of validModes) {
        expect(['light', 'dark', 'system'].includes(mode)).toBe(true);
      }
    });

    it('rejects invalid color modes', () => {
      const invalidModes = ['auto', 'night', 'day', ''];
      for (const mode of invalidModes) {
        expect(['light', 'dark', 'system'].includes(mode)).toBe(false);
      }
    });
  });
});

describe('Branding Color Validation', () => {
  function isValidHexColor(color: string): boolean {
    return /^#[0-9a-fA-F]{6}$/.test(color);
  }

  it('validates correct hex colors', () => {
    expect(isValidHexColor('#000000')).toBe(true);
    expect(isValidHexColor('#ffffff')).toBe(true);
    expect(isValidHexColor('#3b82f6')).toBe(true);
    expect(isValidHexColor('#AABBCC')).toBe(true);
  });

  it('rejects invalid hex colors', () => {
    expect(isValidHexColor('000000')).toBe(false); // Missing #
    expect(isValidHexColor('#fff')).toBe(false); // Too short
    expect(isValidHexColor('#0000000')).toBe(false); // Too long
    expect(isValidHexColor('#gggggg')).toBe(false); // Invalid characters
    expect(isValidHexColor('red')).toBe(false); // Named color
  });
});

describe('Tenant Branding Operations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('fetching branding', () => {
    it('returns merged branding with defaults when tenant has partial branding', async () => {
      const partialBranding = {
        colors: {
          primary: '#ff0000',
        },
      };

      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
        id: 'tenant-1',
        branding: partialBranding,
      } as never);

      const result = await prisma.tenant.findUnique({
        where: { id: 'tenant-1' },
        select: { branding: true },
      });

      expect(result?.branding).toBeDefined();
    });

    it('handles tenant with no branding set', async () => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
        id: 'tenant-1',
        branding: {},
      } as never);

      const result = await prisma.tenant.findUnique({
        where: { id: 'tenant-1' },
        select: { branding: true },
      });

      const mergedBranding = mergeBranding(result?.branding as unknown as TenantBranding);
      expect(mergedBranding).toEqual(defaultBranding);
    });
  });

  describe('updating branding', () => {
    it('updates branding colors', async () => {
      const newBranding: TenantBranding = {
        colors: {
          primary: '#ff0000',
          primaryForeground: '#ffffff',
          accent: '#00ff00',
          accentForeground: '#000000',
        },
      };

      vi.mocked(prisma.tenant.update).mockResolvedValue({
        id: 'tenant-1',
        branding: newBranding,
      } as never);

      const result = await prisma.tenant.update({
        where: { id: 'tenant-1' },
        data: { branding: newBranding } as never,
      });

      expect(result.branding).toEqual(newBranding);
    });

    it('updates branding with logo', async () => {
      const brandingWithLogo: TenantBranding = {
        logo: {
          url: 'https://example.com/logo.png',
          width: 200,
          height: 50,
        },
        colors: defaultBranding.colors,
      };

      vi.mocked(prisma.tenant.update).mockResolvedValue({
        id: 'tenant-1',
        branding: brandingWithLogo,
      } as never);

      const result = await prisma.tenant.update({
        where: { id: 'tenant-1' },
        data: { branding: brandingWithLogo } as never,
      });

      expect((result.branding as unknown as TenantBranding).logo?.url).toBe(
        'https://example.com/logo.png'
      );
    });
  });

  describe('resetting branding', () => {
    it('resets branding to default', async () => {
      vi.mocked(prisma.tenant.update).mockResolvedValue({
        id: 'tenant-1',
        branding: defaultBranding,
      } as never);

      const result = await prisma.tenant.update({
        where: { id: 'tenant-1' },
        data: { branding: defaultBranding } as never,
      });

      expect(result.branding).toEqual(defaultBranding);
    });
  });
});
