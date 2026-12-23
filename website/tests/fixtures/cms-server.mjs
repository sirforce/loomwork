#!/usr/bin/env node
/**
 * A stand-in for the Loomwork delivery API, serving the `loomwork-site` sample set (samples/loomwork-site) the way
 * the API serves it after an import: pages, collection items, posts, forms, redirects and media. The website's
 * tests run the built server against it; `pnpm --filter website dev:fixture` runs it for local development:
 *
 *   node tests/fixtures/cms-server.mjs [--port 4400]
 *   LOOMWORK_API_URL=http://127.0.0.1:4400 LOOMWORK_READ_TOKEN=<printed token> pnpm --filter website dev
 *
 * In tests, `startFixtureCms()` also lets a test take the CMS down, edit a page, see form submissions and choose
 * the ending a form's submissions are answered with.
 * Not a complete API: only what the website reads.
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPack, MEDIA_BASE, SAMPLES_DIR } from '../../../samples/tools/lib/pack.mjs';

export const FIXTURE_TOKEN = 'cms_read_0123456789abcdef0123456789abcdef';
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };

function contentFrom(pkg, slug, origin) {
  const media = (v) => JSON.parse(JSON.stringify(v).replaceAll(`${MEDIA_BASE}/${slug}/`, `${origin}/media/`));
  const def = pkg.site?.default_locale ?? 'en';
  const version = (x) => x.versions.find((v) => v.locale === def) ?? x.versions[0];
  const pages = pkg.pages
    .filter((p) => p.status === 'published')
    .map((p) => {
      const v = version(p);
      return media({ slug: p.slug, title: v.title, page_type: p.page_type, status: 'published', published: p.published_at, updated: p.published_at, locale: v.locale, fields: v.fields, seo_fields: v.seo });
    });
  const items = {};
  for (const i of pkg.collection_items.filter((x) => x.status === 'published')) {
    const v = version(i);
    (items[i.collection] ??= []).push(media({ ...v.fields, meta: { id: i.ref, collection: i.collection, locale: v.locale, seo_fields: v.seo } }));
  }
  const author = (s) => {
    const a = pkg.authors.find((x) => x.slug === s);
    return { slug: s, first_name: a?.first_name ?? '', last_name: a?.last_name ?? '', profile_image: a?.profile_image ?? null };
  };
  const term = (list, s) => ({ slug: s, name: list.find((x) => x.slug === s)?.name ?? s });
  const posts = pkg.posts
    .filter((p) => p.status === 'published')
    .map((p) => {
      const v = version(p);
      return media({
        slug: p.slug,
        title: v.title,
        status: 'published',
        created: p.published_at,
        published: p.published_at,
        updated: p.published_at,
        summary: v.summary,
        body: v.body,
        featured_image: v.featured_image,
        featured_image_alt: v.featured_image_alt,
        seo_title: v.seo_title,
        meta_description: v.seo_description,
        locale: v.locale,
        author: author(p.author),
        categories: p.categories.map((c) => term(pkg.categories, c)),
        tags: p.tags.map((t) => term(pkg.tags, t)),
        seo_fields: v.seo,
      });
    })
    .sort((a, b) => b.published.localeCompare(a.published));
  const forms = Object.fromEntries(pkg.forms.filter((f) => f.status === 'published').map((f) => [f.key, f]));
  return { pages, items, posts, forms, redirects: pkg.redirects ?? [], site: pkg.site ?? {} };
}

const paginate = (all, url) => {
  const page = Math.max(1, Number(url.searchParams.get('page') ?? 1));
  const size = Math.min(100, Math.max(1, Number(url.searchParams.get('page_size') ?? 10)));
  const data = all.slice((page - 1) * size, page * size);
  return { meta: { count: all.length, previous_page: page > 1 ? page - 1 : null, next_page: page * size < all.length ? page + 1 : null }, data };
};

/** Start the fixture. Resolves to `{ url, token, state, close, setDown, patchPage, setEnding, requests }`. */
export async function startFixtureCms({ port = 4400, host = '127.0.0.1', token = FIXTURE_TOKEN, slug = 'loomwork-site' } = {}) {
  const origin = `http://${host}:${port}`;
  const { pkg, errors } = buildPack(slug, { inlineMedia: false });
  if (errors.length) throw new Error(`samples/${slug} does not build: ${errors.join('; ')}`);
  const content = contentFrom(pkg, slug, origin);
  const state = { down: false, submissions: [], events: [], requests: 0, endings: {} };

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  };
  const notFound = (res) => send(res, 404, { code: 'NOT_FOUND', message: 'Not found' });
  const readBody = (req) =>
    new Promise((resolve) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => resolve(raw));
    });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', origin);
    const p = url.pathname;
    if (p.startsWith('/media/')) {
      const file = join(SAMPLES_DIR, slug, 'media', p.slice(7).replace(/[^A-Za-z0-9._-]/g, ''));
      if (!existsSync(file)) return notFound(res);
      res.writeHead(200, { 'content-type': TYPES[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream' });
      return createReadStream(file).pipe(res);
    }
    if (!p.startsWith('/v2/')) return notFound(res);
    state.requests++;
    if (state.down) return send(res, 503, { code: 'UNAVAILABLE', message: 'Fixture is down' });
    if (req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { code: 'UNAUTHORIZED', message: 'Invalid key' });
    let m;
    if (req.method === 'GET' && (m = /^\/v2\/pages\/([^/]+)\/([^/]+)\/$/.exec(p)) && m[1] !== 'search') {
      const page = content.pages.find((x) => x.page_type === m[1] && x.slug === m[2]);
      return page ? send(res, 200, { data: page }) : notFound(res);
    }
    if (req.method === 'GET' && (m = /^\/v2\/pages\/([^/]+)\/$/.exec(p))) return send(res, 200, paginate(content.pages.filter((x) => x.page_type === m[1]), url));
    if (req.method === 'GET' && (m = /^\/v2\/content\/([^/]+)\/$/.exec(p))) {
      if (!content.items[m[1]]) return notFound(res);
      const { meta, data } = paginate(content.items[m[1]], url);
      return send(res, 200, { meta, data: { [m[1]]: data } });
    }
    if (req.method === 'GET' && p === '/v2/posts/') {
      const list = url.searchParams.get('exclude_body') ? content.posts.map(({ body: _b, ...rest }) => rest) : content.posts;
      return send(res, 200, paginate(list, url));
    }
    if (req.method === 'GET' && (m = /^\/v2\/posts\/([^/]+)\/$/.exec(p))) {
      const post = content.posts.find((x) => x.slug === m[1]);
      return post ? send(res, 200, { data: post }) : notFound(res);
    }
    // The content model and the media list, which the Nuxt and SvelteKit starters read before any page (the
    // website does not): enough for tests/browser/ending-page.mjs to run those starters against this fixture.
    if (req.method === 'GET' && p === '/v2/admin/page-types/') return send(res, 200, { data: pkg.page_types ?? [] });
    if (req.method === 'GET' && p === '/v2/admin/collections/') return send(res, 200, { data: pkg.collections ?? [] });
    if (req.method === 'GET' && p === '/v2/media/') return send(res, 200, { meta: { count: 0, previous_page: null, next_page: null }, data: [] });
    if (req.method === 'GET' && p === '/v2/seo/site/') return send(res, 200, { data: content.site });
    if (req.method === 'GET' && p === '/v2/seo/redirects/') return send(res, 200, { data: content.redirects });
    if (req.method === 'GET' && (m = /^\/v2\/forms\/([^/]+)\/$/.exec(p))) {
      const f = content.forms[m[1]];
      return f ? send(res, 200, { data: { key: f.key, name: f.name, definition: f.definition, settings: { turnstile: false, closed: false }, started_token: 'fixture-started' } }) : notFound(res);
    }
    if (req.method === 'POST' && (m = /^\/v2\/forms\/([^/]+)\/(submissions|events)\/$/.exec(p))) {
      if (!content.forms[m[1]]) return notFound(res);
      const body = JSON.parse((await readBody(req)) || '{}');
      if (m[2] === 'events') {
        state.events.push({ form: m[1], ...body });
        return send(res, 202, { data: { ok: true } });
      }
      state.submissions.push({ form: m[1], body, forwardedFor: req.headers['x-forwarded-for'] ?? null, visitorUserAgent: req.headers['x-loomwork-visitor-user-agent'] ?? null });
      // the ending a test set for this form (`setEnding`), else the definition's first one as it is
      const ending = state.endings[m[1]] ?? content.forms[m[1]].definition.endings?.[0] ?? null;
      return send(res, 202, { data: { received: true, ending } });
    }
    return notFound(res);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  return {
    url: origin,
    token,
    state,
    setDown: (down) => (state.down = down),
    /** Change a page's fields in place (as an editor publishing would). */
    patchPage: (type, pageSlug, fields) => {
      const page = content.pages.find((x) => x.page_type === type && x.slug === pageSlug);
      if (!page) throw new Error(`no page ${type}/${pageSlug}`);
      Object.assign(page.fields, fields);
    },
    /**
     * What the next submissions of a form are answered with, as the API renders an ending (spec 080: `body_html`,
     * `button`, `page`); null goes back to the definition's first ending.
     */
    setEnding: (formKey, ending) => {
      if (ending) state.endings[formKey] = ending;
      else delete state.endings[formKey];
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf('--port');
  const port = i > 0 ? Number(process.argv[i + 1]) : 4400;
  const cms = await startFixtureCms({ port });
  console.log(`Fixture CMS (samples/loomwork-site) at ${cms.url}\n  LOOMWORK_API_URL=${cms.url} LOOMWORK_READ_TOKEN=${cms.token}`);
}
