/**
 * Assemble a sample content set (samples/<slug>/content + media) into a
 * Loomwork package (format version 1, spec 050) with the spec 039 additions
 * (`seo` on versions, `site`, `redirects`) and spec 053 forms (`forms`).
 *
 * Source conventions (see samples/README.md):
 *   "media:<file>"           any string, anywhere: becomes the media file's package URL
 *   "@page/<slug>"           a page reference field value: becomes "/v2/pages/<type>/<slug>/"
 *   "@<collection>/<id>"     a collection reference field value: becomes the item's numeric ref
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markdownToHtml, parsePostFile } from './markdown.mjs';
import { imageSize, mimeFor } from './media.mjs';
import { setRecords } from './metadata.mjs';

export const SAMPLES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DIST_DIR = path.join(SAMPLES_DIR, 'dist');
export const MEDIA_BASE = 'https://samples.loomwork.local';

export const mediaUrl = (slug, file) => `${MEDIA_BASE}/${slug}/${file}`;

/**
 * The origin key (spec 078) of a thing in a sample set: the same in every build, so an import finds what an
 * earlier import of the set made (and updates it) instead of adding it again. Media and items of a collection
 * without a `slug` field have nothing else to be known by. `kind` is media, page, post or item; `id` is the file
 * name, the slug, or `<collection>/<id in the sources>` (never the item's position, which moves when items are
 * added).
 */
export const sampleOriginKey = (slug, kind, id) => createHash('sha256').update(`loomwork-sample:${slug}:${kind}:${id}`).digest('hex').slice(0, 32);

/** Slugs of every sample set (a directory under samples/ with content/pack.json). */
export function listSets(root = SAMPLES_DIR) {
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, 'content', 'pack.json')))
    .map((d) => d.name)
    .sort();
}

const readJson = (file, fallback) => {
  if (!fs.existsSync(file)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing ${file}`);
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: ${e.message}`);
  }
};

const listFiles = (dir, ext) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(ext)).sort() : [];

/**
 * Is a set a fictional business (every set but Loomwork's own website)? `"fictional": false` in pack.json marks a
 * real site: its forms carry no demo notice.
 */
export function isFictional(slug, root = SAMPLES_DIR) {
  return readJson(path.join(root, slug, 'content', 'pack.json')).fictional !== false;
}

/** Media files of a set: everything in media/ with a known type (images, video, audio, PDF, ZIP). */
export function listMediaFiles(setDir) {
  const dir = path.join(setDir, 'media');
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => mimeFor(f)).sort() : [];
}

/** Replace every "media:<file>" token in strings, recursively. */
function expandMedia(value, slug) {
  const re = /\bmedia:([A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpe?g|png|svg|webp|gif|mp4|webm|m4a|pdf|zip))/g;
  const walk = (v) => {
    if (typeof v === 'string') return v.replace(re, (_, f) => mediaUrl(slug, f));
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value);
}

/** Merge a locale's overrides over the default locale's values (one level deep for fields and seo). */
const mergeLocale = (base, over) => ({
  title: over.title ?? base.title,
  fields: { ...(base.fields ?? {}), ...(over.fields ?? {}) },
  seo: { ...(base.seo ?? {}), ...(over.seo ?? {}) },
});

/**
 * Read a set's sources and build its package.
 * Returns { pkg, errors } where errors are problems found while resolving the sources.
 */
