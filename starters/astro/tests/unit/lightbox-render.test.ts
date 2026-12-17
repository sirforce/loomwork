/**
 * Lightbox markup in the rendered pages: which images get a link to their full size (a[data-lightbox]) and which
 * don't, over the core components and every route of every sample set. Uses Astro's container API.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import PageBody from '../../src/components/PageBody.astro';
import Section from '../../src/components/Section.astro';
import Fields from '../../src/components/Fields.astro';
import Hero from '../../src/components/Hero.astro';
import type { FieldView, SectionView } from '@/lib/loomwork/content';
import { buildPageModel } from '@/lib/loomwork/page-model';
import { allRoutes, resolveRoute } from '@/lib/loomwork/routing';
import { fixture, SAMPLE_SETS } from '../fixtures';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

// unoptimised: a plain <img> (the container has no image service for remote images)
const photo = { src: 'https://media.test/harbour.jpg', alt: 'The harbour at dusk' };
const icon = { src: 'https://media.test/icon.png', alt: 'Icon', width: 48, height: 48 };
const links = (out: string) => out.match(/<a [^>]*data-lightbox[^>]*>/g) ?? [];
const section = (s: SectionView) => container.renderToString(Section, { props: { section: s } });
const fields = (f: FieldView[]) => container.renderToString(Fields, { props: { fields: f } });

describe('core components', () => {
  it('a gallery section: every image links to its full size, as one group', async () => {
    const out = await section({ type: 'gallery', heading: 'Gallery', images: [photo, { ...photo, src: 'https://media.test/b.jpg', alt: 'Boats' }], captions: ['The harbour at dusk', 'Boats'], caption: 'Saturday', extra: [] });
    expect(out).toMatch(/<ul class="gallery" role="list" data-lightbox-group[\s>]/);
    expect(links(out)).toHaveLength(2);
    expect(out).toContain('href="https://media.test/harbour.jpg" data-lightbox aria-label="Enlarge image: The harbour at dusk" data-lightbox-caption="The harbour at dusk"');
  });

  it('a gallery enlarges images without alt text, each with its caption; a logo grid never enlarges', async () => {
    const bare = { src: 'https://media.test/a.jpg', alt: '' };
    const out = await section({ type: 'gallery', heading: 'Gallery', images: [bare, { ...bare, src: 'https://media.test/b.jpg' }], captions: ['Gallery — photo 1 of 2', 'Gallery — photo 2 of 2'], caption: null, extra: [] });
    expect(links(out)).toHaveLength(2);
    expect(out).toContain('href="https://media.test/b.jpg" data-lightbox aria-label="Enlarge image: Gallery — photo 2 of 2" data-lightbox-caption="Gallery — photo 2 of 2"');
    const tiny = await fields([{ key: 'gallery', label: 'Gallery', kind: 'gallery', images: [{ ...bare, width: 64, height: 64 }], captions: ['x'] }]);
    expect(links(tiny)).toHaveLength(0);
    const logos = await fields([{ key: 'logos', label: 'Logos', kind: 'gallery', images: [bare, bare], captions: ['a', 'b'], logos: true }]);
    expect(links(logos)).toHaveLength(0);
    expect(logos).toContain('class="gallery logo-grid"');
    expect(logos).not.toContain('data-lightbox-group');
  });

  it('image and text, rich text and repeaters enlarge; icons, avatars and decorative images do not', async () => {
    expect(links(await section({ type: 'image_text', heading: 'H', html: null, image: photo, position: 'left', cta: null, extra: [] }))).toHaveLength(1);
    expect(links(await section({ type: 'feature_grid', heading: null, intro: null, columns: 3, items: [{ icon, title: 'T', text: null, href: null }], extra: [] }))).toHaveLength(0);
    expect(links(await section({ type: 'quote', quote: 'Q', attribution: 'A', role: null, image: { ...photo, alt: 'A' }, extra: [] }))).toHaveLength(0);
    const rich = await section({ type: 'rich_text', heading: null, html: '<p><img src="/a.jpg" alt="Map of the bay"><img src="/b.jpg" alt=""></p>', extra: [] });
    expect(links(rich)).toHaveLength(1);
    expect(rich).toContain('href="/a.jpg"');
    const out = await fields([
      { key: 'poster', label: 'Poster', kind: 'image', image: photo },
      { key: 'photos', label: 'Photos', kind: 'gallery', images: [photo, photo], captions: ['a', 'b'] },
      { key: 'steps', label: 'Steps', kind: 'repeater', ordered: true, items: [{ title: 'One', text: null, html: null, image: photo, fields: [] }] },
      { key: 'menu', label: 'Menu', kind: 'image', image: { ...photo, alt: '' } },
    ]);
    expect(links(out)).toHaveLength(4);
  });

  it('a card links to its page, so its image does not enlarge; a card without a page does', async () => {
    const out = await fields([
      {
        key: 'related',
        label: 'Related',
        kind: 'cards',
        cards: [
          { title: 'Linked', href: '/x', summary: null, image: photo },
          { title: 'Plain', href: null, summary: null, image: photo },
        ],
      },
    ]);
    expect(links(out)).toHaveLength(1);
  });

  it('the hero image does not enlarge', async () => {
    const out = await container.renderToString(Hero, { props: { hero: { title: 'T', subheadline: null, image: photo, primary: null, secondary: null } } });
    expect(links(out)).toHaveLength(0);
  });
});

describe.each(SAMPLE_SETS)('sample set %s', (slug) => {
  const f = fixture(slug);
  it('never nests a lightbox link in another link, and never wraps a decorative image', async () => {
    let total = 0;
    for (const route of allRoutes(f.index, f.posts)) {
      const model = (await buildPageModel(f.index, resolveRoute(f.index, route)!, f.ds))!;
      const body = await container.renderToString(PageBody, { props: { model } });
      for (const m of body.matchAll(/<a [^>]*data-lightbox="auto"[^>]*>(.*?)<\/a>/gs)) {
        total++;
        expect(m[1]!.trim(), route).toMatch(/^<img [^>]*alt="[^"]+"/);
        expect(m[1], route).not.toContain('<a ');
      }
    }
    expect(total).toBeGreaterThan(0);
  });
});

describe('gallery alt text and captions (Wayfarer Journal)', () => {
  const f = fixture('wayfarer-journal');
  const dropAlt = (o: unknown): unknown => {
    if (Array.isArray(o)) o.forEach(dropAlt);
    else if (o && typeof o === 'object' && !(o instanceof Map)) for (const k of Object.keys(o)) k === 'gallery_alt' ? delete (o as Record<string, unknown>)[k] : dropAlt((o as Record<string, unknown>)[k]);
    return o;
  };
  const dolomites = async (strip: boolean) => {
    const index = strip ? (dropAlt(structuredClone(f.index)) as typeof f.index) : f.index;
    const route = resolveRoute(index, '/destinations/dolomites')!;
    const ds = strip
      ? new Proxy(f.ds, {
          get: (target, prop, receiver) => {
            const v = Reflect.get(target, prop, receiver);
            return typeof v === 'function' ? async (...args: unknown[]) => dropAlt(structuredClone(await v.apply(target, args))) : v;
          },
        })
      : f.ds;
    const model = (await buildPageModel(index, route, ds))!;
    return container.renderToString(PageBody, { props: { model } });
  };

  it('each gallery image is a lightbox link, grouped, with the alt text and caption from gallery_alt', async () => {
    const body = await dolomites(false);
    const gallery = body.match(/<ul class="gallery"[^>]*data-lightbox-group[\s\S]*?<\/ul>/)![0];
    const found = [...gallery.matchAll(/<a [^>]*data-lightbox[= ][^>]*data-lightbox-caption="([^"]+)"[^>]*>\s*<img [^>]*alt="([^"]*)"/g)];
    expect(found.length).toBeGreaterThan(1);
    for (const [, caption, alt] of found) {
      expect(alt).not.toBe('');
      expect(caption).toBe(alt);
    }
    expect(body).not.toMatch(/Gallery alt/i);
  });

  it('without alt texts the images still enlarge, captioned "<name> — photo 2 of 5"', async () => {
    const body = await dolomites(true);
    const gallery = body.match(/<ul class="gallery"[^>]*data-lightbox-group[\s\S]*?<\/ul>/)![0];
    const captions = [...gallery.matchAll(/data-lightbox-caption="([^"]+)"/g)].map((m) => m[1]);
    expect(captions.length).toBeGreaterThan(1);
    expect(captions[1]).toMatch(/^The Dolomites — photo 2 of \d$/);
    expect(gallery).toMatch(/<img [^>]*\salt(="")?[\s>]/);
  });
});

describe('mounting', () => {
  it('the base layout starts the lightbox once, and re-scans after client-side navigation', () => {
    const layout = readFileSync(resolve(__dirname, '../../src/layouts/Base.astro'), 'utf8');
    const script = readFileSync(resolve(__dirname, '../../src/components/Lightbox.astro'), 'utf8');
    expect(layout).toContain('<Lightbox />');
    expect(script).toContain('mountLightbox();');
    expect(script).toContain("addEventListener('astro:page-load', () => scanLightbox())");
  });
});
