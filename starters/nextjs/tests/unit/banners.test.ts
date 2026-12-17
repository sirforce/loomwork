/**
 * Notification banners (spec 061): selection, markup, the browser script and the tone colours.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  activeBanners,
  bannerCacheTtl,
  bannerCollapsedLabel,
  bannerMessageHtml,
  bannerPathMatches,
  bannersBlockHtml,
  bannersHtml,
  bannersOutdated,
  BANNER_SCRIPT,
  type BannerInput,
} from '../../src/lib/loomwork/banners';
import { bannerTokens, contrastRatio, resolveTheme } from '../../src/lib/loomwork/theme';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const b = (over: Partial<BannerInput> = {}): BannerInput => ({ id: 'x', message: 'Hello', tone: 'info', scope: 'site', updated_at: '2026-12-01T00:00:00.000Z', ...over });
const ids = (list: BannerInput[], path = '/', locale: string | null = 'en', now = NOW) => activeBanners(list, { path, locale, now }).map((x) => x.id);

describe('activeBanners', () => {
  it('shows banners inside their window only (start inclusive, end exclusive, either open)', () => {
    const list = [
      b({ id: 'open' }),
      b({ id: 'live', starts_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-31T00:00:00Z' }),
      b({ id: 'future', starts_at: '2026-12-20T00:00:00Z' }),
      b({ id: 'past', ends_at: '2026-12-17T12:00:00Z' }),
      b({ id: 'starts-now', starts_at: '2026-12-17T12:00:00Z' }),
    ];
    expect(ids(list)).toEqual(['open', 'live', 'starts-now']);
  });

  it('respects scope, exact paths, prefixes and exclusions', () => {
    const list = [
      b({ id: 'site', exclude_paths: ['/checkout', '/shop/*'] }),
      b({ id: 'reservations', scope: 'pages', paths: ['/reservations'] }),
      b({ id: 'blog', scope: 'pages', paths: ['/blog/*'] }),
    ];
    expect(ids(list, '/')).toEqual(['site']);
    expect(ids(list, '/reservations/')).toEqual(['site', 'reservations']);
    expect(ids(list, '/reservations/private')).toEqual(['site']);
    expect(ids(list, '/blog')).toEqual(['site', 'blog']);
    expect(ids(list, '/blog/roasting?x=1')).toEqual(['site', 'blog']);
    expect(ids(list, '/blogroll')).toEqual(['site']);
    expect(ids(list, '/checkout')).toEqual([]);
    expect(ids(list, '/shop/beans')).toEqual([]);
  });

  it('matches path rules', () => {
    expect(bannerPathMatches('/', '/')).toBe(true);
    expect(bannerPathMatches('/', '/about')).toBe(false);
    expect(bannerPathMatches('/*', '/anything/here')).toBe(true);
    expect(bannerPathMatches('/shop/', '/shop')).toBe(true);
  });

  it('limits banners to their locales and uses localized text', () => {
    const list = [
      b({ id: 'all', translations: { fr: { message: 'Bonjour', title: 'Avis', link: { label: 'Voir', url: '/fr/voir' } } } }),
      b({ id: 'en-only', locales: ['en'] }),
      b({ id: 'fr-only', locales: ['fr'] }),
    ];
    expect(ids(list, '/', 'en')).toEqual(['all', 'en-only']);
    expect(ids(list, '/', 'en-GB')).toEqual(['all', 'en-only']);
    expect(ids(list, '/', 'fr')).toEqual(['all', 'fr-only']);
    const [fr] = activeBanners(list, { path: '/', locale: 'fr', now: NOW });
    expect(fr).toMatchObject({ message: 'Bonjour', title: 'Avis', link: { label: 'Voir', url: '/fr/voir' } });
  });

  it('keys each banner by id and updated_at, normalises fields and skips malformed ones', () => {
    const [one] = activeBanners([b({ id: 'a', tone: 'party', link: { label: 'x', url: 'javascript:alert(1)' } }), { message: 'no id' }, null, 'x'], { path: '/', now: NOW });
    expect(one).toEqual({ id: 'a', key: 'a@2026-12-01T00:00:00.000Z', tone: 'info', title: null, message: 'Hello', link: null, dismissible: false, collapsible: false });
    expect(activeBanners(undefined, { path: '/' })).toEqual([]);
  });
});

describe('cache helpers', () => {
  const site = { banners_next_change_at: new Date(NOW + 30_000).toISOString() };
  it('caps a cache lifetime at the next banner change', () => {
    expect(bannerCacheTtl(site, 300_000, NOW)).toBe(30_000);
    expect(bannerCacheTtl(site, 10_000, NOW)).toBe(10_000);
    expect(bannerCacheTtl({}, 300_000, NOW)).toBe(300_000);
    expect(bannerCacheTtl({ banners_next_change_at: new Date(NOW - 5).toISOString() }, 300_000, NOW)).toBe(1_000);
  });
  it('knows when fetched settings are past their next change', () => {
    expect(bannersOutdated(site, NOW)).toBe(false);
    expect(bannersOutdated(site, NOW + 30_000)).toBe(true);
    expect(bannersOutdated({ banners_next_change_at: null }, NOW)).toBe(false);
  });
});

describe('markup', () => {
  const view = (over: Partial<BannerInput> = {}) => activeBanners([b(over)], { path: '/', now: NOW });

  it('escapes text and renders bold and safe links only', () => {
    expect(bannerMessageHtml('<b>x</b> **bold** [visit](/visit) [bad](javascript:void0) [ext](https://e.example/?a=1&b=2)')).toBe(
      '&lt;b&gt;x&lt;/b&gt; <strong>bold</strong> <a href="/visit">visit</a> bad <a href="https://e.example/?a=1&amp;b=2">ext</a>',
    );
  });

  it('is a labelled region; only critical banners are alerts', () => {
    const info = bannersHtml(view({ title: 'Holidays' }));
    expect(info).toContain('role="region" aria-label="Notice: Holidays"');
    expect(info).not.toContain('role="alert"');
    const critical = bannersHtml(view({ tone: 'critical', title: 'Recall' }));
    expect(critical).toContain('aria-label="Important notice: Recall"');
    expect(critical).toContain('<p class="lw-banner__text" role="alert">');
  });

  it('renders real buttons only when the banner can be dismissed or collapsed', () => {
    expect(bannersHtml(view())).not.toContain('<button');
    const both = bannersHtml(view({ title: 'Mondays', dismissible: true, collapsible: true }));
    expect(both).toContain('data-lw-banner-dismissible=""');
    expect(both).toContain('<button type="button" class="lw-banner__btn lw-banner__toggle" data-lw-banner-toggle="" aria-expanded="true" aria-controls="lw-banner-0-body" aria-label="Collapse: Mondays"');
    expect(both).toContain('aria-label="Dismiss: Mondays"');
    expect(both).toContain('<p class="lw-banner__collapsed">Mondays</p>');
  });

  it('renders the call to action and the stack', () => {
    const html = bannersBlockHtml(view({ link: { label: 'Order', url: '/shop' } }));
    expect(html.startsWith('<div class="lw-banners" data-lw-banners="" tabindex="-1"><section class="lw-banner lw-banner--info"')).toBe(true);
    expect(html).toContain('<a class="lw-banner__cta" href="/shop">Order</a>');
    expect(bannersBlockHtml([])).toBe('');
  });

  it('labels the collapsed bar with the title or the first words', () => {
    expect(bannerCollapsedLabel({ title: null, message: 'Scheduled **maintenance** on Sunday from two until four in the morning UTC' })).toBe(
      'Scheduled maintenance on Sunday from two until four…',
    );
    expect(bannerCollapsedLabel({ title: 'Closed', message: 'x' })).toBe('Closed');
  });
});

// --- the browser script, against a minimal DOM -----------------------------------------------------------------

class El {
  attrs = new Map<string, string>();
  children: El[] = [];
  parent: El | null = null;
  nodeType = 1;
  focused = false;
  constructor(attrs: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v);
  }
  append(...c: El[]) {
    for (const x of c) (x.parent = this), this.children.push(x);
    return this;
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  hasAttribute(k: string) {
    return this.attrs.has(k);
  }
  matches(sel: string) {
    return sel.split(',').some((s) => this.attrs.has(s.trim().slice(1, -1)));
  }
  closest(sel: string): El | null {
    for (let n: El | null = this; n; n = n.parent) if (n.matches(sel)) return n;
    return null;
  }
  querySelectorAll(sel: string): El[] {
    return this.children.flatMap((c) => [...(c.matches(sel) ? [c] : []), ...c.querySelectorAll(sel)]);
  }
  querySelector(sel: string) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  focus() {
    this.focused = true;
  }
}

function page(storage: Map<string, string>) {
  const root = new El();
  const body = new El();
  const box = new El({ 'data-lw-banners': '' });
  const make = (id: string, extra: Record<string, string>) => {
    const el = new El({ 'data-lw-banner-key': `${id}@v2`, 'data-lw-banner-id': id, ...extra });
    const toggle = new El({ 'data-lw-banner-toggle': '', 'aria-expanded': 'true', 'data-label-collapse': 'Collapse: x', 'data-label-expand': 'Expand: x' });
    const dismiss = new El({ 'data-lw-banner-dismiss': '' });
    el.append(toggle, dismiss);
    return { el, toggle, dismiss };
  };
  const a = make('a', { 'data-lw-banner-dismissible': '', 'data-lw-banner-collapsible': '' });
  const c = make('c', { 'data-lw-banner-collapsible': '' });
  box.append(a.el, c.el);
  body.append(box);
  root.append(body);
  const handlers: Record<string, (e: unknown) => void> = {};
  const document = { documentElement: root, body, addEventListener: (t: string, f: (e: unknown) => void) => (handlers[t] = f) };
  const localStorage = {
    get length() {
      return storage.size;
    },
    key: (i: number) => [...storage.keys()][i] ?? null,
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  };
  new Function('window', 'document', BANNER_SCRIPT)({ localStorage }, document);
  handlers.DOMContentLoaded!({});
  return { root, box, a, c, click: (target: El) => handlers.click!({ target }) };
}

describe('BANNER_SCRIPT', () => {
  it('marks the page as scripted and leaves banners open by default', () => {
    const p = page(new Map());
    expect(p.root.hasAttribute('data-lw-banners-js')).toBe(true);
    expect(p.a.el.hasAttribute('hidden')).toBe(false);
    expect(p.a.el.hasAttribute('data-lw-banner-state')).toBe(false);
  });

  it('collapses and expands, updating aria-expanded and remembering it', () => {
    const storage = new Map<string, string>();
    const p = page(storage);
    p.click(p.a.toggle);
    expect(p.a.el.getAttribute('data-lw-banner-state')).toBe('collapsed');
    expect(p.a.toggle.getAttribute('aria-expanded')).toBe('false');
    expect(p.a.toggle.getAttribute('aria-label')).toBe('Expand: x');
    expect(storage.get('lw-banner:a@v2')).toBe('collapsed');
    // a new page load starts collapsed
    expect(page(storage).a.el.getAttribute('data-lw-banner-state')).toBe('collapsed');
    p.click(p.a.toggle);
    expect(p.a.toggle.getAttribute('aria-expanded')).toBe('true');
    expect(storage.has('lw-banner:a@v2')).toBe(false);
  });

  it('dismisses, moves focus to the stack and stays dismissed on the next page', () => {
    const storage = new Map<string, string>();
    const p = page(storage);
    p.click(p.a.dismiss);
    expect(p.a.el.hasAttribute('hidden')).toBe(true);
    expect(p.box.focused).toBe(true);
    expect(page(storage).a.el.hasAttribute('hidden')).toBe(true);
  });

  it('shows an edited banner again and forgets the old state', () => {
    const storage = new Map([['lw-banner:a@v1', 'dismissed']]);
    const p = page(storage);
    expect(p.a.el.hasAttribute('hidden')).toBe(false);
    p.click(p.a.toggle);
    expect([...storage.keys()]).toEqual(['lw-banner:a@v2']);
  });

  it('ignores stored states a banner no longer allows', () => {
    const p = page(new Map([['lw-banner:c@v2', 'dismissed']]));
    expect(p.c.el.hasAttribute('hidden')).toBe(false);
  });

  it('runs once even if the page loads it twice (a framework re-inserting the head tag)', () => {
    const storage = new Map<string, string>();
    const p = page(storage);
    // a second copy of the script on the same document must not add a second click handler
    const handlers: string[] = [];
    new Function('window', 'document', BANNER_SCRIPT)({ localStorage: {} }, { documentElement: p.root, body: p.root, addEventListener: (t: string) => handlers.push(t) });
    expect(handlers).toEqual([]);
  });

  it('works when storage is blocked', () => {
    const root = new El();
    const handlers: Record<string, (e: unknown) => void> = {};
    const window = Object.defineProperty({}, 'localStorage', { get: () => { throw new Error('blocked'); } });
    const el = new El({ 'data-lw-banner-key': 'a@1', 'data-lw-banner-id': 'a', 'data-lw-banner-collapsible': '' });
    const t = new El({ 'data-lw-banner-toggle': '' });
    el.append(t);
    root.append(el);
    new Function('window', 'document', BANNER_SCRIPT)(window, { documentElement: root, body: root, addEventListener: (k: string, f: (e: unknown) => void) => (handlers[k] = f) });
    handlers.DOMContentLoaded!({});
    handlers.click!({ target: t });
    expect(el.getAttribute('data-lw-banner-state')).toBe('collapsed');
  });
});

describe('banner colours', () => {
  const samples = resolve(__dirname, '..', '..', '..', '..', 'samples');
  const themes = existsSync(samples)
    ? readdirSync(samples)
        .map((d) => resolve(samples, d, 'content', 'pack.json'))
        .filter(existsSync)
        .map((f) => [f, resolveTheme(JSON.parse(readFileSync(f, 'utf8')).site?.theme)] as const)
        .filter(([, t]) => t)
    : [];

  it('meets AA (text 4.5:1, accent 3:1) in every sample theme, light and dark', () => {
    expect(themes.length).toBeGreaterThan(3);
    for (const [file, t] of themes) {
      for (const palette of [t!.light, t!.dark]) {
        const tokens = bannerTokens(palette);
        for (const tone of ['info', 'success', 'warning', 'critical']) {
          const bg = tokens[`--lw-banner-${tone}-bg`]!;
          expect(contrastRatio(tokens[`--lw-banner-${tone}-fg`]!, bg), `${file} ${tone}`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(tokens[`--lw-banner-${tone}-accent`]!, bg), `${file} ${tone}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
});