export function buildPack(slug, { root = SAMPLES_DIR, inlineMedia = true, exportedAt } = {}) {
  const setDir = path.join(root, slug);
  const contentDir = path.join(setDir, 'content');
  const errors = [];
  const meta = readJson(path.join(contentDir, 'pack.json'));
  const defaultLocale = meta.site?.default_locale ?? 'en';
  const schema = readJson(path.join(contentDir, 'schema.json'));
  const authors = readJson(path.join(contentDir, 'authors.json'), []);
  const taxonomy = readJson(path.join(contentDir, 'taxonomy.json'), { categories: [], tags: [] });
  const defaultDate = meta.default_published_at ?? '2026-01-15T09:00:00.000Z';

  // --- Pages (read first: page references need each page's type) ----------------
  const pageSources = listFiles(path.join(contentDir, 'pages'), '.json').map((f) => {
    const src = readJson(path.join(contentDir, 'pages', f));
    return { ...src, slug: src.slug ?? f.replace(/\.json$/, ''), _file: `pages/${f}` };
  });
  const pageTypeOf = new Map(pageSources.map((p) => [p.slug, p.page_type ?? '*']));

  // --- Collection items: assign numeric refs -------------------------------------
  const itemSources = [];
  const refOf = new Map(); // "<collection>/<id>" -> ref
  let nextRef = 1;
  const collectionKeys = (schema.collections ?? []).map((c) => c.key);
  const itemFiles = listFiles(path.join(contentDir, 'items'), '.json').map((f) => f.replace(/\.json$/, ''));
  for (const key of itemFiles) {
    if (!collectionKeys.includes(key)) errors.push(`items/${key}.json: no collection "${key}" in schema.json`);
  }
  for (const key of [...collectionKeys, ...itemFiles.filter((k) => !collectionKeys.includes(k))]) {
    if (!itemFiles.includes(key)) continue;
    const items = readJson(path.join(contentDir, 'items', `${key}.json`));
    if (!Array.isArray(items)) {
      errors.push(`items/${key}.json: must be a list of items`);
      continue;
    }
    for (const item of items) {
      if (!item.id) errors.push(`items/${key}.json: an item has no "id"`);
      const id = `${key}/${item.id}`;
      if (refOf.has(id)) errors.push(`items/${key}.json: duplicate id "${item.id}"`);
      const ref = nextRef++;
      refOf.set(id, ref);
      itemSources.push({ ...item, collection: key, ref, _file: `items/${key}.json#${item.id}` });
    }
  }

  /** Resolve "@page/<slug>" and "@<collection>/<id>" values, recursively. */
  const resolveRefs = (value, where) => {
    if (typeof value === 'string') {
      const m = value.match(/^@([a-z0-9-]+)\/([a-z0-9][a-z0-9_-]*)$/);
      if (!m) return value;
      const [, kind, id] = m;
      if (kind === 'page') {
        if (!pageTypeOf.has(id)) {
          errors.push(`${where}: reference to unknown page "${id}"`);
          return value;
        }
        return `/v2/pages/${pageTypeOf.get(id)}/${id}/`;
      }
      const ref = refOf.get(`${kind}/${id}`);
      if (ref === undefined) {
        errors.push(`${where}: reference to unknown collection item "${kind}/${id}"`);
        return value;
      }
      return ref;
    }
    if (Array.isArray(value)) return value.map((v) => resolveRefs(v, where));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveRefs(v, where)]));
    }
    return value;
  };

  const localesOf = (src) => [[defaultLocale, src], ...Object.entries(src.locales ?? {})];

  const pages = pageSources.map((src) => ({
    slug: src.slug,
    origin_key: sampleOriginKey(slug, 'page', src.slug),
    page_type: src.page_type ?? null,
    status: src.status ?? 'published',
    published_at: src.published_at ?? defaultDate,
    versions: localesOf(src).map(([locale, v]) => {
      const merged = locale === defaultLocale ? { title: v.title, fields: v.fields ?? {}, seo: v.seo ?? {} } : mergeLocale(src, v);
      return {
        locale,
        title: merged.title,
        fields: resolveRefs(merged.fields, src._file),
        seo: merged.seo,
        is_draft: (src.status ?? 'published') !== 'published',
      };
    }),
  }));

  const collection_items = itemSources.map((src) => ({
    collection: src.collection,
    ref: src.ref,
    origin_key: sampleOriginKey(slug, 'item', `${src.collection}/${src.id}`),
    status: src.status ?? 'published',
    published_at: src.published_at ?? defaultDate,
    versions: localesOf(src).map(([locale, v]) => {
      const merged = locale === defaultLocale ? { fields: v.fields ?? {}, seo: v.seo ?? {} } : mergeLocale(src, v);
      return {
        locale,
        fields: resolveRefs(merged.fields, src._file),
        seo: merged.seo,
        is_draft: (src.status ?? 'published') !== 'published',
      };
    }),
  }));

  // --- Posts: <slug>.md plus optional <slug>.<locale>.md --------------------------
  const postsDir = path.join(contentDir, 'posts');
  const postFiles = listFiles(postsDir, '.md');
  const posts = [];
  for (const file of postFiles.filter((f) => !/\.[a-z]{2}(-[A-Z]{2})?\.md$/.test(f))) {
    const postSlug = file.replace(/\.md$/, '');
    const { meta: m, body } = parsePostFile(fs.readFileSync(path.join(postsDir, file), 'utf8'), `posts/${file}`);
    const status = m.status ?? 'published';
    const version = (locale, v, text) => ({
      locale,
      title: v.title,
      body: markdownToHtml(text),
      summary: v.summary ?? null,
      featured_image: v.featured_image ?? null,
      featured_image_alt: v.featured_image_alt ?? null,
      seo_title: v.seo?.title ?? null,
      seo_description: v.seo?.description ?? null,
      seo: v.seo ?? {},
      is_draft: status !== 'published',
    });
    const versions = [version(defaultLocale, m, body)];
    for (const tf of postFiles.filter((f) => f.startsWith(`${postSlug}.`) && f !== file)) {
      const locale = tf.slice(postSlug.length + 1, -3);
      const t = parsePostFile(fs.readFileSync(path.join(postsDir, tf), 'utf8'), `posts/${tf}`);
      versions.push(version(locale, { ...m, ...t.meta, seo: { ...(m.seo ?? {}), ...(t.meta.seo ?? {}) } }, t.body));
    }
    posts.push({
      slug: postSlug,
      origin_key: sampleOriginKey(slug, 'post', postSlug),
      status,
      published_at: m.published_at ?? defaultDate,
      author: m.author,
      categories: m.categories ?? [],
      tags: m.tags ?? [],
      versions,
    });
  }

  // --- Forms (spec 053): forms/<key>.json, published unless "status" says otherwise ---
  const forms = listFiles(path.join(contentDir, 'forms'), '.json').map((f) => {
    const src = readJson(path.join(contentDir, 'forms', f));
    const key = src.key ?? f.replace(/\.json$/, '');
    const status = src.status ?? 'published';
    return {
      key,
      name: src.name,
      description: src.description ?? null,
      status,
      definition: src.definition,
      settings: src.settings ?? {},
      published: status === 'draft' ? null : { version: 1, definition: src.definition },
    };
  });

  // --- Media --------------------------------------------------------------------
  // Credit and licence per file (spec 063), from credits.json / generated.json: imported into the media library
  const records = setRecords(slug, root);
  const media = listMediaFiles(setDir).map((file) => {
    const record = records.get(file);
    const buf = fs.readFileSync(path.join(setDir, 'media', file));
    const mime = mimeFor(file);
    const size = imageSize(buf, mime);
    const recorded = generatedEntry(setDir, file);
    // Images are measured; videos have their frame size recorded in generated.json by the generator
    const width = size.width ?? (typeof recorded?.width === 'number' ? recorded.width : null);
    const height = size.height ?? (typeof recorded?.height === 'number' ? recorded.height : null);
    return {
      ref: file,
      origin_key: sampleOriginKey(slug, 'media', file),
      filename: file,
      mime_type: mime,
      size: buf.length,
      width,
      height,
      duration: mediaDuration(setDir, file),
      metadata: mediaMetadata(setDir, file),
      ...(record && {
        credit: record.credit,
        creator: record.creator,
        creator_url: record.creator_url,
        license: record.license,
        license_url: record.license_url,
        acquire_license_page: record.acquire_license_page,
      }),
      url: mediaUrl(slug, file),
      ...(inlineMedia ? { data: buf.toString('base64') } : {}),
    };
  });

  const pkg = expandMedia(
    {
      format: 'loomwork-package',
      version: 1,
      exported_at: exportedAt ?? new Date().toISOString(),
      source: meta.source ?? { name: meta.name ?? slug, slug },
      scope: { kind: 'full' },
      page_types: schema.page_types ?? [],
      collections: schema.collections ?? [],
      authors: authors.map((a) => ({
        slug: a.slug,
        first_name: a.first_name,
        last_name: a.last_name,
        email: a.email ?? null,
        bio: a.bio ?? null,
        title: a.title ?? null,
        profile_image: a.profile_image ?? null,
        social: { linkedin: null, twitter: null, facebook: null, instagram: null, pinterest: null, ...(a.social ?? {}) },
      })),
      categories: taxonomy.categories ?? [],
      tags: taxonomy.tags ?? [],
      pages,
      posts,
      collection_items,
      media: [],
      site: meta.site ?? null,
      redirects: meta.redirects ?? [],
      forms,
    },
    slug
  );
  pkg.media = media; // media payloads are never rewritten
  return { pkg, errors };
}

