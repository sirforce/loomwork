/**
 * Public site settings for every page: demo mode, Turnstile site key, analytics providers and cookie consent, and
 * the site's theme (spec 060). The hook writes the theme's attributes on <html> from locals.theme.
 */
import { readConsent } from '#lib/loomwork/analytics';
import { siteConfig, siteTheme } from '#lib/server/loomwork';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ request, locals }) => {
  const theme = await siteTheme(locals.preview);
  locals.theme = theme;
  return {
    site: siteConfig(),
    consent: readConsent(request.headers.get('cookie')),
    theme,
  };
};
