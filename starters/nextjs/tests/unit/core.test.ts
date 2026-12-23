import { describe, expect, it } from 'vitest';
import { localizePath, normalizePath, parsePageRef, postsBasePath, splitLocale, toLocalPath } from '@/lib/loomwork/paths';
import { affectedPaths, buildRss, matchRedirect, signWebhook, verifyWebhook } from '@/lib/loomwork/site';
import { headElements, listingSeo, renderHead, withNoindex } from '@/lib/loomwork/seo';
import { collectionKeysFromSitemap, commonParent } from '@/lib/loomwork/site-index';
import { describeField, describeFields, HERO_KEYS, heroView, sectionsOf, sectionView } from '@/lib/loomwork/content';
import type { MotionSectionView } from '@/lib/loomwork/motion';
import { motionSectionHtml } from '@/lib/loomwork/motion-html';
import { toMetadata } from '@/lib/metadata';
import { fixture } from '../fixtures';

const headers = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });

describe('paths', () => {
  it('maps API URLs to local paths', () => {
    expect(toLocalPath('https://x.example/journal/a', 'https://x.example')).toBe('/journal/a');
    expect(toLocalPath('https://x.example/', 'https://x.example')).toBe('/');
    expect(toLocalPath('https://x.example/faq#q', 'https://x.example')).toBe('/faq#q');
    expect(toLocalPath('https://other.example/a', 'https://x.example')).toBeNull();
  });
  it('splits and adds locale prefixes', () => {
    expect(splitLocale('/fr/journal/a', ['en', 'fr'], 'en')).toEqual({ locale: 'fr', path: '/journal/a' });
    expect(splitLocale('/fr', ['en', 'fr'], 'en')).toEqual({ locale: 'fr', path: '/' });
    expect(splitLocale('/fresh/', ['en', 'fr'], 'en')).toEqual({ locale: 'en', path: '/fresh' });
    expect(localizePath('/', 'fr', 'en')).toBe('/fr');
    expect(localizePath('/faq#a', 'fr', 'en')).toBe('/fr/faq#a');
    expect(localizePath('https://a.example/', 'fr', 'en')).toBe('https://a.example/');
    expect(normalizePath('/a/b/')).toBe('/a/b');
  });
  it('reads the posts base path and page references', () => {
    expect(postsBasePath({ posts: { url_pattern: '/journal/{slug}' } })).toBe('/journal');
    expect(postsBasePath({})).toBe('/blog');
    expect(parsePageRef('/v2/pages/brew-guide/pour-over/')).toEqual({ type: 'brew-guide', slug: 'pour-over' });
    expect(parsePageRef('/about')).toBeNull();
  });
  it('finds collection keys and common parents', () => {
    expect(collectionKeysFromSitemap('<loc>https://a/sitemaps/pages.xml</loc><loc>https://a/sitemaps/products.xml</loc>')).toEqual(['products']);
    expect(commonParent(['/shop/a', '/shop/b'])).toBe('/shop');
    expect(commonParent(['/a', '/b'])).toBeNull();
  });
});

describe('redirects', () => {
  const list = [
    { from: '/blog/*', to: '/journal/*', status: 301 as const },
    { from: '/store', to: '/shop', status: 301 as const },
    { from: '/gone', to: '', status: 410 as const },
  ];
  it('matches exact paths and wildcards', () => {
    expect(matchRedirect(list, '/store/')?.to).toBe('/shop');
    expect(matchRedirect(list, '/blog/hello')?.to).toBe('/journal/hello');
    expect(matchRedirect(list, '/gone')?.status).toBe(410);
    expect(matchRedirect(list, '/journal/x')).toBeNull();
  });
});

describe('webhooks', () => {
  const body = JSON.stringify({ event: 'post.published', data: { slug: 'cold-brew' } });
  it('accepts a valid signature and rejects tampering, old timestamps and missing secrets', () => {
    const h = signWebhook(body, 's3cret');
    expect(verifyWebhook(body, headers(h), 's3cret')).toBe(true);
    expect(verifyWebhook(body + ' ', headers(h), 's3cret')).toBe(false);
    expect(verifyWebhook(body, headers(h), 'other')).toBe(false);
    expect(verifyWebhook(body, headers(h), '')).toBe(false);
    const old = signWebhook(body, 's3cret', Math.floor(Date.now() / 1000) - 3600);
    expect(verifyWebhook(body, headers(old), 's3cret')).toBe(false);
  });
  it('works out the affected paths', () => {
    const { index } = fixture('ember-and-oak');
    expect(affectedPaths(index, { event: 'post.published', data: { slug: 'x' } })).toEqual(expect.arrayContaining(['/journal', '/journal/x', '/fr/journal/x']));
    expect(affectedPaths(index, { event: 'page.published', data: { slug: 'about', pageType: 'landing-page' } })).toContain('/about');
    const product = index.collections.find((c) => c.key === 'products')!.items[0]!;
    const paths = affectedPaths(index, { event: 'collection_item.published', data: { collection: 'products', id: (product as { meta: { id: number } }).meta.id } });
    expect(paths).toContain('/shop');
    expect(paths.some((p) => p.startsWith('/shop/'))).toBe(true);
  });
});

