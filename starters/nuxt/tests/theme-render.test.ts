/**
 * Site themes in the page (spec 060): /api/theme hands the app the theme's <html> attributes, head stylesheet,
 * font preloads and colours; app.vue puts them in the head (useSiteTheme → useHead); /manifest.webmanifest carries
 * the theme colours. Without a theme, or without the API, nothing changes.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_THEME, htmlAttributes, themeHead, type ThemeHead } from '../shared/loomwork/theme-head';
import { themeHeadInput } from '../app/composables/useSiteTheme';

const samples = resolve(__dirname, '..', '..', '..', 'samples');
const theme = (name: string) => JSON.parse(readFileSync(resolve(samples, name, 'content', 'pack.json'), 'utf8')).site.theme;

const state = vi.hoisted(() => ({ theme: null as unknown, fail: false, preview: false, asked: [] as boolean[], headers: {} as Record<string, string> }));

// Nitro's auto-imports, as the server routes use them
vi.stubGlobal('defineEventHandler', (h: unknown) => h);
vi.stubGlobal('isPreview', async () => state.preview);
vi.stubGlobal('setResponseHeader', (_e: unknown, k: string, v: string) => (state.headers[k] = v));
vi.stubGlobal('useLoomwork', () => ({
  site: async (preview: boolean) => {
    state.asked.push(preview);
    if (state.fail) throw new Error('API down');
    return { name: 'Harbor Table', organization: { logo: 'https://media.test/logo.svg' }, theme: state.theme };
  },
}));

const { default: themeRoute } = await import('../server/api/theme.get');
const { default: manifestRoute } = await import('../server/routes/manifest.webmanifest');
const event = {} as never;

beforeEach(() => {
  state.theme = null;
  state.fail = false;
  state.preview = false;
  state.asked = [];
  state.headers = {};
});

describe('/api/theme', () => {
  it('Harbor Table: dark, full-bleed hero, overlay cards, outline buttons, spacious; Cormorant Garamond and DM Sans', async () => {
    state.theme = theme('harbor-table');
    const head = (await themeRoute(event)) as ThemeHead;
    expect(htmlAttributes(head.attrs)).toBe(
      ' data-lw-theme data-theme-mode="dark" data-theme-header="inline" data-theme-hero="full-bleed" data-theme-cards="overlay" data-theme-buttons="outline" data-theme-radius="subtle" data-theme-density="spacious"'
    );
    expect(head.colorScheme).toBe('dark');
    expect(head.colors).toEqual([{ content: '#0b1422' }]);
    expect(head.preloads).toEqual(['/fonts/cormorant-garamond-latin-700-normal.woff2', '/fonts/dm-sans-latin-400-normal.woff2']);
    expect(head.css).toContain("font-family:'Cormorant Garamond'");
    expect(head.css).toContain('--lw-primary:#c9a45c');
    expect(head.css).not.toContain('<');
    expect(state.headers['cache-control']).toMatch(/^public/);
  });

  it('reads the draft settings in preview, never cached', async () => {
    state.theme = theme('harbor-table');
    state.preview = true;
    await themeRoute(event);
    expect(state.asked).toEqual([true]);
    expect(state.headers['cache-control']).toBe('private, no-store');
  });

  it('no theme, or the API down: nothing', async () => {
    expect(await themeRoute(event)).toEqual(NO_THEME);
    state.fail = true;
    expect(await themeRoute(event)).toEqual(NO_THEME);
  });
});

describe('the head (useSiteTheme)', () => {
  it('attributes on <html>, tokens, preloads, theme-color and color-scheme', () => {
    const input = themeHeadInput(themeHead(theme('harbor-table')));
    expect(input.htmlAttrs).toMatchObject({ 'data-lw-theme': '', 'data-theme-hero': 'full-bleed', 'data-theme-cards': 'overlay' });
    expect(input.meta).toEqual([
      { key: 'color-scheme', name: 'color-scheme', content: 'dark' },
      { key: 'theme-color-0', name: 'theme-color', content: '#0b1422' },
    ]);
    expect(input.link).toEqual([
      { key: 'manifest', rel: 'manifest', href: '/manifest.webmanifest' },
      { key: 'font-0', rel: 'preload', href: '/fonts/cormorant-garamond-latin-700-normal.woff2', as: 'font', type: 'font/woff2', crossorigin: '' },
      { key: 'font-1', rel: 'preload', href: '/fonts/dm-sans-latin-400-normal.woff2', as: 'font', type: 'font/woff2', crossorigin: '' },
    ]);
    expect(input.style).toHaveLength(1);
    expect(input.style[0]).toMatchObject({ key: 'lw-theme', id: 'lw-theme' });
    expect(input.style[0]!.innerHTML).toContain('--lw-bg:#0b1422');
  });

  it('an auto theme: both schemes, a theme-color for each', () => {
    const input = themeHeadInput(themeHead({ ...theme('relay'), mode: 'auto' }));
    expect(input.meta[0]).toMatchObject({ content: 'light dark' });
    expect(input.meta.filter((m) => m.name === 'theme-color').map((m) => m.media)).toEqual(['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)']);
  });

  it('without a theme: the stylesheet look (light and dark), no preloads or style', () => {
    const input = themeHeadInput(NO_THEME);
    expect(input.htmlAttrs).toEqual({});
    expect(input.meta).toEqual([{ key: 'color-scheme', name: 'color-scheme', content: 'light dark' }]);
    expect(input.link).toEqual([{ key: 'manifest', rel: 'manifest', href: '/manifest.webmanifest' }]);
    expect(input.style).toEqual([]);
  });

  it('app.vue uses it; theme.css loads after site.css; color-scheme comes from the theme', () => {
    expect(readFileSync(resolve(__dirname, '..', 'app', 'app.vue'), 'utf8')).toMatch(/useSiteTheme\(\)/);
    const config = readFileSync(resolve(__dirname, '..', 'nuxt.config.ts'), 'utf8');
    expect(config).not.toContain("'color-scheme'");
    expect(config).toMatch(/css: \['~\/assets\/site\.css', '~\/assets\/theme\.css'(, '[^']+')*\]/);
  });
});

describe('/manifest.webmanifest', () => {
  it('carries the theme colours, the name and the logo', async () => {
    state.theme = theme('harbor-table');
    const body = JSON.parse((await manifestRoute(event)) as string);
    expect(body).toMatchObject({ name: 'Harbor Table', theme_color: '#0b1422', background_color: '#0b1422', icons: [{ src: 'https://media.test/logo.svg', sizes: 'any' }] });
    expect(state.headers['content-type']).toBe('application/manifest+json; charset=utf-8');
  });

  it('falls back to the default colours when the API is down', async () => {
    state.fail = true;
    expect(JSON.parse((await manifestRoute(event)) as string)).toMatchObject({ name: 'Loomwork site', theme_color: '#ffffff' });
  });
});

describe('theme.css', () => {
  const css = readFileSync(resolve(__dirname, '..', 'app', 'assets', 'theme.css'), 'utf8');

  it('has a rule for every variant the spec lists', () => {
    for (const [key, values] of Object.entries({
      header: ['centered', 'masthead', 'minimal'],
      hero: ['full-bleed', 'editorial', 'statement'],
      cards: ['flat', 'bordered', 'elevated', 'overlay'],
      buttons: ['square', 'pill', 'outline'],
      density: ['compact', 'spacious'],
    })) {
      for (const v of values) expect(css, `${key}=${v}`).toContain(`[data-theme-${key}='${v}']`);
    }
  });

  it('applies only with a theme: every selector starts at html[data-…]', () => {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '');
    for (const m of bare.matchAll(/(?:^|[{};])\s*([^@{};]+?)\s*\{/g)) {
      for (const part of m[1]!.split(/,(?![^(]*\))/)) expect(part.trim(), part).toMatch(/^(:where\()?html(\[data-|:is\(\[data-)/);
    }
  });

  it('never restyles the demo bar or the sample pill colours', () => {
    expect(css).not.toMatch(/\.demo-bar[^{]*\{[^}]*(background|color)\s*:/);
    expect(css).not.toMatch(/\.sample-badge[^{]*\{[^}]*(background|color)\s*:/);
  });

  it('is identical in the SvelteKit starter', () => {
    expect(readFileSync(resolve(__dirname, '..', '..', 'sveltekit', 'src', 'theme.css'), 'utf8')).toBe(css);
  });

  it('theme-head.ts is identical in the SvelteKit starter', () => {
    const here = readFileSync(resolve(__dirname, '..', 'shared', 'loomwork', 'theme-head.ts'), 'utf8');
    expect(readFileSync(resolve(__dirname, '..', '..', 'sveltekit', 'src', 'lib', 'loomwork', 'theme-head.ts'), 'utf8')).toBe(here);
  });
});
