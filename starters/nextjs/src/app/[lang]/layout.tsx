import type { Viewport } from 'next';
import '@/styles/globals.css';
import '@/styles/theme.css';
import '@/lib/loomwork/banners.css';
import '@/lib/loomwork/social.css';
import { Analytics } from '@/components/Analytics';
import { FormResult } from '@/components/FormResult';
import { Lightbox } from '@/components/Lightbox';
import { PreviewBanner } from '@/components/Layout';
import { getIndex, isPreview } from '@/lib/cms';
import { BANNER_SCRIPT_PATH } from '@/lib/loomwork/banners';
import { resolveSharing, SHARE_SCRIPT_PATH } from '@/lib/loomwork/social';
import { resolveTheme, themeAttributes, themeColors, themeCss, themePreloads, warnThemeInDevelopment, type ResolvedTheme } from '@/lib/loomwork/theme';

/** Does the site have any banners (spec 061)? Then the head loads /lw-banners.js. */
async function hasBanners(): Promise<boolean> {
  try {
    const banners = (await getIndex()).site.banners;
    return Array.isArray(banners) && banners.length > 0;
  } catch {
    return false;
  }
}

/**
 * Does the site show share bars on any page kind (spec 062)? Then the head loads /lw-share.js (deferred). Site-wide
 * rather than per page: client-side navigation keeps the layout, and the script picks up bars added later.
 */
async function sharesPages(): Promise<boolean> {
  try {
    return resolveSharing((await getIndex()).site.sharing).enabled_on.length > 0;
  } catch {
    return false;
  }
}

/** The site's theme (spec 060), or null when it has none or the API can't be reached (the stylesheet look). */
async function siteTheme(): Promise<ResolvedTheme | null> {
  try {
    const theme = resolveTheme((await getIndex()).site.theme);
    warnThemeInDevelopment(theme, process.env.NODE_ENV === 'development');
    return theme;
  } catch {
    return null;
  }
}

const DEFAULT_THEME_COLOR: Viewport['themeColor'] = [
  { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  { media: '(prefers-color-scheme: dark)', color: '#111318' },
];

export async function generateViewport(): Promise<Viewport> {
  const theme = await siteTheme();
  const colors = themeColors(theme);
  return {
    width: 'device-width',
    initialScale: 1,
    // Notched phones: the page may draw under the notch; the demo notices keep clear with env(safe-area-inset-*).
    viewportFit: 'cover',
    colorScheme: !theme || theme.mode === 'auto' ? 'light dark' : theme.mode,
    themeColor: colors.length ? colors.map((c) => ({ media: c.media, color: c.content })) : DEFAULT_THEME_COLOR,
  };
}

export default async function RootLayout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const [preview, theme, banners, share] = await Promise.all([isPreview(), siteTheme(), hasBanners(), sharesPages()]);
  const css = themeCss(theme);
  return (
    // suppressHydrationWarning: /lw-banners.js (blocking, in the head) marks <html> with data-lw-banners-js before
    // React hydrates, and the menu locks scrolling with a class on it. It covers <html>'s own attributes only.
    <html lang={lang} {...themeAttributes(theme)} suppressHydrationWarning>
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
        {themePreloads(theme).map((href) => (
          <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="" />
        ))}
        {css && <style id="lw-theme" dangerouslySetInnerHTML={{ __html: css }} />}
        {/* Blocking on purpose: it hides dismissed banners before they are painted (spec 061). Tiny and cached. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        {banners && <script src={BANNER_SCRIPT_PATH} />}
        {share && <script src={SHARE_SCRIPT_PATH} defer />}
      </head>
      <body>
        {preview && <PreviewBanner />}
        {children}
        <Analytics />
        <Lightbox />
        <FormResult />
      </body>
    </html>
  );
}