describe('seo', () => {
  const seo = {
    title: 'A <b> & "c"',
    description: 'd',
    canonical: 'https://x.example/a',
    meta_tags: [{ name: 'description', content: 'd' }, { property: 'og:title', content: 't' }, { property: 'article:author', content: 'Ann' }],
    link_tags: [{ rel: 'canonical', href: 'https://x.example/a' }, { rel: 'alternate', hreflang: 'fr', href: 'https://x.example/fr/a' }],
    json_ld: [{ '@type': 'WebPage', name: '</script><script>alert(1)</script>' }],
  };
  it('renders the API meta_tags and link_tags, escaping values and JSON-LD', () => {
    const html = renderHead(seo);
    expect(html).toContain('<title>A &lt;b&gt; &amp; &quot;c&quot;</title>');
    expect(html).toContain('<meta property="article:author" content="Ann">');
    expect(html).toContain('<link rel="alternate" hreflang="fr" href="https://x.example/fr/a">');
    expect(html).not.toContain('</script><script>');
    expect(headElements(seo).filter((t) => t.tag === 'script')).toHaveLength(1);
  });
  it('falls back to the structured fields without meta_tags', () => {
    const tags = headElements({ title: 'T', canonical: 'https://x.example/', open_graph: { image: 'https://x.example/i.png' } });
    expect(tags).toContainEqual({ tag: 'meta', attrs: { property: 'og:image', content: 'https://x.example/i.png' } });
  });
  it('builds listing seo from site settings', () => {
    const s = listingSeo({ name: 'Site', base_url: 'https://x.example', default_og_image: 'https://x.example/og.png' }, { title: 'Journal', path: '/journal', locale: 'en' });
    expect(s.title).toBe('Journal | Site');
    expect(s.canonical).toBe('https://x.example/journal');
    expect(s.open_graph?.image).toBe('https://x.example/og.png');
    expect(s.json_ld?.map((n) => n['@type'])).toEqual(['CollectionPage', 'BreadcrumbList']);
    expect(withNoindex(s).robots).toBe('noindex, nofollow');
  });
  it('maps a seo block to Next.js metadata', () => {
    const m = toMetadata({
      title: 'Post | Site',
      description: 'desc',
      canonical: 'https://x.example/p',
      robots: 'index, follow',
      open_graph: { type: 'article', image: 'https://x.example/i.jpg', image_alt: 'alt', article: { published_time: '2026-01-01', author: 'Ann' } },
      twitter: { card: 'summary_large_image', site: '@x', image: 'https://x.example/i.jpg' },
      alternates: [{ hreflang: 'fr', href: 'https://x.example/fr/p' }],
    });
    expect(m.title).toEqual({ absolute: 'Post | Site' });
    expect(m.alternates?.canonical).toBe('https://x.example/p');
    expect(m.alternates?.languages).toEqual({ fr: 'https://x.example/fr/p' });
    expect((m.openGraph as { type: string }).type).toBe('article');
  });
});

