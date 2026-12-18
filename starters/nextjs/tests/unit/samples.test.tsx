/**
 * Every route of every sample set renders, from the sample content itself (samples/).
 * This is what "schema-driven" means: no code knows about any one set.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageRenderer } from '@/components/PageRenderer';
import { CORE_SECTIONS, sectionsOf } from '@/lib/loomwork/content';
import { buildPageModel } from '@/lib/loomwork/page-model';
import { allRoutes, resolveRoute } from '@/lib/loomwork/routing';
import { applyDemo } from '@/lib/loomwork/demo';
import { fallbackForm } from '@/lib/loomwork/forms';
import { fixture, SAMPLE_SETS } from '../fixtures';

describe.each(SAMPLE_SETS)('sample set %s', (slug) => {
  const f = fixture(slug);
  const routes = allRoutes(f.index, f.posts);

  it('has routes for home, landing pages, contact, FAQ, the blog, posts, authors and collections', () => {
    const { index } = f;
    expect(routes).toContain('/');
    expect(routes).toContain('/faq');
    expect(routes).toContain(index.postsBase);
    for (const page of index.pages.filter((p) => p.path)) expect(routes).toContain(page.path);
    expect(routes.some((r) => r.startsWith(`${index.postsBase}/author/`))).toBe(true);
    expect(routes.some((r) => r.startsWith(`${index.postsBase}/category/`))).toBe(true);
    const withPages = index.collections.filter((c) => c.hasDetail);
    expect(withPages.length).toBeGreaterThan(0);
    for (const c of withPages) expect(routes.some((r) => c.items.length && r.startsWith(`${c.basePath}/`))).toBe(true);
  });

  it('renders every route', async () => {
    for (const route of routes) {
      const resolved = resolveRoute(f.index, route);
      expect(resolved, route).not.toBeNull();
      const model = await buildPageModel(f.index, resolved!, f.ds);
      expect(model, route).not.toBeNull();
      const html = renderToStaticMarkup(<PageRenderer model={model!} />);
      expect(html, route).toMatch(/<h1[^>]*>[^<]+/);
      expect(html, route).not.toMatch(/\[object Object\]|>undefined<|>null</);
      expect(html, route).toContain('application/ld+json');
      expect(model!.seo.title, route).toBeTruthy();
    }
  });

  it('renders every section of every page, with core components in their own layout', () => {
    const ctx = { index: f.index, locale: f.index.defaultLocale };
    const used = new Set<string>();
    for (const page of f.pages) {
      for (const section of sectionsOf(ctx, page.fields as Record<string, unknown>)) {
        used.add(section.type === 'generic' ? section.component : section.type);
        if ((CORE_SECTIONS as readonly string[]).includes(section.type)) expect(section.type).not.toBe('generic');
        if (section.type === 'generic') expect(section.heading || section.fields.length, section.component).toBeTruthy();
        if (section.type === 'faq_list') expect(section.faqs.length).toBeGreaterThan(0);
        const html = renderToStaticMarkup(<PageRenderer model={{ view: 'landing', seo: { title: 't' }, chrome: { name: 'n', logo: null, summary: null, homeHref: '/', nav: [], collections: [], languages: [], locale: 'en', path: '/' }, hero: { eyebrow: null, headline: 'h', subheadline: null, image: null, primary: null, secondary: null, announcement: null }, sections: [section], extra: [], listing: null }} />);
        expect(html).toContain('class="section');
      }
    }
    // every set uses most of the core components on its pages
    const core = [...used].filter((t) => (CORE_SECTIONS as readonly string[]).includes(t));
    expect(core.length).toBeGreaterThanOrEqual(5);
  });

  it('renders posts with author, taxonomy and related posts', async () => {
    const post = f.posts[0]!;
    const route = resolveRoute(f.index, `${f.index.postsBase}/${post.slug}`)!;
    const model = await buildPageModel(f.index, route, f.ds);
    expect(model?.view).toBe('post');
    if (model?.view !== 'post') return;
    expect(model.author?.name).toBeTruthy();
    expect(model.categories.length).toBeGreaterThan(0);
    const html = renderToStaticMarkup(<PageRenderer model={model} />);
    expect(html).toContain('class="author-card"');
    expect(html).toContain('loading="lazy"');
  });

  it('paginates the blog and filters by category, tag and author', async () => {
    const { index, ds } = f;
    // the blog index is a listing, or a page at the same path with the latest posts appended
    const model = await buildPageModel(index, resolveRoute(index, index.postsBase)!, ds);
    const count = model?.view === 'blog' ? model.posts.length : model?.view === 'landing' ? model.listing?.cards.length ?? 0 : 0;
    expect(count).toBeGreaterThan(0);
    const author = f.posts[0]!.author.slug;
    const byAuthor = await buildPageModel(index, resolveRoute(index, `${index.postsBase}/author/${author}`)!, ds);
    expect(byAuthor?.view === 'blog' && byAuthor.posts.every((p) => p.author)).toBe(true);
    expect(resolveRoute(index, `${index.postsBase}/category/does-not-exist`)).toBeNull();
  });
});

describe('localized routes', () => {
  it('serves translated pages under /fr with a language switcher', async () => {
    const f = fixture('ember-and-oak');
    expect(f.index.localized.fr?.length).toBeGreaterThan(0);
    const route = resolveRoute(f.index, '/fr')!;
    expect(route).toMatchObject({ kind: 'page', locale: 'fr' });
    const model = await buildPageModel(f.index, route, f.ds);
    expect(model?.chrome.languages.map((l) => l.locale)).toEqual(['en', 'fr']);
    expect(model?.chrome.languages.find((l) => l.current)?.locale).toBe('fr');
    const html = renderToStaticMarkup(<PageRenderer model={model!} />);
    expect(html).toMatch(/hreflang="en"/i);
    // Untranslated pages still resolve under /fr (content falls back) so the locale is not a dead end
    expect(resolveRoute(f.index, '/fr/wholesale')).toMatchObject({ kind: 'page', locale: 'fr', path: '/wholesale' });
  });
});

describe('motion sections (Volta)', () => {
  it('renders the home page with the parallax hero as its only hero and h1, and every motion section', async () => {
    const f = fixture('volta');
    const model = await buildPageModel(f.index, resolveRoute(f.index, '/')!, f.ds);
    const html = renderToStaticMarkup(<PageRenderer model={model!} />);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).not.toContain('class="hero');
    for (const t of ['parallax_hero', 'counters', 'exploded_view', 'image_sequence', 'feature_spotlight', 'colour_switcher', 'story_band']) expect(html).toContain(`section--${t} lw-motion`);
    expect(html).toContain('<div class="lw-motion-host">');
  });
});

describe('launch: demo notices, footer and contact form', () => {
  const f = fixture('ember-and-oak');
  const render = async (path: string, demo: boolean) => {
    const model = await buildPageModel(f.index, resolveRoute(f.index, path)!, f.ds);
    const m = demo ? applyDemo(model!, f.index) : model!;
    return renderToStaticMarkup(<PageRenderer model={m} form={m.view === 'contact' ? fallbackForm() : null} />);
  };

  it('shows the banner, notices and demo links only on demo sites', async () => {
    const html = await render('/subscriptions', true);
    expect(html).toContain('<div class="demo-banner" role="note">');
    expect(html).toMatch(/<strong>DEMO<\/strong>.*Ember &amp; Oak Coffee is a fictional business\. Nothing here is real or for sale\./s);
    expect(html).toMatch(/<a href="https:\/\/www\.loomwork\.link"[^>]*>Built with Loomwork →<\/a>/);
    expect(html).toMatch(/<a class="sample-badge" href="https:\/\/www\.loomwork\.link"[^>]*>SAMPLE SITE<\/a>/);
    expect(html.indexOf('class="sample-badge"')).toBeGreaterThan(html.indexOf('</main>'));
    expect(html).toContain('href="https://www.loomwork.link/demos/"');
    expect(html).toContain('<h3 class="lw-demo-panel__subtitle" id="lw-demo-panel-more">More demos</h3>');
    expect(html).toContain('href="https://travel.loomwork.link"');
    expect(html).toContain('href="https://www.loomwork.link"');
    expect(html).toContain('Fictitious, for demonstration only');
    expect(html).toContain('href="/demo"');
    const real = await render('/subscriptions', false);
    expect(real).not.toContain('class="demo-banner"');
    expect(real).not.toContain('sample-badge');
    expect(real).not.toContain('More demos');
    expect(real).not.toContain('Fictitious, for demonstration only');
  });

  it('ends demo pages with the Loomwork panel: its own region after the footer, cards for the other demos, not themed', async () => {
    const html = await render('/', true);
    const start = html.indexOf('<section class="lw-demo-panel"');
    expect(start).toBeGreaterThan(html.indexOf('</footer>'));
    const panel = html.slice(start, html.indexOf('</section>', start) + 10);
    expect(panel).toContain('aria-labelledby="lw-demo-panel-title"');
    expect(panel).toMatch(/<h2 class="lw-demo-panel__title" id="lw-demo-panel-title">This is a Loomwork demo<\/h2>/);
    expect(panel).toContain('Ember &amp; Oak Coffee is fictitious. Every page is managed in Loomwork, an open-source headless CMS.');
    expect(panel).toMatch(/<a class="lw-demo-panel__cta" href="https:\/\/www\.loomwork\.link">Explore Loomwork <span aria-hidden="true">→<\/span><\/a>/);
    // a card per other demo, with what it is; never this site
    expect(panel.match(/class="lw-demo-panel__card"/g)).toHaveLength(6);
    expect(panel).toContain('<span class="lw-demo-panel__name">Harbor Table</span><span class="lw-demo-panel__desc">Restaurant · Nuxt</span>');
    expect(panel).toContain('fill="#1D3F55"');
    expect(panel).not.toContain('coffee.loomwork.link');
    for (const href of ['https://www.loomwork.link/demos/', 'https://github.com/sirforce/loomwork', 'https://brentferree.com/loomwork']) expect(panel).toContain(`href="${href}"`);
    // no inline styles: the look comes from the panel's own fixed custom properties, never the site theme
    expect(panel).not.toContain('style=');
    // the footer keeps the site's own links; Loomwork's moved to the panel
    const footer = html.slice(html.lastIndexOf('<footer'), html.indexOf('</footer>'));
    expect(footer).toContain('href="/privacy"');
    expect(footer).not.toContain('Source code (AGPL-3.0)');
    expect(await render('/', false)).not.toContain('lw-demo-panel');
  });

  it('puts the Loomwork credits, contact and privacy in every footer', async () => {
    for (const demo of [true, false]) {
      const html = await render('/', demo);
      for (const href of ['https://www.loomwork.link', 'https://github.com/sirforce/loomwork', 'https://brentferree.com/loomwork', '/contact', '/privacy']) expect(html).toContain(`href="${href}"`);
      expect(html).toContain('Source code (AGPL-3.0)');
      expect(html).toContain('data-lw-cookie-settings');
    }
  });

  it('renders the CMS contact page with the form and the demo note', async () => {
    const html = await render('/contact', true);
    expect(html).toContain('data-lw-form="contact"');
    expect(html).toContain('name="website"');
    expect(html).toContain('go to the Loomwork team');
    expect(html).not.toContain('mailto:?');
  });
});
