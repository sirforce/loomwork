/**
 * Localization service
 * Handles locale configuration and validation
 */

import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import type { Prisma } from '@prisma/client';
import type { LocaleSettings, TranslationStatus, LocaleInfo } from './localization.types.js';

// Valid locale code pattern: ISO 639-1 (2 letter) optionally with ISO 3166-1 region
const LOCALE_PATTERN = /^[a-z]{2}(-[A-Z]{2})?$/;

export class LocalizationService {
  /**
   * Validate a locale code format
   */
  isValidLocaleCode(locale: string): boolean {
    return LOCALE_PATTERN.test(locale);
  }

  /**
   * Get organization locale settings
   */
  async getLocaleSettings(organizationId: string): Promise<LocaleSettings> {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });

    if (!org) {
      throw ApiError.notFound('Organization');
    }

    const settings = org.settings as Record<string, unknown>;
    return {
      locales: (settings.locales as string[]) || ['en'],
      default_locale: (settings.default_locale as string) || 'en',
    };
  }

  /**
   * Get available locales for an organization
   */
  async getLocales(organizationId: string): Promise<{ locales: string[]; default_locale: string }> {
    const settings = await this.getLocaleSettings(organizationId);
    return {
      locales: settings.locales,
      default_locale: settings.default_locale,
    };
  }

  /**
   * Add a new locale to the organization (append only - cannot be removed)
   */
  async addLocale(organizationId: string, locale: string): Promise<LocaleSettings> {
    if (!this.isValidLocaleCode(locale)) {
      throw ApiError.badRequest(`Invalid locale code: ${locale}. Must be ISO format (e.g., en, es, fr-CA).`);
    }

    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });

    if (!org) {
      throw ApiError.notFound('Organization');
    }

    const settings = org.settings as Record<string, unknown>;
    const locales = (settings.locales as string[]) || ['en'];
    const defaultLocale = (settings.default_locale as string) || 'en';

    if (locales.includes(locale)) {
      throw ApiError.badRequest(`Locale '${locale}' already exists`);
    }

    const newLocales = [...locales, locale];

    await prisma.organization.update({
      where: { id: organizationId },
      data: {
        settings: {
          ...settings,
          locales: newLocales,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      locales: newLocales,
      default_locale: defaultLocale,
    };
  }

  /**
   * Set the default locale (must be an existing locale)
   */
  async setDefaultLocale(organizationId: string, locale: string): Promise<LocaleSettings> {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { settings: true },
    });

    if (!org) {
      throw ApiError.notFound('Organization');
    }

    const settings = org.settings as Record<string, unknown>;
    const locales = (settings.locales as string[]) || ['en'];

    if (!locales.includes(locale)) {
      throw ApiError.badRequest(`Locale '${locale}' is not configured. Add it first.`);
    }

    await prisma.organization.update({
      where: { id: organizationId },
      data: {
        settings: {
          ...settings,
          default_locale: locale,
        } as Prisma.InputJsonValue,
      },
    });

    return {
      locales,
      default_locale: locale,
    };
  }

  /**
   * Validate that a locale is configured for the organization
   */
  async validateLocale(organizationId: string, locale: string): Promise<void> {
    const settings = await this.getLocaleSettings(organizationId);
    if (!settings.locales.includes(locale)) {
      throw ApiError.badRequest(`Locale '${locale}' is not configured for this organization`);
    }
  }

  /**
   * Get translation status for a page
   */
  async getPageTranslationStatus(
    organizationId: string,
    pageId: string
  ): Promise<TranslationStatus> {
    const settings = await this.getLocaleSettings(organizationId);

    const versions = await prisma.pageVersion.findMany({
      where: { pageId },
      select: {
        locale: true,
        isDraft: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const localeStatuses: Record<string, LocaleInfo> = {};

    for (const locale of settings.locales) {
      const versionsForLocale = versions.filter(v => v.locale === locale);

      const latestVersion = versionsForLocale[0];
      if (!latestVersion) {
        localeStatuses[locale] = { status: 'missing' };
      } else {
        localeStatuses[locale] = {
          status: latestVersion.isDraft ? 'draft' : 'published',
          updated_at: latestVersion.createdAt.toISOString(),
        };
      }
    }

    return { locales: localeStatuses };
  }

  /**
   * Get translation status for a post
   */
  async getPostTranslationStatus(
    organizationId: string,
    postId: string
  ): Promise<TranslationStatus> {
    const settings = await this.getLocaleSettings(organizationId);

    const versions = await prisma.postVersion.findMany({
      where: { postId },
      select: {
        locale: true,
        isDraft: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const localeStatuses: Record<string, LocaleInfo> = {};

    for (const locale of settings.locales) {
      const versionsForLocale = versions.filter(v => v.locale === locale);

      const latestVersion = versionsForLocale[0];
      if (!latestVersion) {
        localeStatuses[locale] = { status: 'missing' };
      } else {
        localeStatuses[locale] = {
          status: latestVersion.isDraft ? 'draft' : 'published',
          updated_at: latestVersion.createdAt.toISOString(),
        };
      }
    }

    return { locales: localeStatuses };
  }

  /**
   * Get translation status for a collection item
   */
  async getCollectionItemTranslationStatus(
    organizationId: string,
    itemId: string
  ): Promise<TranslationStatus> {
    const settings = await this.getLocaleSettings(organizationId);

    const versions = await prisma.collectionItemVersion.findMany({
      where: { collectionItemId: itemId },
      select: {
        locale: true,
        isDraft: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const localeStatuses: Record<string, LocaleInfo> = {};

    for (const locale of settings.locales) {
      const versionsForLocale = versions.filter(v => v.locale === locale);

      const latestVersion = versionsForLocale[0];
      if (!latestVersion) {
        localeStatuses[locale] = { status: 'missing' };
      } else {
        localeStatuses[locale] = {
          status: latestVersion.isDraft ? 'draft' : 'published',
          updated_at: latestVersion.createdAt.toISOString(),
        };
      }
    }

    return { locales: localeStatuses };
  }
}

export const localizationService = new LocalizationService();
