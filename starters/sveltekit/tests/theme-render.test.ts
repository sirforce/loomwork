/**
 * Site themes in the page (spec 060): the root layout load reads the theme; the hook writes its variant attributes
 * on <html>; ThemeHead (in +layout.svelte) puts the token stylesheet, font preloads, color-scheme and theme-color in
 * the head; /manifest.webmanifest carries the theme colours. Without a theme, or without the API, nothing changes.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_THEME, themeHead, type ThemeHead } from '../src/lib/loomwork/theme-head';

const samples = resolve(__dirname, '..', '..', '..', 'samples');
const theme = (name: string) => JSON.parse(readFileSync(resolve(samples, name, 'content', 'pack.json'), 'utf8')).site.theme;

const state = vi.hoisted(() => ({ theme: null as unknown, fail: false, asked: [] as boolean[] }));
vi.mock('#lib/server/loomwork', async () => {
  const { NO_THEME, themeHead } = await import('../src/lib/loomwork/theme-head');
  const site = async (preview: boolean) => {
    state.asked.push(preview);
    if (state.fail) throw new Error('API down');
    return { name: 'Relay', organization: { logo: 'https://media.test/relay.svg' }, theme: state.theme };
  };
  return {
    PREVIEW_COOKIE: 'lw_preview',
    hasPreviewCookie: async () => false,
    siteConfig: () => ({ demo: false, analytics: {} }),
    loomwork: () => ({ site, redirectFor: async () => null }),
    siteTheme: async (preview: boolean) => {
      try {
        return themeHead((await site(preview)).theme);
      } catch {
        return NO_THEME;
      }
    },
  };
});

const { load } = await import('../src/routes/+layout.server');
const { handle } = await import('../src/hooks.server');
const { GET: manifest } = await import('../src/routes/manifest.webmanifest/+server');
const { default: ThemeHeadView } = await import('../src/lib/components/ThemeHead.svelte');

const appHtml = readFileSync(resolve(__dirname, '..', 'src', 'app.html'), 'utf8');

beforeEach(() => {
  state.theme = null;
  state.fail = false;
  state.asked = [];
});

/** The layout load, then the hook rendering app.html (as SvelteKit does for a page). */
async function page(preview = false): Promise<{ html: string; theme: ThemeHead }> {
  const locals: App.Locals = { preview };
  const data = (await (load as any)({ request: new Request('https://site.test/'), locals })) as { theme: ThemeHead };
  const event = { url: new URL('https://site.test/'), request: new Request('https://site.test/'), locals, cookies: { get: () => undefined } };
  let html = '';
  await handle({
    event: event as never,
    resolve: (async (_e: unknown, opts: { transformPageChunk: (c: { html: string; done: boolean }) => string }) => {
      html = opts.transformPageChunk({ html: appHtml, done: true });
      return new Response(html, { headers: { 'content-type': 'text/html' } });
    }) as never,
  });
  return { html, theme: data.theme };
}

describe('with a theme', () => {
  it('Relay: statement hero, elevated cards, pill buttons, round corners on <html>', async () => {
    state.theme = theme('relay');
    const { html } = await page();
    expect(html).toContain(
      '<html lang="en" data-lw-theme data-theme-mode="light" data-theme-header="inline" data-theme-hero="statement" data-theme-cards="elevated" data-theme-buttons="pill" data-theme-radius="round" data-theme-density="comfortable">'
    );
    // color-scheme is the theme's (ThemeHead), not a fixed one in app.html
    expect(html).not.toContain('color-scheme');
  });

  it('Halcyon Hart: dark, full-bleed, overlay; the head has the tokens, fonts and colours', async () => {
    state.theme = theme('halcyon-hart');
    const { html, theme: t } = await page();
    expect(html).toContain('data-theme-mode="dark" data-theme-header="inline" data-theme-hero="full-bleed" data-theme-cards="overlay" data-theme-buttons="pill"');
    const head = render(ThemeHeadView, { props: { theme: t } }).head;
    expect(head).toContain('<meta name="color-scheme" content="dark"');
    expect(head).toContain('<meta name="theme-color" content="#07060c"');
    expect(head).toContain('<link rel="manifest" href="/manifest.webmanifest"');
    expect(head).toContain('<link rel="preload" href="/fonts/bebas-neue-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin=""');
    expect(head).toContain('<link rel="preload" href="/fonts/dm-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin=""');
    expect(head).toMatch(/<style id="lw-theme">[^<]*font-family:'Bebas Neue'[^<]*--lw-primary:#ff3dae[^<]*<\/style>/);
  });

  it('an auto theme: a theme-color per scheme', () => {
    const head = render(ThemeHeadView, { props: { theme: themeHead({ ...theme('relay'), mode: 'auto' }) } }).head;
    expect(head).toContain('<meta name="color-scheme" content="light dark"');
    expect(head).toContain('media="(prefers-color-scheme: light)"');
    expect(head).toContain('media="(prefers-color-scheme: dark)"');
  });

  it('reads the draft settings in preview', async () => {
    state.theme = theme('relay');
    await page(true);
    expect(state.asked).toEqual([true]);
  });

  it('the manifest carries the theme colours, name and logo', async () => {
    state.theme = theme('halcyon-hart');
    const res = await (manifest as any)();
    expect(res.headers.get('content-type')).toBe('application/manifest+json; charset=utf-8');
    expect(await res.json()).toMatchObject({ name: 'Relay', theme_color: '#07060c', background_color: '#07060c', icons: [{ src: 'https://media.test/relay.svg', sizes: 'any' }] });
  });
});

describe('without a theme', () => {
  it('keeps the stylesheet look when the site has no theme or the API is down', async () => {
    for (const fail of [false, true]) {
      state.theme = null;
      state.fail = fail;
      const { html, theme: t } = await page();
      expect(t).toEqual(NO_THEME);
      expect(html).toContain('<html lang="en">');
      const head = render(ThemeHeadView, { props: { theme: t } }).head;
      expect(head).toContain('<meta name="color-scheme" content="light dark"');
      expect(head).not.toContain('lw-theme');
      expect(head).not.toContain('rel="preload"');
      expect(head).not.toContain('theme-color');
    }
  });

  it('the manifest falls back to the default colours', async () => {
    state.fail = true;
    expect(await (await (manifest as any)()).json()).toMatchObject({ name: 'Loomwork site', theme_color: '#ffffff' });
  });
});

describe('theme.css', () => {
  it('is loaded after app.css', () => {
    expect(readFileSync(resolve(__dirname, '..', 'src', 'routes', '+layout.svelte'), 'utf8')).toMatch(/import '\.\.\/app\.css';\s*import '\.\.\/theme\.css';/);
  });

  it('is identical in the Nuxt starter (as is theme-head.ts)', () => {
    const here = readFileSync(resolve(__dirname, '..', 'src', 'theme.css'), 'utf8');
    expect(readFileSync(resolve(__dirname, '..', '..', 'nuxt', 'app', 'assets', 'theme.css'), 'utf8')).toBe(here);
  });
});