/** A file's entry in generated.json, if it has one. */
function generatedEntry(setDir, file) {
  return readJson(path.join(setDir, 'media', 'generated.json'), []).find((x) => x.file === file) ?? null;
}

/** Seconds of a video or audio file, as recorded in generated.json by the generator (null for images). */
function mediaDuration(setDir, file) {
  const g = generatedEntry(setDir, file);
  return typeof g?.duration === 'number' ? g.duration : null;
}

/** Alt text and credit for a media file, from credits.json / generated.json. */
function mediaMetadata(setDir, file) {
  const credits = readJson(path.join(setDir, 'media', 'credits.json'), []);
  const generated = readJson(path.join(setDir, 'media', 'generated.json'), []);
  const c = credits.find((x) => x.file === file);
  if (c) return { alt: c.alt ?? null, credit: { creator: c.creator, license: c.license, source_url: c.source_url } };
  const g = generated.find((x) => x.file === file);
  if (g) return { alt: g.alt ?? null, credit: { creator: 'Loomwork', license: 'CC0-1.0', generated: true } };
  return null;
}

/** Credits coverage: every photo has a credit; every other file is listed as generated. */
export function checkCredits(slug, root = SAMPLES_DIR) {
  const setDir = path.join(root, slug);
  const errors = [];
  const credits = readJson(path.join(setDir, 'media', 'credits.json'), []);
  const generated = readJson(path.join(setDir, 'media', 'generated.json'), []);
  const credited = new Map(credits.map((c) => [c.file, c]));
  const gen = new Set(generated.map((g) => g.file));
  for (const file of listMediaFiles(setDir)) {
    const c = credited.get(file);
    if (c) {
      for (const k of ['source_url', 'creator', 'license']) if (!c[k]) errors.push(`${slug}/media/${file}: credit is missing "${k}"`);
      if (c.license && !['cc0', 'pdm', 'CC0-1.0', 'public-domain'].includes(c.license)) {
        errors.push(`${slug}/media/${file}: license "${c.license}" is not CC0 or public domain`);
      }
    } else if (!gen.has(file)) {
      errors.push(`${slug}/media/${file}: not in credits.json or generated.json`);
    }
  }
  for (const c of credits) if (!fs.existsSync(path.join(setDir, 'media', c.file))) errors.push(`${slug}/media/credits.json: lists missing file ${c.file}`);
  const creditsMd = path.join(setDir, 'media', 'CREDITS.md');
  if (credits.length && !fs.existsSync(creditsMd)) errors.push(`${slug}/media/CREDITS.md is missing`);
  else if (credits.length) {
    const md = fs.readFileSync(creditsMd, 'utf8');
    for (const c of credits) if (!md.includes(c.file)) errors.push(`${slug}/media/CREDITS.md does not list ${c.file}`);
  }
  return errors;
}

/** Total size in bytes of a set's media files. */
export function mediaBytes(slug, root = SAMPLES_DIR) {
  const dir = path.join(root, slug, 'media');
  return listMediaFiles(path.join(root, slug)).reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
}
