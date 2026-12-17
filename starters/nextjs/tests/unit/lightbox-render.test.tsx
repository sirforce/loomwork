/**
 * Lightbox markup in the rendered pages: which images get a link to their full size (a[data-lightbox]) and which
 * don't, over the core components and every route of every sample set.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageRenderer } from '@/components/PageRenderer';
import { Section } from '@/components/Sections';
import { Fields } from '@/components/Fields';
import { DetailPage, Hero } from '@/components/Views';
import type { SectionView } from '@/lib/loomwork/content';
import { buildPageModel } from '@/lib/loomwork/page-model';
import { allRoutes, resolveRoute } from '@/lib/loomwork/routing';
import { fixture, SAMPLE_SETS } from '../fixtures';

const photo = { src: 'https://media.test/harbour.jpg', alt: 'The harbour at dusk', width: 2400, height: 1600 };
const icon = { src: 'https://media.test/icon.png', alt: 'Icon', width: 48, height: 48 };
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const links = (out: string) => out.match(/<a [^>]*data-lightbox[^>]*>/g) ?? [];

describe('core components', () => {
  it('a gallery section: every image links to its full size, as one group', () => {
    const section: SectionView = { type: 'gallery', heading: 'Gallery', images: [photo, { ...photo, src: 'https://media.test/b.jpg', alt: 'Boats' }], captions: ['The harbour at dusk', 'Boats'], caption: 'Saturday', extra: [] };
    const out = html(<Section section={section} />);
    expect(out).toContain('<ul class="gallery" role="list" data-lightbox-group="">');
    expect(links(out)).toHaveLength(2);
    expect(out).toContain('href="https://media.test/harbour.jpg" data-lightbox="" aria-label="Enlarge image: The harbour at dusk" data-lightbox-width="2400" data-lightbox-height="1600" data-lightbox-caption="The harbour at dusk"');
  });

  it('a gallery enlarges images without alt text, each with its caption; a logo grid never enlarges', () => {
    const bare = { src: 'https://media.test/a.jpg', alt: '' };
    const section: SectionView = { type: 'gallery', heading: 'Gallery', images: [bare, { ...bare, src: 'https://media.test/b.jpg' }], captions: ['Gallery — photo 1 of 2', 'Gallery — photo 2 of 2'], caption: null, extra: [] };
    const out = html(<Section section={section} />);
    expect(links(out)).toHaveLength(2);
    expect(out).toContain('href="https://media.test/b.jpg" data-lightbox="" aria-label="Enlarge image: Gallery — photo 2 of 2" data-lightbox-caption="Gallery — photo 2 of 2"');
    expect(links(html(<Fields fields={[{ key: 'gallery', label: 'Gallery', kind: 'gallery', images: [{ ...bare, width: 64, height: 64 }], captions: ['x'] }]} />))).toHaveLength(0);
    const logos = html(<Fields fields={[{ key: 'logos', label: 'Logos', kind: 'gallery', images: [bare, bare], captions: ['a', 'b'], logos: true }]} />);
    expect(links(logos)).toHaveLength(0);
    expect(logos).toContain('class="gallery logo-grid"');
    expect(logos).not.toContain('data-lightbox-group');
  });

  it('image and text, rich text and repeaters enlarge; icons, avatars and decorative images do not', () => {
    expect(links(html(<Section section={{ type: 'image_text', heading: 'H', html: null, image: photo, position: 'left', cta: null, extra: [] }} />))).toHaveLength(1);
    expect(links(html(<Section section={{ type: 'feature_grid', heading: null, intro: null, columns: 3, items: [{ icon, title: 'T', text: null, href: null }], extra: [] }} />))).toHaveLength(0);
    expect(links(html(<Section section={{ type: 'quote', quote: 'Q', attribution: 'A', role: null, image: { ...photo, alt: 'A' }, extra: [] }} />))).toHaveLength(0);
    const rich = html(<Section section={{ type: 'rich_text', heading: null, html: '<p><img src="/a.jpg" alt="Map of the bay"><img src="/b.jpg" alt=""></p>', extra: [] }} />);
    expect(links(rich)).toHaveLength(1);
    expect(rich).toContain('href="/a.jpg"');
    const fields = html(
      <Fields
        fields={[
          { key: 'poster', label: 'Poster', kind: 'image', image: photo },
          { key: 'photos', label: 'Photos', kind: 'gallery', images: [photo, photo], captions: ['a', 'b'] },
          { key: 'steps', label: 'Steps', kind: 'repeater', ordered: true, items: [{ title: 'One', text: null, html: null, image: photo, fields: [] }] },
          { key: 'menu', label: 'Menu', kind: 'image', image: { ...photo, alt: '' } },
        ]}
      />
    );
    expect(links(fields)).toHaveLength(4);
  });

  it('a card links to its page, so its image does not enlarge; a card without a page does', () => {
    const out = html(
      <Fields
        fields={[
          {
            key: 'related',
            label: 'Related',
            kind: 'cards',
            cards: [
              { title: 'Linked', href: '/x', summary: null, image: photo },
              { title: 'Plain', href: null, summary: null, image: photo },
            ],
          },
        ]}
      />
    );
    expect(links(out)).toHaveLength(1);
  });

  it('the hero image does not enlarge; a detail page’s main image does', () => {
    expect(links(html(<Hero hero={{ title: 'T', subheadline: null, image: photo, primary: null, secondary: null } as never} />))).toHaveLength(0);
    expect(links(html(<DetailPage detail={{ title: 'T', summary: null, image: photo, fields: [] } as never} />))).toHaveLength(1);
  });
});

describe.each(SAMPLE_SETS)('sample set %s', (slug) => {
  const f = fixture(slug);
  it('never nests a lightbox link in another link, and never wraps a decorative image', async () => {
    let total = 0;
    for (const route of allRoutes(f.index, f.posts)) {
      const model = await buildPageModel(f.index, resolveRoute(f.index, route)!, f.ds);
      const out = html(<PageRenderer model={model!} />);
      // each lightbox link holds one image with alt text, and no other link
      for (const m of out.matchAll(/<a [^>]*data-lightbox="auto"[^>]*>(.*?)<\/a>/g)) {
        total++;
        expect(m[1], route).toMatch(/^<img [^>]*alt="[^"]+"/);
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
    const ds = strip
      ? new Proxy(f.ds, {
          get: (target, prop, receiver) => {
            const v = Reflect.get(target, prop, receiver);
            return typeof v === 'function' ? async (...args: unknown[]) => dropAlt(structuredClone(await v.apply(target, args))) : v;
          },
        })
      : f.ds;
    const model = await buildPageModel(index, resolveRoute(index, '/destinations/dolomites')!, ds);
    return html(<PageRenderer model={model!} />);
  };

  it('each gallery image is a lightbox link, grouped, with the alt text and caption from gallery_alt', async () => {
    const body = await dolomites(false);
    const gallery = body.match(/<ul class="gallery"[^>]*data-lightbox-group[\s\S]*?<\/ul>/)![0];
    const found = [...gallery.matchAll(/<a [^>]*data-lightbox="" [^>]*data-lightbox-caption="([^"]+)"[^>]*><img [^>]*alt="([^"]*)"/g)];
    expect(found.length).toBeGreaterThan(1);
    for (const [, caption, alt] of found) {
      expect(alt).not.toBe('');
      expect(caption).toBe(alt);
    }
    expect(body).not.toMatch(/Gallery alt/i);
  });

  it('without alt texts the images still enlarge, captioned "<name> — photo 2 of 5"', async () => {
    const gallery = (await dolomites(true)).match(/<ul class="gallery"[^>]*data-lightbox-group[\s\S]*?<\/ul>/)![0];
    const captions = [...gallery.matchAll(/data-lightbox-caption="([^"]+)"/g)].map((m) => m[1]);
    expect(captions.length).toBeGreaterThan(1);
    expect(captions[1]).toMatch(/^The Dolomites — photo 2 of \d$/);
    expect(gallery).toContain('alt=""');
  });
});
