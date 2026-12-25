/**
 * Build every sample set and check it: package format, references, field
 * schemas, media, SEO and credits. Run with `pnpm samples:test`.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildPack, checkCredits, isFictional, listSets, mediaBytes, MEDIA_BASE, sampleOriginKey } from '../lib/pack.mjs';
import { checkBanners, checkSharing, checkSocial, checkCommerceSchema, checkCoreSchema, validatePackage, LIMITS } from '../lib/validate.mjs';
import { markdownToHtml, parsePostFile } from '../lib/markdown.mjs';
import { auditSet } from '../audit-media.mjs';

const CORE = JSON.parse(fs.readFileSync(new URL('../templates/core-schema.json', import.meta.url), 'utf8'));
const COMMERCE = JSON.parse(fs.readFileSync(new URL('../templates/commerce-schema.json', import.meta.url), 'utf8'));
const sets = listSets();

test('there are sample sets to check', () => {
  assert.ok(sets.length > 0, 'no sets found under samples/');
});

for (const slug of sets) {
  describe(`sample set: ${slug}`, () => {
    const { pkg, errors: buildErrors } = buildPack(slug, { exportedAt: '2026-12-16T00:00:00.000Z' });

    test('sources resolve (references, items files)', () => {
      assert.deepEqual(buildErrors, []);
    });

    test('is a Loomwork package, format version 1, with the spec 039 additions', () => {
      assert.equal(pkg.format, 'loomwork-package');
      assert.equal(pkg.version, 1);
      assert.equal(pkg.scope.kind, 'full');
      assert.ok(pkg.site && typeof pkg.site === 'object');
      assert.ok(Array.isArray(pkg.redirects) && pkg.redirects.length > 0);
    });

    test('the site theme meets WCAG AA contrast in both schemes (spec 060)', () => {
      const theme = pkg.site?.theme;
      if (!theme) return;
      const lum = (hex) => {
        const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
      const failures = [];
      for (const scheme of ['colors', 'dark']) {
        const c = theme[scheme];
        if (!c) continue;
        for (const [fg, bg] of [['text', 'background'], ['text', 'surface'], ['on_primary', 'primary'], ['muted', 'background']]) {
          if (c[fg] && c[bg] && ratio(c[fg], c[bg]) < 4.5) failures.push(`${scheme}.${fg}/${bg} ${ratio(c[fg], c[bg]).toFixed(2)}`);
        }
      }
      assert.deepEqual(failures, []);
    });

    test('no SEO title adds the site name when it already has it', () => {
      const name = pkg.site?.name;
      if (!name) return;
      const titles = [];
      const collect = (o) => {
        if (Array.isArray(o)) return o.forEach(collect);
        if (o && typeof o === 'object') {
          if (o.seo && typeof o.seo.title === 'string') titles.push(o.seo.title);
          Object.values(o).forEach(collect);
        }
      };
      collect([pkg.pages, pkg.posts, pkg.collection_items]);
      // A trailing "| <site name>" when the name is already earlier in the title (e.g. "Brand: tagline | Brand")
      const sep = pkg.site?.title_separator ?? ' | ';
      const repeated = titles.filter((t) => t.endsWith(`${sep.trimEnd()} ${name}`) && t.slice(0, -name.length).includes(name));
      assert.deepEqual(repeated, []);
    });

    test('has a published contact form, with a demo notice on fictional sets (spec 053)', () => {
      const contact = pkg.forms.find((f) => f.key === 'contact');
      assert.ok(contact, 'no contact form');
      assert.equal(contact.status, 'published');
      assert.deepEqual(contact.published, { version: 1, definition: contact.definition });
      const notice = contact.definition.fields.some((f) => f.type === 'statement' && /fictional/.test(f.text));
      // loomwork-site is Loomwork's own website ("fictional": false in pack.json): a real contact form
      assert.equal(notice, isFictional(slug), isFictional(slug) ? 'fictional sets need the demo notice' : 'a real site must not call itself fictional');
    });

    test('passes validation (references, schemas, media, SEO, slugs, lengths)', () => {
      assert.deepEqual(validatePackage(pkg, { fictional: isFictional(slug) }), []);
    });

    test('keeps the core schema the starter kits rely on', () => {
      assert.deepEqual(checkCoreSchema(pkg, CORE), []);
    });

    test('has a small catalog in the Commerce catalog format (spec 057)', { skip: !isFictional(slug) && 'a real site (loomwork.link) sells nothing' }, () => {
      assert.deepEqual(checkCommerceSchema(pkg, COMMERCE), []);
      const products = pkg.collection_items.filter((i) => i.collection === 'products' && i.versions.some((v) => v.fields.variants?.length));
      assert.ok(products.length >= 2, 'at least two products with variants');
    });

    test('no redirect shadows the shop of a set with a catalog (/shop, /cart, /checkout)', () => {
      if (!pkg.collection_items.some((i) => i.collection === 'products')) return;
      const shop = /^\/(shop|cart|checkout)(\/|\*|$)/;
      assert.deepEqual(pkg.redirects.filter((r) => shop.test(r.from) && (r.status === 410 || !r.to)).map((r) => r.from), []);
    });

    test('local links lead somewhere: no unpublished posts, files come from media (media:<file>)', () => {
      // Every site path in content: link fields (…_url, href) and href="/…" in HTML
      const paths = new Set();
      const collect = (o, key = '') => {
        if (Array.isArray(o)) return o.forEach((v) => collect(v, key));
        if (o && typeof o === 'object') return Object.entries(o).forEach(([k, v]) => collect(v, k));
        if (typeof o !== 'string') return;
        if (/(^|_)(url|href)$/.test(key) && /^\/(?!\/)/.test(o)) paths.add(o.split(/[?#]/)[0]);
        for (const m of o.matchAll(/href="(\/(?!\/)[^"#?]*)/g)) paths.add(m[1]);
      };
      collect([pkg.pages, pkg.posts, pkg.collection_items, pkg.site]);
      const SITE_FILES = new Set(['/rss.xml', '/sitemap.xml', '/robots.txt', '/llms.txt', '/llms-full.txt']);
      const files = [...paths].filter((p) => /\.[a-z0-9]+$/i.test(p) && !SITE_FILES.has(p));
      assert.deepEqual(files, [], 'links to files the site does not serve (use media:<file> for downloads)');
      const unpublished = new Set(pkg.posts.filter((p) => p.status !== 'published').map((p) => p.slug));
      const toUnpublished = [...paths].filter((p) => unpublished.has(p.split('/').filter(Boolean).pop()));
      assert.deepEqual(toUnpublished, [], 'links to posts that are not published (scheduled or draft)');
    });

    test('credits every photo; everything else is listed as generated', () => {
      assert.deepEqual(checkCredits(slug), []);
    });

    test('every media URL in content is in the package, and every package file is used', () => {
      const { media, ...content } = pkg;
      const json = JSON.stringify(content);
      const urls = new Set(media.map((m) => m.url));
      for (const m of json.match(new RegExp(`${MEDIA_BASE}/[^"\\\\]+`, 'g')) ?? []) assert.ok(urls.has(m), `missing media ${m}`);
      const unused = media.filter((m) => !json.includes(m.url) && !['logo.svg', 'mark.svg'].includes(m.ref));
      assert.deepEqual(unused.map((m) => m.ref), [], 'unused media files (remove them or use them)');
    });

    test('every page, post and item version has a complete seo object', () => {
      const versions = [
        ...pkg.pages.flatMap((p) => p.versions),
        ...pkg.posts.flatMap((p) => p.versions),
        ...pkg.collection_items.flatMap((i) => i.versions),
      ];
      for (const v of versions) {
        for (const k of ['title', 'description', 'og_image', 'og_image_alt', 'schema_type']) assert.ok(v.seo?.[k], `seo.${k} missing`);
        assert.ok(v.seo.title.length <= LIMITS.title && v.seo.description.length <= LIMITS.description);
      }
      for (const t of [...pkg.page_types, ...pkg.collections]) {
        for (const k of ['url_pattern', 'title_template', 'schema_type', 'json_ld_map', 'og_type', 'sitemap']) {
          assert.ok(t.schema.seo?.[k] !== undefined, `${t.slug ?? t.key}: schema.seo.${k} missing`);
        }
      }
    });

    test('slugs are unique per kind', () => {
      for (const kind of ['pages', 'posts', 'authors', 'categories', 'tags', 'page_types']) {
        const slugs = pkg[kind].map((x) => x.slug);
        assert.equal(new Set(slugs).size, slugs.length, `duplicate ${kind} slug`);
      }
    });

    test('every gallery has alt text: a <field>_alt list of the same length, no blanks', () => {
      // a gallery: a list of two or more package media; not logo grids, not frames (one frames_alt string),
      // not product images (the product's image_alt)
      const media = (v) => typeof v === 'string' && v.startsWith(MEDIA_BASE);
      const problems = [];
      const walk = (o, at, collection) => {
        if (Array.isArray(o)) return o.forEach((x, i) => walk(x, `${at}[${i}]`, collection));
        if (!o || typeof o !== 'object') return;
        for (const [k, v] of Object.entries(o)) {
          const gallery = Array.isArray(v) && v.length > 0 && v.every(media);
          if (!gallery) {
            walk(v, `${at}.${k}`, collection);
            continue;
          }
          if (/logo/.test(k) || typeof o[`${k}_alt`] === 'string' || (collection === 'products' && k === 'images')) continue;
          const alt = o[`${k}_alt`];
          if (!Array.isArray(alt)) problems.push(`${at}.${k}: no ${k}_alt list`);
          else if (alt.length !== v.length) problems.push(`${at}.${k}_alt: ${alt.length} entries for ${v.length} images`);
          else if (alt.some((a) => typeof a !== 'string' || !a.trim())) problems.push(`${at}.${k}_alt: an empty entry`);
        }
      };
      for (const p of pkg.pages) walk(p.versions, `page ${p.slug}`);
      for (const i of pkg.collection_items) walk(i.versions, `${i.collection}/${i.ref}`, i.collection);
      for (const p of pkg.posts) walk(p.versions, `post ${p.slug}`);
      assert.deepEqual(problems, []);
    });

    // loomwork-site also carries the product videos of the tour (thirteen web cuts): it gets 32 MB
    const budgetMb = slug === 'loomwork-site' ? 32 : 25;
    test(`media stays under ${budgetMb} MB`, () => {
      assert.ok(mediaBytes(slug) < budgetMb * 1024 * 1024, `${(mediaBytes(slug) / 1048576).toFixed(1)} MB`);
    });

    test('every post and collection item has its own lead image (samples/MEDIA-AUDIT.md)', () => {
      const audit = auditSet(slug);
      assert.deepEqual(audit.missingItems.map((i) => `${i.kind}/${i.id}`), [], 'items without a lead image');
      assert.deepEqual(audit.sharedWithin, [], 'two items of one collection share a lead image');
    });

    test('images are web-sized: at most 1600 px on the longest side and 350 KB', () => {
      const big = auditSet(slug).files.filter((f) => f.issues.some((i) => !i.startsWith('small')));
      assert.deepEqual(big.map((f) => `${f.file}: ${f.issues.join(', ')}`), []);
    });
  });
}

describe('origin keys: a second import finds what the first one made (spec 078)', () => {
  const ORIGIN_KEY = /^[A-Za-z0-9_-]{8,64}$/; // the importer's rule
  const KINDS = ['media', 'pages', 'posts', 'collection_items'];
  const built = sets.map((slug) => ({ slug, pkg: buildPack(slug, { inlineMedia: false }).pkg }));

  test('every media file, page, post and collection item has one, unique in its set', () => {
    for (const { slug, pkg } of built) {
      for (const kind of KINDS) {
        const keys = pkg[kind].map((e) => e.origin_key);
        assert.deepEqual(keys.filter((k) => typeof k !== 'string' || !ORIGIN_KEY.test(k)), [], `${slug} ${kind}`);
        assert.equal(new Set(keys).size, keys.length, `${slug} ${kind}: keys repeat`);
      }
    }
  });

  test('a rebuild gives the same keys, and no two sets share one', () => {
    const all = new Map();
    for (const { slug, pkg } of built) {
      const again = buildPack(slug, { inlineMedia: false }).pkg;
      for (const kind of KINDS) {
        assert.deepEqual(again[kind].map((e) => e.origin_key), pkg[kind].map((e) => e.origin_key), `${slug} ${kind}`);
        for (const e of pkg[kind]) {
          const id = `${kind}:${e.origin_key}`;
          assert.equal(all.get(id) ?? slug, slug, `${id} is in ${all.get(id)} and ${slug}`);
          all.set(id, slug);
        }
      }
    }
  });

  test('an item is known by its id in the sources, not by its position', () => {
    for (const { slug, pkg } of built) {
      const counts = new Map();
      for (const item of pkg.collection_items) {
        const n = counts.get(item.collection) ?? 0;
        counts.set(item.collection, n + 1);
        const source = JSON.parse(fs.readFileSync(new URL(`../../${slug}/content/items/${item.collection}.json`, import.meta.url), 'utf8'))[n];
        assert.equal(item.origin_key, sampleOriginKey(slug, 'item', `${item.collection}/${source.id}`));
      }
    }
  });

  test('the validator refuses a package without them', () => {
    const p = structuredClone(built[0].pkg);
    delete p.media[0].origin_key;
    p.collection_items[0].origin_key = 'short';
    p.pages[1].origin_key = p.pages[0].origin_key;
    const errors = validatePackage(p, { fictional: isFictional(built[0].slug) });
    assert.ok(errors.some((e) => e.includes('media') && e.includes('origin_key')), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes('collection item') && e.includes('origin_key')));
    assert.ok(errors.some((e) => e.includes('duplicate origin_key')));
  });
});

describe('validator catches broken packages', () => {
  const base = sets.length ? buildPack(sets[0], { inlineMedia: false }).pkg : null;
  const broken = (mutate) => {
    const p = structuredClone(base);
    mutate(p);
    return validatePackage(p);
  };

  test('a real site needs no .example domain or demo notices, a fictional one does', { skip: !base }, () => {
    const real = structuredClone(base);
    real.site.base_url = 'https://www.loomwork.link';
    for (const f of real.forms) f.definition.fields = f.definition.fields.filter((x) => x.type !== 'statement');
    assert.deepEqual(validatePackage(real, { fictional: false }), []);
    const errors = validatePackage(real);
    assert.ok(errors.some((e) => e.includes('.example domain')));
    assert.ok(errors.some((e) => e.includes('needs a demo notice')));
  });

  test('unknown author, category and missing media', { skip: !base }, () => {
    const errors = broken((p) => {
      p.posts[0].author = 'nobody';
      p.posts[0].categories = ['nope'];
      p.posts[0].versions[0].featured_image = `${MEDIA_BASE}/x/missing.jpg`;
    });
    assert.ok(errors.some((e) => e.includes('unknown author')));
    assert.ok(errors.some((e) => e.includes('unknown category')));
    assert.ok(errors.some((e) => e.includes('not in the package')));
  });

  test('unknown field key, unknown page type and long SEO title', { skip: !base }, () => {
    const errors = broken((p) => {
      p.pages[0].versions[0].fields.not_a_field = 'x';
      p.pages[0].versions[0].seo.title = 'x'.repeat(300);
    });
    errors.push(...broken((p) => { p.pages[0].page_type = 'ghost'; }));
    assert.ok(errors.some((e) => e.includes('"not_a_field" is not a field')));
    assert.ok(errors.some((e) => e.includes('seo.title is 300 characters')));
    assert.ok(errors.some((e) => e.includes('unknown page type "ghost"')));
  });

  test('a dangling collection reference', { skip: !base }, () => {
    const errors = broken((p) => {
      const t = p.page_types.find((x) => x.slug === 'home');
      t.schema.fields.push({ name: 'Pick', key: 'pick', type: 'reference', reference_type: 'collection', collection_key: 'faqs' });
      p.pages.find((x) => x.page_type === 'home').versions[0].fields.pick = 99999;
    });
    assert.ok(errors.some((e) => e.includes('99999 is not an item of "faqs"')));
  });
});

describe('notification banners (spec 061)', () => {
  const at = Date.parse('2026-12-17T12:00:00Z');
  const live = (b) => (!b.starts_at || Date.parse(b.starts_at) <= at) && (!b.ends_at || at < Date.parse(b.ends_at));
  const banners = (slug) => buildPack(slug, { inlineMedia: false }).pkg.site.banners ?? [];

  test('three demos show the range: site-wide dismissible, page-scoped collapsible, a fixed warning', () => {
    const [ember] = banners('ember-and-oak');
    assert.equal(ember.scope, 'site');
    assert.equal(ember.dismissible, true);
    const [harbor] = banners('harbor-table');
    assert.deepEqual([harbor.scope, harbor.paths, harbor.collapsible], ['pages', ['/reservations'], true]);
    const [relay] = banners('relay');
    assert.deepEqual([relay.tone, relay.dismissible, relay.collapsible], ['warning', false, false]);
    for (const b of [ember, harbor, relay]) assert.ok(live(b) && Date.parse(b.ends_at) > at + 90 * 86_400_000, `${b.id} is live for months`);
  });

  test('the validator applies the API rules', () => {
    assert.deepEqual(checkBanners([{ id: 'ok', message: 'Hi [x](/x)', scope: 'pages', paths: ['/blog/*'] }]), []);
    const errors = checkBanners([
      { id: 'Bad Id', message: '' },
      { id: 'a', message: 'See [x](javascript:alert)', starts_at: '2026-12-02T00:00:00Z', ends_at: '2026-12-01T00:00:00Z', scope: 'pages', timezone: 'Mars/Base', colour: 'red' },
      { id: 'a', message: 'x', exclude_paths: ['shop'], link: { label: 'x', url: 'http://x.example' } },
    ]);
    for (const e of ['id must be', 'message is required', 'must be a site path', 'ends_at must be after', 'needs at least one path', 'unknown time zone', 'unknown key "colour"', 'duplicate id', 'must be a path', 'link needs a label']) {
      assert.ok(errors.some((x) => x.includes(e)), e);
    }
  });
});

describe('social links and sharing (spec 062)', () => {
  const site = (slug) => buildPack(slug, { inlineMedia: false }).pkg.site;
  const demos = listSets().filter((s) => isFictional(s));

  test('every demo has fictional profiles on reserved .example hosts, and sameAs derives from them', () => {
    for (const slug of demos) {
      const s = site(slug);
      assert.ok(s.social?.length >= 3, `${slug} has profiles`);
      for (const p of s.social) {
        const host = p.network === 'email' ? p.url.split('@')[1] : new URL(p.url).hostname;
        assert.match(host, /\.example$/, `${slug} ${p.network}: ${p.url}`);
        if (p.network !== 'email') assert.equal(host, `${p.network}.example`, `${slug}: one placeholder host per network`);
      }
      assert.deepEqual(s.organization.same_as, [], `${slug}: same_as is derived from site.social`);
      assert.ok(!s.sharing?.via, `${slug}: no via handle (it would name a real X account)`);
    }
  });

  test('share bars on posts in every demo, Wayfarer destinations (items) and Volta journal', () => {
    for (const slug of demos) assert.ok(site(slug).sharing.enabled_on.includes('posts'), slug);
    assert.ok(site('wayfarer-journal').sharing.enabled_on.includes('items'));
    assert.match(site('volta').posts.url_pattern, /^\/journal\//);
  });

  test('www has no profiles until the owner supplies them', () => {
    assert.ok(!site('loomwork-site').social?.length);
  });

  test('the validator applies the API rules', () => {
    assert.deepEqual(checkSocial([{ network: 'instagram', url: 'https://instagram.example/a', handle: '@a' }, { network: 'email', url: 'mailto:a@b.example' }]), []);
    const errors = checkSocial([
      { network: 'myspace', url: 'https://myspace.example/a' },
      { network: 'x', url: 'http://x.example/a' },
      { network: 'email', url: 'https://mail.example' },
      { network: 'instagram', url: 'https://instagram.com/realperson', colour: 'red' },
    ]);
    for (const e of ['unknown network "myspace"', 'must be an https URL', 'mailto:', 'reserved .example', 'unknown key "colour"']) assert.ok(errors.some((x) => x.includes(e)), e);
    assert.ok(checkSocial(Array.from({ length: 13 }, (_, i) => ({ network: 'other', url: `https://other.example/${i}` }))).some((e) => e.includes('at most 12')));
    assert.deepEqual(checkSocial([{ network: 'instagram', url: 'https://instagram.com/loomwork' }], { fictional: false }), []);
    assert.deepEqual(checkSharing({ networks: ['x', 'email'], enabled_on: ['posts', 'items'] }), []);
    const sharing = checkSharing({ networks: ['x', 'x', 'myspace'], enabled_on: ['everything'], via: 'bad handle' });
    for (const e of ['duplicate', 'unknown share network "myspace"', 'unknown page kind "everything"', 'via']) assert.ok(sharing.some((x) => x.includes(e)), e);
  });
});

describe('markdown', () => {
  test('converts the subset the samples use', () => {
    const html = markdownToHtml('## Hi\n\nA **b** and *i* [link](/x).\n\n- one\n- two\n\n1. a\n2. b\n\n> quote\n\n![Alt](/img.jpg "Cap")');
    assert.equal(
      html,
      '<h2>Hi</h2>\n<p>A <strong>b</strong> and <em>i</em> <a href="/x">link</a>.</p>\n<ul><li>one</li><li>two</li></ul>\n<ol><li>a</li><li>b</li></ol>\n<blockquote><p>quote</p></blockquote>\n<figure><img src="/img.jpg" alt="Alt" loading="lazy"><figcaption>Cap</figcaption></figure>'
    );
  });

  test('converts fenced code blocks, escaping the code and keeping blank lines', () => {
    const html = markdownToHtml('Run:\n\n```bash\nnpx create-loomwork-site <dir>\n\npnpm dev && echo "ok"\n```\n\nDone.');
    assert.equal(
      html,
      '<p>Run:</p>\n<pre><code class="language-bash">npx create-loomwork-site &lt;dir&gt;\n\npnpm dev &amp;&amp; echo &quot;ok&quot;</code></pre>\n<p>Done.</p>'
    );
    assert.equal(markdownToHtml('```\nplain\n```'), '<pre><code>plain</code></pre>');
  });

  test('reads JSON front matter', () => {
    assert.deepEqual(parsePostFile('---\n{"title":"T"}\n---\nBody', 'x.md'), { meta: { title: 'T' }, body: 'Body' });
    assert.throws(() => parsePostFile('no front matter', 'x.md'));
  });
});
