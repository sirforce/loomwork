import { NO_THEME, type ThemeHead } from '../../shared/loomwork/theme-head';

/**
 * The site's theme (spec 060) in the page: variant attributes on <html>, the token stylesheet and font preloads in
 * the head, and colour-scheme / theme-color from the theme. Without a theme the stylesheet's own look stays.
 */
export function themeHeadInput(t: ThemeHead) {
  return {
    htmlAttrs: { ...t.attrs },
    meta: [
      { key: 'color-scheme', name: 'color-scheme', content: t.colorScheme },
      ...t.colors.map((c, i) => ({ key: `theme-color-${i}`, name: 'theme-color', content: c.content, ...(c.media && { media: c.media }) })),
    ],
    link: [
      { key: 'manifest', rel: 'manifest', href: '/manifest.webmanifest' },
      ...t.preloads.map((href, i) => ({ key: `font-${i}`, rel: 'preload', href, as: 'font', type: 'font/woff2', crossorigin: '' })),
    ],
    // themeCss() contains no "<" and no free text: every value was validated
    style: t.css ? [{ key: 'lw-theme', id: 'lw-theme', innerHTML: t.css }] : [],
  };
}

/** Fetches the theme once (server-side; the payload carries it to the browser) and sets the head. */
export async function useSiteTheme() {
  const theme = useFetch<ThemeHead>('/api/theme', { key: 'lw-theme' });
  // useHead before the await: it needs the Nuxt instance, which an await in setup loses.
  // unhead's typed unions are stricter than these plain objects.
  useHead(() => themeHeadInput(theme.data.value ?? NO_THEME) as never);
  await theme;
}
