/**
 * Lightbox markup in the rendered pages: which images get a link to their full size (a[data-lightbox], see
 * shared/loomwork/lightbox.ts) and which don't, over the components and every route of every sample set.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import CardGrid from '../app/components/CardGrid.vue';
import ContactBlock from '../app/components/ContactBlock.vue';
import ContentView from '../app/components/ContentView.vue';
import FieldViews from '../app/components/FieldViews.vue';
import HeroBlock from '../app/components/HeroBlock.vue';
import SectionList from '../app/components/SectionList.vue';
import { createLoader, type Loader } from '../shared/loomwork/loader';
import { describeFields, resolveValue } from '../shared/loomwork/content';
import { fillPattern } from '../shared/loomwork/routing';
import type { FieldView, SectionView, View } from '../shared/loomwork/types';
import { API, SETS, TOKEN, fakeApi, loadPack, pagePaths } from './fixtures/samples';

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return (await renderToString(app)).replace(/<!--[\s\S]*?-->/g, '');
}

const photo = { src: 'https://media.test/harbour.jpg', alt: 'The harbour at dusk', width: 2400, height: 1600 };
const icon = { src: 'https://media.test/icon.png', alt: 'Icon', width: 48, height: 48 };
const links = (out: string) => out.match(/<a [^>]*data-lightbox[=\s>][^>]*>/g) ?? [];
const sec = (type: string, fields: Record<string, any>): SectionView => ({ type, core: true, fields, views: [] });
const sections = (...s: SectionView[]) => render(SectionList, { sections: s });

describe('components', () => {
  it('a gallery section: every image links to its full size, as one group', async () => {
    const out = await sections(sec('gallery', { heading: 'Gallery', images: [photo, { ...photo, src: 'https://media.test/b.jpg', alt: 'Boats' }], caption: 'Saturday' }));
    expect(out).toMatch(/<div class="gallery-grid" data-lightbox-group="">/);
    expect(links(out)).toHaveLength(2);
    expect(out).toMatch(/href="https:\/\/media.test\/harbour.jpg" data-lightbox(="")? aria-label="Enlarge image: The harbour at dusk" data-lightbox-width="2400" data-lightbox-height="1600" data-lightbox-caption="The harbour at dusk"/);
    expect(out).toMatch(/<a class="lw-lightbox-link" [^>]*><img [^>]*src="https:\/\/media.test\/harbour.jpg"/);
  });

  it('image and text and rich text enlarge; icons, quote portraits and decorative images do not', async () => {
    expect(links(await sections(sec('image_text', { heading: 'H', image: photo })))).toHaveLength(1);
    expect(links(await sections(sec('feature_grid', { items: [{ title: 'T', icon }] })))).toHaveLength(0);
    expect(links(await sections(sec('quote', { quote: 'Q', attribution: 'A', image: photo })))).toHaveLength(0);
    const rich = await sections(sec('rich_text', { body: '<p><img src="/a.jpg" alt="Map of the bay"><img src="/b.jpg" alt=""><a href="/x"><img src="/c.jpg" alt="Linked"></a></p>' }));
    expect(links(rich)).toHaveLength(1);
    expect(rich).toContain('href="/a.jpg"');
    const it2 = await sections(sec('image_text', { heading: 'H', body: '<p><img src="/d.jpg" alt="Diagram"></p>' }));
    expect(links(it2)).toHaveLength(1);
    const faq = await sections(sec('faq_list', { faqs: [{ question: 'Q', answer: '<p><img src="/e.jpg" alt="Floor plan"></p>' }] }));
    expect(links(faq)).toHaveLength(1);
  });

  it('fields: images, galleries (grouped), list item images and rich text enlarge; decorative images do not', async () => {
    const views: FieldView[] = [
      { type: 'image', key: 'poster', label: 'Poster', image: photo },
      { type: 'gallery', key: 'photos', label: 'Photos', images: [photo, photo] },
      { type: 'list', key: 'steps', label: 'Steps', ordered: true, items: [[{ type: 'image', key: 'image', label: 'Image', image: photo }]] },
      { type: 'image', key: 'menu', label: 'Menu', image: { ...photo, alt: '' } },
      { type: 'html', key: 'body', label: 'Body', html: '<p><img src="/f.jpg" alt="Chart"></p>' },
    ];
    const out = await render(FieldViews, { views });
    expect(out).toContain('<div class="field gallery-grid" data-lightbox-group="">');
    expect(links(out)).toHaveLength(5);
  });

  it('a card links to its page, so its image does not enlarge; a card without a page does', async () => {
    const out = await render(CardGrid, {
      cards: [
        { title: 'Linked', href: '/x', image: photo },
        { title: 'Plain', image: photo },
      ],
    });
    expect(links(out)).toHaveLength(1);
  });

  it('a hero image does not enlarge unless asked (an item’s main image); the contact map does', async () => {
    const hero = { title: 'T', image: photo, actions: [] };
    expect(links(await render(HeroBlock, { hero }))).toHaveLength(0);
    expect(links(await render(HeroBlock, { hero, zoom: true }))).toHaveLength(1);
    const contact = { map: photo, email: null, phone: null, address: null, hours: [], extra: [] } as any;
    expect(links(await render(ContactBlock, { contact, t: {} }))).toHaveLength(1);
  });
});

describe('galleries: every image enlarges whatever its alt text, with a caption, one group per gallery', () => {
  const bare = (n: number) => ({ src: `https://media.test/p${n}.jpg`, alt: '', width: 2400, height: 1600 });
  const lookup: any = { locale: 'en', defaultLocale: 'en', locales: ['en'], media: () => ({ width: 2400, height: 1600 }) };
  const urls = ['https://media.test/a.jpg', 'https://media.test/b.jpg', 'https://media.test/c.jpg'];

  it('a gallery section: images without alt text open in the lightbox, captioned "<heading> — photo n of m"', async () => {
    const out = await sections(sec('gallery', { heading: 'The harbour', images: [photo, bare(2), bare(3)] }));
    expect(out).toMatch(/<div class="gallery-grid" data-lightbox-group="">/);
    const a = links(out);
    expect(a).toHaveLength(3);
    for (const l of a) expect(l).toMatch(/ data-lightbox(="")?[ >]/);
    expect(a[0]).toContain('data-lightbox-caption="The harbour at dusk"');
    expect(a[1]).toContain('aria-label="Enlarge image: The harbour — photo 2 of 3"');
    expect(a[1]).toContain('data-lightbox-caption="The harbour — photo 2 of 3"');
    expect(a[2]).toContain('data-lightbox-caption="The harbour — photo 3 of 3"');
    // without a heading: "Photo 2 of 3"; a tiny image still doesn't enlarge
    const plain = await sections(sec('gallery', { images: [bare(1), bare(2), { ...bare(3), width: 100, height: 80 }] }));
    expect(links(plain)).toHaveLength(2);
    expect(links(plain)[1]).toContain('data-lightbox-caption="Photo 2 of 3"');
  });

  it('two galleries are two groups', async () => {
    const out = await sections(sec('gallery', { images: [bare(1), bare(2)] }), sec('gallery', { images: [bare(3)] }));
    expect(out.match(/data-lightbox-group=""/g)).toHaveLength(2);
  });

  it('field galleries take alt text and captions from "<field>_alt" by position; the alt list is never a fact', async () => {
    const fields = { title: 'Lofoten', photos: urls, photos_alt: ['Fishing huts on stilts', '  ', 7] };
    const defs: any[] = [
      { key: 'title', type: 'short_text' },
      { key: 'photos', type: 'media', multiple: true },
      { key: 'photos_alt', name: 'Photos alt text', type: 'short_text', multiple: true },
    ];
    const views = describeFields(fields, defs, lookup);
    expect(views.map((v) => v.key)).toEqual(['title', 'photos']);
    const g = views[1] as Extract<FieldView, { type: 'gallery' }>;
    expect(g.images.map((i) => i.alt)).toEqual(['Fishing huts on stilts', '', '']);
    expect(g.captions).toEqual(['Fishing huts on stilts', 'Lofoten — photo 2 of 3', 'Lofoten — photo 3 of 3']);
    const out = await render(FieldViews, { views });
    expect(out).not.toMatch(/alt text|Photos alt/i);
    const a = links(out);
    expect(a).toHaveLength(3);
    expect(out).toMatch(/<a [^>]*data-lightbox-caption="Fishing huts on stilts"[^>]*><img [^>]*alt="Fishing huts on stilts"/);
    expect(a[1]).toContain('data-lightbox-caption="Lofoten — photo 2 of 3"');
    // with no title among the fields, the field's label names the photos; without schema, the alt list is still hidden
    const inferred = describeFields({ photos: urls, photos_alt: ['A', 'B', 'C'] }, [{ key: 'photos', type: 'media', multiple: true }, { key: 'photos_alt', type: 'short_text', multiple: true }] as any, lookup);
    expect(inferred).toHaveLength(1);
    expect((inferred[0] as any).captions).toEqual(['A', 'B', 'C']);
    const unnamed = describeFields({ photos: urls }, [{ key: 'photos', type: 'media', multiple: true }] as any, lookup);
    expect((unnamed[0] as any).captions[1]).toBe('Photos — photo 2 of 3');
  });

  it('resolved media lists (sections, items) take alt text from "<field>_alt" by position', () => {
    const def: any = { key: 'images', type: 'media', multiple: true };
    const alts = (parent: Record<string, unknown>) => (resolveValue(urls, def, parent, lookup, undefined, 1) as any[]).map((i) => i.alt);
    expect(alts({ images_alt: ['One', '', null] })).toEqual(['One', '', '']);
    expect(alts({ images_alt: ['One'] })).toEqual(['One', '', '']);
    // a single alt string still applies to every image, as before
    expect(alts({ images_alt: 'Same' })).toEqual(['Same', 'Same', 'Same']);
    // the owner's own image_alt describes its lead image, never the gallery's photos
    expect(alts({ image_alt: 'Poster for the supper', alt: 'Poster' })).toEqual(['', '', '']);
  });

  it('logos never open in the lightbox', async () => {
    const out = await render(FieldViews, { views: [{ type: 'gallery', key: 'logos', label: 'Logos', images: [photo, bare(2)], logos: true }] });
    expect(out).toContain('logo-grid');
    expect(links(out)).toHaveLength(0);
  });
});

describe('showcase sections (Halcyon Hart)', () => {
  const pack = loadPack('halcyon-hart');
  const pages: Record<string, Extract<View, { kind: 'page' }>> = {};
  beforeAll(async () => {
    vi.stubGlobal('fetch', fakeApi(pack).fetch);
    const loader = createLoader({ apiUrl: API, readToken: TOKEN });
    for (const p of ['/press', '/work', '/theme-nights', '/mixes']) pages[p] = (await loader.load(p)).view as any;
  });
  afterAll(() => vi.unstubAllGlobals());
  const section = (path: string, type: string) => pages[path]!.sections.find((x) => x.type === type)!;

  it('press photos keep their full-size link, which opens the lightbox (always), as one group', async () => {
    const out = await sections(section('/press', 'epk_download'));
    expect(out).toContain('<ul class="epk-photos" role="list" data-lightbox-group="">');
    const photos = out.match(/<a [^>]*href="[^"]+press-[a-z]+\.jpg"[^>]*>/g)!;
    expect(photos).toHaveLength(4);
    for (const a of photos) expect(a, a).toMatch(/ data-lightbox[ =][^>]*target="_blank"/);
  });

  it('a case study with a film opens the video dialog, not the image lightbox; theme nights enlarge; mix covers do not', async () => {
    const work = await sections(section('/work', 'case_studies'));
    for (const m of work.matchAll(/<a class="case-play"[^>]*>([\s\S]*?)<\/a>/g)) expect(m[0]).not.toContain('data-lightbox');
    const nights = await sections(section('/theme-nights', 'theme_nights'));
    expect(links(nights).length).toBeGreaterThan(0);
    expect(links(await sections(section('/mixes', 'mix_list')))).toHaveLength(0);
  });
});

describe('sample galleries with "<field>_alt" lists', () => {
  afterAll(() => vi.unstubAllGlobals());

  it('Relay customers: every gallery photo has its own alt text and opens in the lightbox', async () => {
    vi.stubGlobal('fetch', fakeApi(loadPack('relay')).fetch);
    const { view, chrome } = await createLoader({ apiUrl: API, readToken: TOKEN }).load('/customers');
    const out = await render(ContentView, { view, chrome });
    const grid = /<div class="gallery-grid" data-lightbox-group="">([\s\S]*?)<\/div>/.exec(out)![1]!;
    const alts = [...grid.matchAll(/<a [^>]*data-lightbox(?:="")?\s[^>]*><img [^>]*alt="([^"]*)"/g)].map((m) => m[1]);
    expect(alts).toHaveLength(6);
    expect(alts[0]).toMatch(/hospital corridor/i);
    expect(new Set(alts).size).toBe(6);
  });

  it('Wayfarer destinations: an item gallery is a captioned lightbox group, its alt list is not a fact', async () => {
    const pack = loadPack('wayfarer-journal');
    vi.stubGlobal('fetch', fakeApi(pack).fetch);
    const c = pack.collections.find((x: any) => x.key === 'destinations');
    const item = pack.collection_items.find((x: any) => x.collection === 'destinations' && Array.isArray(x.versions[0].fields.gallery_alt));
    const path = fillPattern(c.schema.seo.url_pattern, item.versions[0].fields)!;
    const { view, chrome } = await createLoader({ apiUrl: API, readToken: TOKEN }).load(path);
    const out = await render(ContentView, { view, chrome });
    const alts: string[] = item.versions[0].fields.gallery_alt;
    for (const alt of alts.filter((a) => a.trim())) expect(out, path).toContain(`data-lightbox-caption="${alt.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}"`);
    expect(out).not.toMatch(/Gallery alt/i);
  });
});

for (const set of SETS) {
  describe(`sample set ${set}`, () => {
    const pack = loadPack(set);
    let loader: Loader;
    beforeAll(() => {
      vi.stubGlobal('fetch', fakeApi(pack).fetch);
      loader = createLoader({ apiUrl: API, readToken: TOKEN });
    });
    afterAll(() => vi.unstubAllGlobals());

    it('never nests a lightbox link in another link, and never wraps a decorative image', async () => {
      const paths = pagePaths(pack).map((p) => p.path);
      for (const c of pack.collections) {
        const pattern: string | undefined = c.schema.seo?.url_pattern;
        if (!pattern || pattern.includes('#')) continue;
        for (const i of pack.collection_items.filter((x: any) => x.collection === c.key)) {
          const path = fillPattern(pattern, i.versions[0].fields);
          if (path) paths.push(path);
        }
      }
      const postsPattern = pack.site.posts?.url_pattern ?? '/blog/{slug}';
      for (const p of pack.posts) paths.push(fillPattern(postsPattern, { slug: p.slug })!);
      let total = 0;
      let galleries = 0;
      for (const path of paths) {
        const { view, chrome } = await loader.load(path);
        const out = await render(ContentView, { view, chrome });
        // each lightbox link holds one image with alt text, and no other link
        for (const m of out.matchAll(/<a [^>]*data-lightbox="auto"[^>]*>([\s\S]*?)<\/a>/g)) {
          total++;
          expect(m[1], path).toMatch(/^<img [^>]*alt="[^"]+"[^>]*>$/);
          expect(m[1], path).not.toContain('<a ');
        }
        // a gallery image (it always opens) has alt text or a caption to show
        for (const m of out.matchAll(/<a [^>]*data-lightbox(?:="")?[\s>][^>]*>([\s\S]*?)<\/a>/g)) {
          galleries++;
          expect(`${m[0]}`, path).toMatch(/data-lightbox-caption="[^"]+"|<img [^>]*alt="[^"]+"/);
        }
        // "<field>_alt" lists are folded into their images, never shown as facts
        expect(out, path).not.toMatch(/<dt>[^<]*\balt( text)?\s*<\/dt>/i);
        // and no lightbox link sits inside another link
        let depth = 0;
        for (const tag of out.match(/<a\b[^>]*>|<\/a>/g) ?? []) {
          if (tag === '</a>') depth--;
          else {
            if (/data-lightbox/.test(tag)) expect(depth, `${path}: ${tag}`).toBe(0);
            depth++;
          }
        }
      }
      expect(total + galleries).toBeGreaterThan(0);
    });
  });
}
