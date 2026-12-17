/**
 * Localization types and interfaces
 */

/**
 * Organization locale settings
 */
export interface LocaleSettings {
  locales: string[];
  default_locale: string;
}

/**
 * Locale status for a content item
 */
export type LocaleStatus = 'published' | 'draft' | 'missing';

/**
 * Locale info for a content item
 */
export interface LocaleInfo {
  status: LocaleStatus;
  updated_at?: string;
}

/**
 * Translation status response for content
 */
export interface TranslationStatus {
  locales: Record<string, LocaleInfo>;
}

/**
 * Version with locale information
 */
export interface VersionWithLocale {
  id: string;
  locale: string;
  isDraft: boolean;
  createdAt: Date;
}

/**
 * Response with locale fallback info
 */
export interface LocalizedResponse<T> {
  data: T & {
    locale: string;
    locale_fallback?: boolean;
    requested_locale?: string;
  };
}

/**
 * Localized fields input (nested by locale)
 */
export type LocalizedFields = Record<string, Record<string, unknown>>;

/**
 * Check if fields are localized (nested by locale code)
 */
export function isLocalizedFields(fields: unknown): fields is LocalizedFields {
  if (typeof fields !== 'object' || fields === null) return false;
  const keys = Object.keys(fields);
  if (keys.length === 0) return false;
  // Check if keys look like locale codes (e.g., en, es, fr, zh-CN)
  return keys.every(key => /^[a-z]{2}(-[A-Z]{2})?$/.test(key));
}
