import { describe, expect, it } from 'vitest';
import { byRef, demoView, featureView, frameworkView, lines, pageView, pic, postView, quickStartView, refId, sortItems } from '../../src/lib/cms/model';

const item = (id: number, fields: Record<string, unknown>) => ({ ...fields, meta: { id } });

describe('content model helpers', () => {
  it('refId reads a numeric reference or an expanded item', () => {
    expect(refId(3)).toBe(3);
    expect(refId('7')).toBe(7);
    expect(refId({ meta: { id: 9 }, name: 'x' })).toBe(9);
    expect(refId(null)).toBeNull();
    expect(refId('@frameworks/astro')).toBeNull();
  });

  it('byRef finds the item for a reference of either shape', () => {
    const items = [item(1, { name: 'A' }), item(2, { name: 'B' })];
    expect(byRef(items, 2)?.name).toBe('B');
    expect(byRef(items, { meta: { id: 1 } })?.name).toBe('A');
    expect(byRef(items, 5)).toBeNull();
  });

  it('lines splits one-per-line text', () => {
    expect(lines('a\n\n b \r\nc')).toEqual(['a', 'b', 'c']);
    expect(lines(undefined)).toEqual([]);
  });

  it('pic pairs light and dark images with alt text', () => {
    expect(pic({ image: 'l.webp', image_dark: 'd.webp', image_alt: 'A' })).toEqual({ light: 'l.webp', dark: 'd.webp', alt: 'A' });
    expect(pic({ hero_image: 'h.webp', hero_image_alt: 'H' }, 'hero_image')).toEqual({ light: 'h.webp', dark: null, alt: 'H' });
    expect(pic({})).toBeNull();
  });

  it('sortItems orders by sort_order, then name', () => {
    const items = [item(1, { name: 'b', sort_order: 20 }), item(2, { name: 'a' }), item(3, { name: 'c', sort_order: 10 })];
    expect(sortItems(items).map((i) => i.meta.id)).toEqual([3, 1, 2]);
  });
});

describe('pageView', () => {
  const page = {
    slug: 'features',
    title: 'Features',
    page_type: 'landing-page',
    fields: {
      eyebrow: 'Features',
      headline: 'Everything you need',
      subheadline: 'Sub',
      hero_image: 'h.webp',
      hero_image_dark: 'hd.webp',
      hero_image_alt: 'Hero',
      primary_cta_label: 'Start',
      primary_cta_url: '/start/astro/',
      sections: [{ type: 'rich_text', fields: { body: '<p>x</p>' } }, { component: 'cta_banner', fields: { heading: 'Go' } }, 'junk'],
    },
    seo_fields: { title: 'Features | Loomwork', description: 'Content modeling and more.' },
  };

  it('normalises a landing page', () => {
    const v = pageView(page);
    expect(v.title).toBe('Features');
    expect(v.description).toBe('Content modeling and more.');
    expect(v.headline).toBe('Everything you need');
    expect(v.hero).toEqual({ light: 'h.webp', dark: 'hd.webp', alt: 'Hero' });
    expect(v.primary).toEqual({ label: 'Start', href: '/start/astro/' });
    expect(v.secondary).toBeNull();
    expect(v.sections.map((s) => s.type)).toEqual(['rich_text', 'cta_banner']);
  });

  it('strips the site name from SEO titles and falls back to the page title and subheadline', () => {
    expect(pageView({ ...page, seo_fields: { title: 'Loomwork: open-source headless CMS' } }).title).toBe('open-source headless CMS');
    const bare = pageView({ ...page, seo_fields: undefined });
    expect(bare.title).toBe('Features');
    expect(bare.description).toBe('Sub');
  });
});

describe('collection views', () => {
  const frameworks = [item(11, { name: 'Astro', slug: 'astro', image: 'a.webp', image_alt: 'Astro', port: 4101, dev_command: 'pnpm dev' })];
  it('features split points into lines', () => {
    const f = featureView(item(1, { name: 'Forms', slug: 'forms', status: 'Available', summary: 'S', points: 'a\nb', image: 'f.webp', image_alt: 'F' }));
    expect(f.points).toEqual(['a', 'b']);
    expect(f.status).toBe('Available');
    expect(f.image?.light).toBe('f.webp');
  });

  it('demos resolve their framework reference', () => {
    const d = demoView(item(5, { name: 'Volta One', slug: 'launch', url: 'https://launch.loomwork.link', framework: 11, summary: 'S', features_shown: 'x\ny', screenshot: 's.png', screenshot_alt: 'Alt' }), frameworks);
    expect(d.framework?.name).toBe('Astro');
    expect(d.host).toBe('launch.loomwork.link');
    expect(d.featuresShown).toEqual(['x', 'y']);
    expect(d.image).toEqual({ light: 's.png', dark: null, alt: 'Alt' });
  });

  it('frameworks link to their quick start', () => {
    expect(frameworkView(frameworks[0]!).href).toBe('/start/astro/');
  });

  it('quick starts resolve framework and demo', () => {
    const demos = [item(5, { name: 'Volta One', slug: 'launch', url: 'https://launch.loomwork.link', framework: 11 })];
    const q = quickStartView(
      { slug: 'astro', title: 'Start with Astro', page_type: 'quick-start', fields: { framework: { meta: { id: 11 } }, headline: 'Start with Astro', summary: 'S', time_minutes: 10, prerequisites: ['Node'], steps: [{ title: 'Scaffold', text: '<p>t</p>', command: 'npx x', command_language: 'bash' }], deploy: '<p>d</p>', demo: 5 } },
      frameworks,
      demos
    );
    expect(q.framework?.slug).toBe('astro');
    expect(q.demo?.name).toBe('Volta One');
    expect(q.steps[0]).toEqual({ title: 'Scaffold', html: '<p>t</p>', command: 'npx x', language: 'bash' });
    expect(q.prerequisites).toEqual(['Node']);
  });
});

describe('postView', () => {
  it('maps a delivery API post', () => {
    const p = postView({
      slug: 'hello',
      title: 'Hello',
      summary: 'A summary that is long enough.',
      body: '<p>Hi</p>',
      published: '2026-12-16T09:00:00.000Z',
      updated: '2026-12-17T09:00:00.000Z',
      featured_image: 'f.webp',
      featured_image_alt: 'F',
      author: { slug: 'team', first_name: 'Loomwork', last_name: 'team', profile_image: null },
      categories: [{ slug: 'a', name: 'Announcements' }],
      tags: [{ slug: 'open-source', name: 'Open source' }],
      seo_fields: { description: 'SEO description' },
    } as never);
    expect(p.path).toBe('/blog/hello/');
    expect(p.description).toBe('SEO description');
    expect(p.author).toBe('Loomwork team');
    expect(p.tags).toEqual(['Open source']);
    expect(p.published.toISOString()).toBe('2026-12-16T09:00:00.000Z');
    expect(p.image).toEqual({ light: 'f.webp', dark: null, alt: 'F' });
  });
});
