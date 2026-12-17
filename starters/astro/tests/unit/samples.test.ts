/**
 * Every route of every sample set renders through the Astro components, from the sample
 * content itself (samples/). Uses Astro's container API.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import Base from '../../src/layouts/Base.astro';
import PageBody from '../../src/components/PageBody.astro';
import Section from '../../src/components/Section.astro';
import { CORE_SECTIONS, sectionsOf } from '@/lib/loomwork/content';
import { buildPageModel, type PageModel } from '@/lib/loomwork/page-model';
import { allRoutes, resolveRoute } from '@/lib/loomwork/routing';
import { applyDemo } from '@/lib/loomwork/demo';
import { fallbackForm } from '@/lib/loomwork/forms';
import { fixture, SAMPLE_SETS } from '../fixtures';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const render = async (model: PageModel) => {
  const body = await container.renderToString(PageBody, { props: { model } });
  const page = await container.renderToString(Base, { props: { seo: model.seo, chrome: model.chrome }, slots: { default: body } });
  return page;
};

describe.each(SAMPLE_SETS)('sample set %s', (slug) => {
  const f = fixture(slug);
  const routes = allRoutes(f.index, f.posts);

  it('renders every route with a complete head', async () => {
    expect(routes.length).toBeGreaterThan(20);
    for (const route of routes) {
      const resolved = resolveRoute(f.index, route);
      expect(resolved, route).not.toBeNull();
      const model = await buildPageModel(f.index, resolved!, f.ds);
      expect(model, route).not.toBeNull();
      const html = await render(model!);
      expect(html, route).toMatch(/<h1[^>]*>[^<]+/);
      expect(html, route).toMatch(/<title>[^<]+<\/title>/);
      expect(html, route).toContain('application/ld+json');
      expect(html, route).toMatch(/<html lang="[a-z]+"/);
      expect(html, route).not.toMatch(/\[object Object\]|>undefined<|>null</);
    }
  });

  it('renders every section, with core components in their own layout', async () => {
    const ctx = { index: f.index, locale: f.index.defaultLocale };
    const used = new Set<string>();
    for (const page of f.pages) {
      for (const section of sectionsOf(ctx, page.fields as Record<string, unknown>)) {
        used.add(section.type === 'generic' ? section.component : section.type);
        const html = await container.renderToString(Section, { props: { section } });
        expect(html, section.type).toContain(`section--${section.type === 'generic' ? 'generic' : section.type}`);
        if (section.type === 'faq_list') expect(html).toContain('<details');
      }
    }
    expect([...used].filter((t) => (CORE_SECTIONS as readonly string[]).includes(t)).length).toBeGreaterThanOrEqual(5);
  });

  it('renders a post with author card, lazy images and related posts', async () => {
    const route = resolveRoute(f.index, `${f.index.postsBase}/${f.posts[0]!.slug}`)!;
    const model = await buildPageModel(f.index, route, f.ds);
    const html = await render(model!);
    expect(html).toContain('class="author-card"');
    expect(html).toContain('loading="lazy"');
    expect(html).toMatch(/<img[^>]+alt="[^"]+"/);
  });
});

describe('motion sections (Volta)', () => {
  it('renders the home page with the parallax hero as its only hero and h1, and every motion section', async () => {
    const f = fixture('volta');
    const model = await buildPageModel(f.index, resolveRoute(f.index, '/')!, f.ds);
    const html = await render(model!);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).not.toContain('class="hero');
    for (const t of ['parallax_hero', 'counters', 'exploded_view', 'image_sequence', 'feature_spotlight', 'colour_switcher', 'story_band']) expect(html).toContain(`section--${t} lw-motion`);
    expect(html).toMatch(/<script[^>]*type="module"[^>]*src="[^"]*MotionSection/);
  });
});

describe('localized routes', () => {
  it('renders /fr with lang="fr" and a language switcher', async () => {
    const f = fixture('ember-and-oak');
    const model = await buildPageModel(f.index, resolveRoute(f.index, '/fr')!, f.ds);
    const html = await render(model!);
    expect(html).toContain('<html lang="fr"');
    expect(html).toMatch(/hreflang="en"/);
  });
});

describe('launch: demo notices, footer and contact form', () => {
  const f = fixture('ember-and-oak');
  const renderPath = async (path: string, demo: boolean) => {
    const built = await buildPageModel(f.index, resolveRoute(f.index, path)!, f.ds);
    const model = demo ? applyDemo(built!, f.index) : built!;
    const body = await container.renderToString(PageBody, { props: { model, form: model.view === 'contact' ? fallbackForm() : null } });
    return container.renderToString(Base, { props: { seo: model.seo, chrome: model.chrome }, slots: { default: body } });
  };

  it('shows the banner, notices and demo links only on demo sites', async () => {
    const html = await renderPath('/subscriptions', true);
    expect(html).toMatch(/<div class="demo-banner" role="note"[^>]*>/);
    expect(html).toMatch(/<strong[^>]*>DEMO<\/strong>.*?Ember &amp; Oak Coffee is a fictional business\. Nothing here is real or for sale\./s);
    expect(html).toMatch(/<a href="https:\/\/www\.loomwork\.link"[^>]*>Built with Loomwork →<\/a>/);
    // the pill comes after the main content in tab order
    expect(html).toMatch(/<a class="sample-badge" href="https:\/\/www\.loomwork\.link"[^>]*>SAMPLE SITE<\/a>/);
    expect(html.indexOf('class="sample-badge"')).toBeGreaterThan(html.indexOf('</main>'));
    // footer interlinks: the demo gallery and the other demos
    expect(html).toContain('href="https://www.loomwork.link/demos/"');
    expect(html).toContain('<h3 class="lw-demo-panel__subtitle" id="lw-demo-panel-more">More demos</h3>');
    expect(html).toContain('href="https://travel.loomwork.link"');
    expect(html).toContain('href="https://www.loomwork.link"');
    expect(html).toContain('Fictitious, for demonstration only');
    expect(html).toContain('href="/demo"');
    expect(html).toMatch(/<title>[^<]*\(Loomwork demo\)<\/title>/);
    const real = await renderPath('/subscriptions', false);
    expect(real).not.toContain('class="demo-banner"');
    expect(real).not.toContain('sample-badge');
    expect(real).not.toContain('More demos');
    expect(real).not.toContain('Fictitious, for demonstration only');
    expect(real).not.toContain('(Loomwork demo)');
  });

  it('ends demo pages with the Loomwork panel: its own region after the footer, cards for the other demos, not themed', async () => {
    const html = await renderPath('/', true);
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
    expect(await renderPath('/', false)).not.toContain('lw-demo-panel');
  });

  it('puts the Loomwork credits, contact and privacy in every footer', async () => {
    for (const demo of [true, false]) {
      const html = await renderPath('/', demo);
      for (const href of ['https://www.loomwork.link', 'https://github.com/sirforce/loomwork', 'https://brentferree.com/loomwork', '/contact', '/privacy']) expect(html).toContain(`href="${href}"`);
      expect(html).toContain('Source code (AGPL-3.0)');
      expect(html).toContain('data-lw-cookie-settings');
    }
  });

  it('renders the CMS contact page with the form and the demo note', async () => {
    const html = await renderPath('/contact', true);
    expect(html).toContain('data-lw-form="contact"');
    expect(html).toContain('name="website"');
    expect(html).toContain('go to the Loomwork team');
    expect(html).toContain('<lw-form');
  });
});
