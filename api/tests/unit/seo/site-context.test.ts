import { describe, it, expect } from 'vitest';
import { contextFromSettings } from '../../../src/modules/seo/site.service.js';

describe('contextFromSettings locales', () => {
  it("includes the site's declared locales (for hreflang), default first", () => {
    const ctx = contextFromSettings({ site: { default_locale: 'en', locales: ['fr', 'en'] } });
    expect(ctx.locales).toEqual(['en', 'fr']);
  });

  it('merges localization settings and site locales without duplicates', () => {
    const ctx = contextFromSettings({ locales: ['en', 'de'], site: { locales: ['fr', 'de'] } });
    expect(ctx.locales).toEqual(['en', 'de', 'fr']);
  });

  it('falls back to the default locale alone', () => {
    expect(contextFromSettings({}).locales).toEqual(['en']);
  });
});
