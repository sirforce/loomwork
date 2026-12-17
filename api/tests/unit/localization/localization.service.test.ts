import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LocalizationService } from '../../../src/modules/localization/localization.service.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    organization: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    pageVersion: {
      findMany: vi.fn(),
    },
    postVersion: {
      findMany: vi.fn(),
    },
    collectionItemVersion: {
      findMany: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('LocalizationService', () => {
  let service: LocalizationService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new LocalizationService();
  });

  describe('isValidLocaleCode', () => {
    it('validates standard locale codes', () => {
      expect(service.isValidLocaleCode('en')).toBe(true);
      expect(service.isValidLocaleCode('es')).toBe(true);
      expect(service.isValidLocaleCode('fr')).toBe(true);
      expect(service.isValidLocaleCode('zh')).toBe(true);
    });

    it('validates locale codes with region', () => {
      expect(service.isValidLocaleCode('en-US')).toBe(true);
      expect(service.isValidLocaleCode('en-GB')).toBe(true);
      expect(service.isValidLocaleCode('fr-CA')).toBe(true);
      expect(service.isValidLocaleCode('zh-CN')).toBe(true);
    });

    it('rejects invalid locale codes', () => {
      expect(service.isValidLocaleCode('english')).toBe(false);
      expect(service.isValidLocaleCode('e')).toBe(false);
      expect(service.isValidLocaleCode('en-us')).toBe(false); // lowercase region
      expect(service.isValidLocaleCode('EN')).toBe(false); // uppercase language
      expect(service.isValidLocaleCode('en-USA')).toBe(false); // 3-letter region
    });
  });

  describe('getLocaleSettings', () => {
    it('returns organization locale settings', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {
          locales: ['en', 'es', 'fr'],
          default_locale: 'en',
        },
      } as never);

      const settings = await service.getLocaleSettings('org-1');

      expect(settings.locales).toEqual(['en', 'es', 'fr']);
      expect(settings.default_locale).toBe('en');
    });

    it('returns default settings when not configured', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {},
      } as never);

      const settings = await service.getLocaleSettings('org-1');

      expect(settings.locales).toEqual(['en']);
      expect(settings.default_locale).toBe('en');
    });

    it('throws error when organization not found', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(null);

      await expect(service.getLocaleSettings('non-existent')).rejects.toThrow();
    });
  });

  describe('addLocale', () => {
    it('adds a new locale to the organization', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {
          locales: ['en'],
          default_locale: 'en',
        },
      } as never);

      vi.mocked(prisma.organization.update).mockResolvedValue({} as never);

      const result = await service.addLocale('org-1', 'es');

      expect(result.locales).toContain('es');
      expect(prisma.organization.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'org-1' },
          data: expect.objectContaining({
            settings: expect.objectContaining({
              locales: ['en', 'es'],
            }),
          }),
        })
      );
    });

    it('throws error for invalid locale code', async () => {
      await expect(service.addLocale('org-1', 'invalid')).rejects.toThrow();
    });

    it('throws error when locale already exists', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {
          locales: ['en', 'es'],
          default_locale: 'en',
        },
      } as never);

      await expect(service.addLocale('org-1', 'es')).rejects.toThrow();
    });
  });

  describe('setDefaultLocale', () => {
    it('sets the default locale', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {
          locales: ['en', 'es', 'fr'],
          default_locale: 'en',
        },
      } as never);

      vi.mocked(prisma.organization.update).mockResolvedValue({} as never);

      const result = await service.setDefaultLocale('org-1', 'es');

      expect(result.default_locale).toBe('es');
      expect(prisma.organization.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'org-1' },
          data: expect.objectContaining({
            settings: expect.objectContaining({
              default_locale: 'es',
            }),
          }),
        })
      );
    });

    it('throws error when locale is not configured', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {
          locales: ['en'],
          default_locale: 'en',
        },
      } as never);

      await expect(service.setDefaultLocale('org-1', 'es')).rejects.toThrow();
    });
  });

  describe('getPageTranslationStatus', () => {
    it('returns translation status for each configured locale', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {
          locales: ['en', 'es', 'fr'],
          default_locale: 'en',
        },
      } as never);

      vi.mocked(prisma.pageVersion.findMany).mockResolvedValue([
        { locale: 'en', isDraft: false, createdAt: new Date('2024-01-15') },
        { locale: 'es', isDraft: true, createdAt: new Date('2024-01-14') },
      ] as never);

      const result = await service.getPageTranslationStatus('org-1', 'page-1');

      expect(result.locales['en'].status).toBe('published');
      expect(result.locales['es'].status).toBe('draft');
      expect(result.locales['fr'].status).toBe('missing');
    });
  });

  describe('getPostTranslationStatus', () => {
    it('returns translation status for each configured locale', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {
          locales: ['en', 'es'],
          default_locale: 'en',
        },
      } as never);

      vi.mocked(prisma.postVersion.findMany).mockResolvedValue([
        { locale: 'en', isDraft: false, createdAt: new Date('2024-01-15') },
      ] as never);

      const result = await service.getPostTranslationStatus('org-1', 'post-1');

      expect(result.locales['en'].status).toBe('published');
      expect(result.locales['es'].status).toBe('missing');
    });
  });

  describe('getCollectionItemTranslationStatus', () => {
    it('returns translation status for each configured locale', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org-1',
        settings: {
          locales: ['en', 'fr'],
          default_locale: 'en',
        },
      } as never);

      vi.mocked(prisma.collectionItemVersion.findMany).mockResolvedValue([
        { locale: 'en', isDraft: false, createdAt: new Date('2024-01-15') },
        { locale: 'fr', isDraft: false, createdAt: new Date('2024-01-16') },
      ] as never);

      const result = await service.getCollectionItemTranslationStatus('org-1', 'item-1');

      expect(result.locales['en'].status).toBe('published');
      expect(result.locales['fr'].status).toBe('published');
    });
  });
});