describe('field inference', () => {
  const { index } = fixture('ember-and-oak');
  const ctx = { index, locale: 'en' };
  it('infers each field type from its value', () => {
    const f = { image_alt: 'A cup', image: 'https://m.example/a.jpg', when: '2026-01-02', html: '<p>x</p>', servings: 3, price: 18, currency: 'USD', ok: true, notes: ['a', 'b'] };
    const kinds = Object.fromEntries(describeFields(ctx, f).map((v) => [v.key, v.kind]));
    expect(kinds).toEqual({ image: 'image', when: 'date', html: 'html', servings: 'number', price: 'number', ok: 'boolean', notes: 'list', currency: 'text' });
    const image = describeField(ctx, 'image', f.image, f);
    expect(image?.kind === 'image' && image.image.alt).toBe('A cup');
    const price = describeField(ctx, 'price', 18, f);
    expect(price?.kind === 'number' && price.text).toBe('$18');
  });
  it('resolves collection and page references to cards', () => {
    const product = index.collections.find((c) => c.key === 'products')!.items[0] as { meta: { id: number } };
    const refs = describeField(ctx, 'products', [product.meta.id], {});
    expect(refs?.kind).toBe('cards');
    const pages = describeField(ctx, 'guides', ['/v2/pages/brew-guide/pour-over/'], {});
    expect(pages?.kind === 'cards' && pages.cards[0]?.href).toBe('/brew-guides/pour-over');
  });
  it('renders collection items the API already expanded (levels >= 2) as cards', () => {
    const product = index.collections.find((c) => c.key === 'products')!.items[0] as { meta: { id: number } };
    const expanded = { ...product, meta: { id: product.meta.id, collection: 'products', locale: 'en' } };
    const one = describeField(ctx, 'product', expanded, {});
    const many = describeField(ctx, 'products', [expanded], {});
    expect(one?.kind).toBe('cards');
    expect(many?.kind === 'cards' && many.cards.length).toBe(1);
  });
  it('keeps the loaded entries of a partly expanded reference list and drops the raw ids (spec 079)', () => {
    const product = index.collections.find((c) => c.key === 'products')!.items[0] as { meta: { id: number } };
    const expanded = { ...product, meta: { id: product.meta.id, collection: 'products', locale: 'en' } };
    const mixed = describeField(ctx, 'products', [expanded, 987654321], {});
    expect(mixed?.kind === 'cards' && mixed.cards.length).toBe(1);
    const page = { slug: 'pour-over', page_type: 'brew-guide', fields: { title: 'Pour over' } };
    const pages = describeField(ctx, 'guides', [page, '/v2/pages/brew-guide/gone/', 987654321], {});
    expect(pages?.kind === 'cards' && pages.cards.length).toBe(1);
    // Never "[object Object]": a list of anything else keeps only its strings and numbers
    const odd = describeField(ctx, 'notes', ['a', { x: 1 }, 2, [3]], {});
    expect(odd?.kind === 'list' && odd.items).toEqual(['a', '2']);
    expect(describeField(ctx, 'notes', [[1], true], {})).toBeNull();
  });
  it('does not show the id of a reference whose target is gone as a number fact', () => {
    // The key names a collection, so an id that resolves to nothing is a dead reference, not a number
    expect(describeField(ctx, 'related_product', 987654321, {})).toBeNull();
    expect(describeField(ctx, 'products', [987654321, 987654322], {})).toBeNull();
    // Any other number stays a fact
    const floor = describeField(ctx, 'floor', 987654, {});
    expect(floor?.kind === 'number' && floor.text).toBe('987,654');
    expect(describeField(ctx, 'floors', [987654, 987655], {})?.kind).toBe('list');
  });
  it('leaves out a section or element whose main value is absent (a retired field)', () => {
    const page = { sections: [
      { type: 'quote', fields: { attribution: 'Ana' } },
      { type: 'rich_text', fields: {} },
      { type: 'rich_text', fields: { heading: 'Kept' } },
      { type: 'quote', fields: { quote: 'Good.' } },
    ] };
    expect(sectionsOf(ctx, page).map((s) => (s.type === 'rich_text' ? s.heading : s.type === 'quote' ? s.quote : s.type))).toEqual(['Kept', 'Good.']);
    const list = sectionView(ctx, { type: 'faq_list', fields: { faqs: [{ answer: 'No question' }, { question: 'Why?', answer: 'Because.' }] } });
    expect(list.type === 'faq_list' && list.faqs.map((f) => f.id)).toEqual(['why']);
    const hero = sectionView(ctx, { type: 'parallax_hero', fields: { text: 'Only text' } }, 0);
    const html = motionSectionHtml(hero as MotionSectionView);
    expect(html).not.toMatch(/<h1[^>]*><\/h1>/);
    expect(html).toContain('Only text');
  });
  it('turns repeaters, components and unknown sections into generic views', () => {
    expect(describeField(ctx, 'steps', [{ title: 'Heat', text: 'Boil' }], {})?.kind).toBe('repeater');
    expect(describeField(ctx, 'specs', { width: 3 }, {})?.kind).toBe('group');
    const s = sectionView(ctx, { type: 'mystery', fields: { heading: 'H', items: [{ name: 'a' }], cta_url: '/x', cta_label: 'Go' } });
    expect(s).toMatchObject({ type: 'generic', component: 'mystery', heading: 'H', cta: { href: '/x', label: 'Go' } });
  });
  it('keeps presentation settings out of the facts and hands them to the section as settings', () => {
    const keys = describeFields(ctx, { columns: '3', layout: 'cards', frame: 'none', show_map: true, limit: 6, name: 'Kept' }).map((v) => v.key);
    expect(keys).toEqual(['name']);
    // A "columns" list (a comparison table's header) is content, not a setting
    expect(describeFields(ctx, { columns: ['Free', 'Team'] }).map((v) => v.key)).toEqual(['columns']);
    const s = sectionView(ctx, { type: 'destination_grid', fields: { heading: 'H', eyebrow: 'Places', columns: '3', layout: 'Grid wide', notes: ['a'] } });
    expect(s).toMatchObject({ type: 'generic', eyebrow: 'Places', settings: { columns: '3', layout: 'grid-wide' } });
    expect(s.type === 'generic' && s.fields.map((f) => f.key)).toEqual(['notes']);
  });
  it('the centre of a map section (latitude and longitude beside a zoom) is a setting, not facts', () => {
    const s = sectionView(ctx, { type: 'map', fields: { heading: 'On the map', latitude: 20, longitude: 20.5, zoom: 2, notes: ['a'] } });
    expect(s).toMatchObject({ type: 'generic', settings: { zoom: '2', latitude: '20', longitude: '20.5' } });
    expect(s.type === 'generic' && s.fields.map((f) => f.key)).toEqual(['notes']);
    // Without a zoom, coordinates are content (a destination's location)
    expect(describeFields(ctx, { latitude: 68.2, longitude: 13.6 }).map((v) => v.key)).toEqual(['location']);
  });
  it('tidies facts: choice values as labels, no internal flags, one location, units in the value', () => {
    const views = describeFields(ctx, { budget: 'moderate', region: 'north-america', featured: true, latitude: 46.54, longitude: 12.1, ideal_length_days: 8, nights: 1, best_season: 'Late June to mid-September', sku: 'hh-vinyl-blk' });
    const by = Object.fromEntries(views.map((v) => [v.key, v]));
    expect(by.budget).toMatchObject({ label: 'Budget', kind: 'text', text: 'Moderate' });
    expect(by.region).toMatchObject({ text: 'North America' });
    expect(by.featured).toBeUndefined();
    expect(by.latitude).toBeUndefined();
    expect(by.longitude).toBeUndefined();
    expect(by.location).toMatchObject({ label: 'Location', kind: 'link', link: { label: '46.54° N, 12.10° E' } });
    expect((by.location as { link: { href: string } }).link.href).toMatch(/^https:\/\/www\.openstreetmap\.org\/\?mlat=46\.54&mlon=12\.1/);
    expect(by.ideal_length_days).toMatchObject({ label: 'Ideal length', text: '8 days' });
    expect(by.best_season).toMatchObject({ text: 'Late June to mid-September' });
    expect(by.sku).toMatchObject({ text: 'hh-vinyl-blk' }); // identifiers stay as they are
    expect(describeFields(ctx, { latitude: -33.9, longitude: -18.4 }).find((v) => v.key === 'location')).toMatchObject({ link: { label: '33.90° S, 18.40° W' } });
  });
  it('makes a section caption the caption of its image', () => {
    const s = sectionView(ctx, { type: 'screenshot', fields: { image: 'https://m.example/a.png', image_alt: 'App', caption: 'The app' } });
    expect(s.type === 'generic' && s.fields).toEqual([expect.objectContaining({ key: 'image', kind: 'image', caption: 'The app' })]);
    expect(s.type === 'generic' && s.caption).toBeNull();
    const t = sectionView(ctx, { type: 'note', fields: { heading: 'H', caption: 'No image here' } });
    expect(t.type === 'generic' && t.caption).toBe('No image here');
  });
  it('shows icons and logos whole', () => {
    const fx = { index: { ...index, collections: [{ key: 'features', label: 'Features', basePath: null, hasDetail: false, items: [{ meta: { id: 9001 }, title: 'Swaps', icon: 'https://m.example/swap.svg' }, { meta: { id: 9002 }, name: 'Acme', logo: 'https://m.example/acme.png' }, { meta: { id: 9003 }, name: 'Trip', image: 'https://m.example/trip.jpg' }] }] }, locale: 'en' } as unknown as typeof ctx;
    const v = describeField(fx, 'features', [9001, 9002, 9003], {});
    expect(v?.kind === 'cards' && v.cards.map((c) => c.fit ?? null)).toEqual(['icon', 'logo', null]);
  });
  it('reads hero_eyebrow as the hero eyebrow', () => {
    expect(heroView(ctx, { headline: 'Hi', hero_eyebrow: 'Since 2015' }, 'x').eyebrow).toBe('Since 2015');
    expect(HERO_KEYS).toContain('hero_eyebrow');
  });
});

describe('rss', () => {
  it('builds a valid feed with absolute post URLs', () => {
    const { index, posts } = fixture('relay');
    const xml = buildRss(index, posts.slice(0, 3));
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain(`<link>${index.baseUrl}/blog/${posts[0]!.slug}</link>`);
    expect(xml).toContain('isPermaLink="true"');
    expect((xml.match(/<item>/g) ?? []).length).toBe(3);
  });
});
