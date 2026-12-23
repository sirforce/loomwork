/**
 * Validate a built sample package: structure, references, field schemas, media
 * and SEO (spec 039). Returns a list of error strings; empty means valid.
 */
import { MEDIA_BASE } from './pack.mjs';

export const FIELD_TYPES = ['short_text', 'long_text', 'wysiwyg', 'number', 'date', 'dropdown', 'boolean', 'media', 'reference', 'component', 'component_picker', 'repeater'];
const NESTED_TYPES = ['component', 'component_picker', 'repeater'];
const KEY_RE = /^[a-z][a-z0-9_]*$/;
const KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const TYPE_SEO_KEYS = ['url_pattern', 'title_template', 'schema_type', 'json_ld_map', 'og_type', 'sitemap'];

/** Limits from CLAUDE.md (hard) and the spec 039 SEO audit (titles 60, descriptions 160). */
export const LIMITS = { title: 255, description: 500, seoTitle: 60, seoDescription: 160, shortText: 255 };

const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;

/**
 * `fictional: false` is for a real site's content (loomwork-site, Loomwork's own website): its base URL is a real
 * https URL rather than a reserved `.example` domain, and its forms carry no demo notice.
 */
export function validatePackage(pkg, { fictional = true } = {}) {
  const errors = [];
  const err = (msg) => errors.push(msg);

  if (pkg.format !== 'loomwork-package') err(`format must be "loomwork-package"`);
  if (pkg.version !== 1) err(`version must be 1`);
  for (const k of ['page_types', 'collections', 'authors', 'categories', 'tags', 'pages', 'posts', 'collection_items', 'media']) {
    if (!Array.isArray(pkg[k])) err(`"${k}" must be a list`);
  }
  if (errors.length) return errors;

  // --- Media ----------------------------------------------------------------------
  const mediaUrls = new Set();
  const seenRefs = new Set();
  for (const m of pkg.media) {
    if (seenRefs.has(m.ref)) err(`media: duplicate ref ${m.ref}`);
    seenRefs.add(m.ref);
    if (mediaUrls.has(m.url)) err(`media: duplicate url ${m.url}`);
    mediaUrls.add(m.url);
    if (!m.mime_type) err(`media ${m.ref}: unknown type`);
    if (m.data !== undefined && Buffer.from(m.data, 'base64').length !== m.size) err(`media ${m.ref}: size does not match data`);
  }
  const isMedia = (v) => typeof v === 'string' && mediaUrls.has(v);

  // --- Origin keys (spec 078) -------------------------------------------------------
  // Media has a placeholder address and some collections have no `slug` field: without a key, every further
  // import of the set would add them again. The importer's rule for a key is /^[A-Za-z0-9_-]{8,64}$/.
  for (const [kind, label, name] of [
    ['media', 'media', (e) => e.ref],
    ['pages', 'page', (e) => e.slug],
    ['posts', 'post', (e) => e.slug],
    ['collection_items', 'collection item', (e) => `${e.collection} #${e.ref}`],
  ]) {
    const seenKeys = new Set();
    for (const e of pkg[kind]) {
      if (typeof e.origin_key !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(e.origin_key)) err(`${label} ${name(e)}: needs an origin_key (8 to 64 letters, digits, - or _)`);
      else if (seenKeys.has(e.origin_key)) err(`${label} ${name(e)}: duplicate origin_key`);
      seenKeys.add(e.origin_key);
    }
  }

  // Every placeholder media URL anywhere in content must exist in media
  const { media: _media, ...content } = pkg;
  const urlRe = new RegExp(`${MEDIA_BASE.replace(/[.]/g, '\\.')}/[^"'\\s)<>\\\\]+`, 'g');
  for (const url of new Set(JSON.stringify(content).match(urlRe) ?? [])) {
    if (!mediaUrls.has(url)) err(`content references media that is not in the package: ${url}`);
  }
  for (const m of JSON.stringify(content).match(/\bmedia:[A-Za-z0-9._-]+/g) ?? []) err(`unexpanded media token ${m}`);
  // Every file in the package is used (the logo files are for people, not content)
  const contentJson = JSON.stringify(content);
  for (const m of pkg.media) {
    if (!['logo.svg', 'mark.svg'].includes(m.ref) && !contentJson.includes(m.url)) err(`media ${m.ref} is not used by any content`);
  }

  // --- Schemas --------------------------------------------------------------------
  const pageTypes = new Map();
  const collections = new Map();
  const checkFields = (fields, where, { inCollection = false, components = {} } = {}) => {
    if (!Array.isArray(fields)) return err(`${where}: "fields" must be a list`);
    const keys = new Set();
    for (const f of fields) {
      const at = `${where} field "${f.key}"`;
      for (const k of ['name', 'key', 'type']) if (!f[k]) err(`${at}: missing "${k}"`);
      if (f.key && !KEY_RE.test(f.key)) err(`${at}: key must match ${KEY_RE}`);
      if (keys.has(f.key)) err(`${at}: duplicate key`);
      keys.add(f.key);
      if (!FIELD_TYPES.includes(f.type)) err(`${at}: unknown type "${f.type}"`);
      // Collections can have repeaters (a product's variants, spec 057), not components
      if (inCollection && f.type !== 'repeater' && NESTED_TYPES.includes(f.type)) err(`${at}: collections can't have ${f.type} fields`);
      if (f.type === 'dropdown' && (!Array.isArray(f.options) || !f.options.length || f.options.some((o) => typeof o !== 'string'))) {
        err(`${at}: dropdown needs "options" (a list of strings)`);
      }
      if (f.type === 'reference') {
        if (!['page', 'collection'].includes(f.reference_type)) err(`${at}: reference_type must be "page" or "collection"`);
        if (f.reference_type === 'collection' && !f.collection_key) err(`${at}: collection reference needs collection_key`);
        if (f.reference_type === 'page' && !f.page_type) err(`${at}: page reference needs page_type`);
      }
      if (f.type === 'component' && !components[f.key]) err(`${at}: no schema.components["${f.key}"]`);
      if (f.type === 'component_picker') {
        if (!Array.isArray(f.components) || !f.components.length) err(`${at}: component_picker needs "components"`);
        for (const c of f.components ?? []) if (!components[c]) err(`${at}: no schema.components["${c}"]`);
      }
      if (f.type === 'repeater') checkFields(f.fields, `${at} (repeater)`, { inCollection, components });
    }
  };
  const checkTypeSeo = (seo, where, fieldKeys) => {
    if (!seo || typeof seo !== 'object') return err(`${where}: schema.seo is missing`);
    for (const k of TYPE_SEO_KEYS) if (seo[k] === undefined) err(`${where}: schema.seo.${k} is missing`);
    if (seo.url_pattern && !seo.url_pattern.startsWith('/')) err(`${where}: url_pattern must start with /`);
    const fieldRef = (v) => {
      const m = typeof v === 'string' && v.match(/^fields\.([a-z][a-z0-9_]*)/);
      if (m && !fieldKeys.has(m[1])) err(`${where}: "${v}" is not a field of this type`);
    };
    for (const v of Object.values(seo.json_ld_map ?? {})) fieldRef(v);
    fieldRef(seo.description_field);
    fieldRef(seo.image_field);
    for (const m of (seo.url_pattern ?? '').matchAll(/\{fields\.([a-z0-9_]+)\}/g)) fieldRef(`fields.${m[1]}`);
  };

  for (const t of pkg.page_types) {
    const where = `page type "${t.slug}"`;
    if (!KEBAB_RE.test(t.slug ?? '')) err(`${where}: slug must be kebab-case`);
    if (pageTypes.has(t.slug)) err(`${where}: duplicate slug`);
    if (!t.name) err(`${where}: missing name`);
    pageTypes.set(t.slug, t.schema);
    for (const [name, c] of Object.entries(t.schema?.components ?? {})) checkFields(c.fields, `${where} component "${name}"`, { components: t.schema.components });
    checkFields(t.schema?.fields, where, { components: t.schema?.components ?? {} });
    checkTypeSeo(t.schema?.seo, where, new Set((t.schema?.fields ?? []).map((f) => f.key)));
  }
  for (const c of pkg.collections) {
    const where = `collection "${c.key}"`;
    if (!KEBAB_RE.test(c.key ?? '')) err(`${where}: key must be kebab-case`);
    if (collections.has(c.key)) err(`${where}: duplicate key`);
    if (!c.name) err(`${where}: missing name`);
    collections.set(c.key, c.schema);
    checkFields(c.schema?.fields, where, { inCollection: true });
    checkTypeSeo(c.schema?.seo, where, new Set((c.schema?.fields ?? []).map((f) => f.key)));
  }
  const allFields = (schema) => [...(schema?.fields ?? []), ...Object.values(schema?.components ?? {}).flatMap((c) => c.fields ?? [])];
  for (const [slug, schema] of [...pageTypes, ...collections]) {
    for (const f of allFields(schema)) {
      if (f.reference_type === 'collection' && f.collection_key && !collections.has(f.collection_key)) err(`"${slug}" field "${f.key}": unknown collection "${f.collection_key}"`);
      if (f.reference_type === 'page' && f.page_type && f.page_type !== '*' && !pageTypes.has(f.page_type)) err(`"${slug}" field "${f.key}": unknown page type "${f.page_type}"`);
    }
  }

  // --- Taxonomy and authors ---------------------------------------------------------
  const uniqueSlugs = (list, what) => {
    const s = new Set();
    for (const x of list) {
      if (!x.slug || !KEBAB_RE.test(x.slug)) err(`${what} "${x.slug}": slug must be kebab-case`);
      if (s.has(x.slug)) err(`${what} "${x.slug}": duplicate slug`);
      if (!x.name && what !== 'author') err(`${what} "${x.slug}": missing name`);
      s.add(x.slug);
    }
    return s;
  };
  const categories = uniqueSlugs(pkg.categories, 'category');
  const tags = uniqueSlugs(pkg.tags, 'tag');
  const authors = uniqueSlugs(pkg.authors, 'author');
  for (const a of pkg.authors) {
    if (!a.first_name || !a.last_name) err(`author "${a.slug}": needs first_name and last_name`);
    if (a.profile_image && !isMedia(a.profile_image)) err(`author "${a.slug}": profile_image is not package media`);
  }

  // --- Items: refs per collection ---------------------------------------------------
  const itemRefs = new Map([...collections.keys()].map((k) => [k, new Set()]));
  for (const item of pkg.collection_items) {
    const refs = itemRefs.get(item.collection);
    if (!refs) continue;
    if (refs.has(item.ref)) err(`collection item ${item.collection}/${item.ref}: duplicate ref`);
    refs.add(item.ref);
  }
  const pageSlugs = new Map(pkg.pages.map((p) => [p.slug, p.page_type ?? '*']));

  // --- Field values -----------------------------------------------------------------
  const checkValue = (f, v, at, components) => {
    if (v === null || v === undefined || v === '') return;
    const many = f.multiple || (f.type === 'media' && Array.isArray(v));
    if (f.multiple && !Array.isArray(v) && !NESTED_TYPES.includes(f.type)) return err(`${at}: "multiple" field needs a list`);
    if (many && f.type !== 'component_picker' && f.type !== 'repeater') {
      for (const x of v) checkValue({ ...f, multiple: false }, x, at, components);
      return;
    }
    switch (f.type) {
      case 'short_text':
        if (typeof v !== 'string') err(`${at}: must be a string`);
        else if (v.length > LIMITS.shortText) err(`${at}: longer than ${LIMITS.shortText} characters`);
        break;
      case 'long_text':
      case 'wysiwyg':
        if (typeof v !== 'string') err(`${at}: must be a string`);
        else if (v.length > 100_000) err(`${at}: longer than 100,000 characters`);
        break;
      case 'number':
        if (typeof v !== 'number' || Number.isNaN(v)) err(`${at}: must be a number`);
        break;
      case 'boolean':
        if (typeof v !== 'boolean') err(`${at}: must be true or false`);
        break;
      case 'date':
        if (typeof v !== 'string' || !DATE_RE.test(v)) err(`${at}: must be an ISO date`);
        break;
      case 'dropdown':
        if (!f.options?.includes(v)) err(`${at}: "${v}" is not one of ${JSON.stringify(f.options)}`);
        break;
      case 'media':
        if (!isMedia(v)) err(`${at}: "${v}" is not package media`);
        break;
      case 'reference':
        if (f.reference_type === 'collection') {
          if (typeof v !== 'number' || !itemRefs.get(f.collection_key)?.has(v)) err(`${at}: ${JSON.stringify(v)} is not an item of "${f.collection_key}"`);
        } else {
          const m = typeof v === 'string' && v.match(/^\/v2\/pages\/([^/]+)\/([^/]+)\/$/);
          if (!m || pageSlugs.get(m[2]) !== m[1]) err(`${at}: ${JSON.stringify(v)} is not a page reference`);
          else if (f.page_type && f.page_type !== '*' && m[1] !== f.page_type) err(`${at}: page "${m[2]}" is not a ${f.page_type}`);
        }
        break;
      case 'component':
        checkFieldValues(v, components[f.key]?.fields ?? [], at, components);
        break;
      case 'component_picker':
        if (!Array.isArray(v)) return err(`${at}: must be a list of components`);
        v.forEach((c, i) => {
          if (!f.components?.includes(c?.type)) return err(`${at}[${i}]: component type "${c?.type}" not allowed`);
          checkFieldValues(c.fields ?? {}, components[c.type]?.fields ?? [], `${at}[${i}] (${c.type})`, components);
        });
        break;
      case 'repeater':
        if (!Array.isArray(v)) return err(`${at}: must be a list`);
        v.forEach((row, i) => checkFieldValues(row, f.fields ?? [], `${at}[${i}]`, components));
        break;
      default:
        break;
    }
  };
  const checkFieldValues = (values, defs, where, components = {}) => {
    if (!values || typeof values !== 'object' || Array.isArray(values)) return err(`${where}: fields must be an object`);
    const byKey = new Map(defs.map((f) => [f.key, f]));
    for (const k of Object.keys(values)) if (!byKey.has(k)) err(`${where}: "${k}" is not a field of the schema`);
    for (const f of defs) {
      const v = values[f.key];
      if (f.required && (v === undefined || v === null || v === '')) err(`${where}: required field "${f.key}" is empty`);
      checkValue(f, v, `${where}.${f.key}`, components);
    }
  };

  // --- SEO ------------------------------------------------------------------------
  const checkSeo = (seo, where) => {
    if (!seo || typeof seo !== 'object') return err(`${where}: seo is missing`);
    for (const k of ['title', 'description', 'og_image', 'og_image_alt', 'schema_type']) if (!seo[k]) err(`${where}: seo.${k} is missing`);
    if (seo.title?.length > LIMITS.seoTitle) err(`${where}: seo.title is ${seo.title.length} characters (max ${LIMITS.seoTitle})`);
    if (seo.description?.length > LIMITS.seoDescription) err(`${where}: seo.description is ${seo.description.length} characters (max ${LIMITS.seoDescription})`);
    if (seo.description && seo.description.length < 50) err(`${where}: seo.description is under 50 characters`);
    if (seo.og_image && !isMedia(seo.og_image)) err(`${where}: seo.og_image is not package media`);
    if (seo.answer !== undefined && seo.answer !== null) {
      const n = words(seo.answer);
      if (n < 25 || n > 80) err(`${where}: seo.answer has ${n} words (aim for 40-60)`);
    }
    if (seo.faq !== undefined) {
      if (!Array.isArray(seo.faq) || !seo.faq.length || seo.faq.length > 50) err(`${where}: seo.faq must be a list of 1-50 entries`);
      else seo.faq.forEach((q, i) => { if (!q.question || !q.answer) err(`${where}: seo.faq[${i}] needs question and answer`); });
    }
    if (seo.howto !== undefined) {
      const h = seo.howto;
      if (!h?.name || !Array.isArray(h.steps) || !h.steps.length) err(`${where}: seo.howto needs name and steps`);
      else h.steps.forEach((s, i) => {
        if (!s.name || !s.text) err(`${where}: seo.howto.steps[${i}] needs name and text`);
        if (s.image && !isMedia(s.image)) err(`${where}: seo.howto.steps[${i}].image is not package media`);
      });
      if (h?.total_time && !/^P(?=\d|T\d)(\d+D)?(T(\d+H)?(\d+M)?(\d+S)?)?$/.test(h.total_time)) err(`${where}: seo.howto.total_time must be an ISO 8601 duration`);
    }
    if (seo.twitter_card && !['summary', 'summary_large_image'].includes(seo.twitter_card)) err(`${where}: bad twitter_card`);
  };
  const checkVersions = (versions, where) => {
    if (!Array.isArray(versions) || !versions.length) return err(`${where}: needs at least one version`);
    const seen = new Set();
    for (const v of versions) {
      const key = `${v.locale}:${v.is_draft}`;
      if (seen.has(key)) err(`${where}: duplicate ${v.locale} version`);
      seen.add(key);
      if (!v.locale) err(`${where}: version without locale`);
      if (typeof v.is_draft !== 'boolean') err(`${where}: is_draft must be a boolean`);
    }
  };
  const locales = new Set([pkg.site?.default_locale ?? 'en', ...(pkg.site?.locales ?? [])]);
  const checkLocale = (v, where) => { if (!locales.has(v.locale)) err(`${where}: locale "${v.locale}" is not in site.locales`); };

  // --- Pages ----------------------------------------------------------------------
  const seenPages = new Set();
  for (const p of pkg.pages) {
    const where = `page "${p.slug}"`;
    if (!KEBAB_RE.test(p.slug ?? '')) err(`${where}: slug must be kebab-case`);
    if (seenPages.has(p.slug)) err(`${where}: duplicate slug`);
    seenPages.add(p.slug);
    if (p.page_type && !pageTypes.has(p.page_type)) err(`${where}: unknown page type "${p.page_type}"`);
    checkVersions(p.versions, where);
    const schema = pageTypes.get(p.page_type);
    for (const v of p.versions ?? []) {
      const at = `${where} [${v.locale}]`;
      checkLocale(v, at);
      if (!v.title) err(`${at}: missing title`);
      if (v.title?.length > LIMITS.title) err(`${at}: title longer than ${LIMITS.title}`);
      if (schema) checkFieldValues(v.fields, schema.fields ?? [], at, schema.components ?? {});
      checkSeo(v.seo, at);
    }
  }

  // --- Posts ----------------------------------------------------------------------
  const seenPosts = new Set();
  for (const p of pkg.posts) {
    const where = `post "${p.slug}"`;
    if (!KEBAB_RE.test(p.slug ?? '')) err(`${where}: slug must be kebab-case`);
    if (seenPosts.has(p.slug)) err(`${where}: duplicate slug`);
    seenPosts.add(p.slug);
    if (!authors.has(p.author)) err(`${where}: unknown author "${p.author}"`);
    for (const c of p.categories) if (!categories.has(c)) err(`${where}: unknown category "${c}"`);
    for (const t of p.tags) if (!tags.has(t)) err(`${where}: unknown tag "${t}"`);
    if (!p.categories.length) err(`${where}: needs a category`);
    if (!DATE_RE.test(p.published_at ?? '')) err(`${where}: published_at must be an ISO date`);
    checkVersions(p.versions, where);
    for (const v of p.versions ?? []) {
      const at = `${where} [${v.locale}]`;
      checkLocale(v, at);
      if (!v.title) err(`${at}: missing title`);
      if (v.title?.length > LIMITS.title) err(`${at}: title longer than ${LIMITS.title}`);
      if (!v.body || v.body.length < 200) err(`${at}: body is missing or very short`);
      if (v.summary && v.summary.length > LIMITS.description) err(`${at}: summary longer than ${LIMITS.description}`);
      if (!v.summary) err(`${at}: missing summary`);
      if (!isMedia(v.featured_image)) err(`${at}: featured_image is not package media`);
      if (!v.featured_image_alt) err(`${at}: missing featured_image_alt`);
      checkSeo(v.seo, at);
    }
  }

  // --- Collection items -------------------------------------------------------------
  for (const item of pkg.collection_items) {
    const where = `collection item ${item.collection}/${item.ref}`;
    const schema = collections.get(item.collection);
    if (!schema) {
      err(`${where}: unknown collection "${item.collection}"`);
      continue;
    }
    checkVersions(item.versions, where);
    for (const v of item.versions ?? []) {
      const at = `${where} [${v.locale}]`;
      checkLocale(v, at);
      checkFieldValues(v.fields, schema.fields ?? [], at);
      checkSeo(v.seo, at);
    }
  }
  // Slug-like fields unique within a collection
  for (const [key, schema] of collections) {
    if (!(schema.fields ?? []).some((f) => f.key === 'slug')) continue;
    const seen = new Set();
    for (const item of pkg.collection_items.filter((i) => i.collection === key)) {
      const s = item.versions[0]?.fields?.slug;
      if (s && seen.has(s)) err(`collection "${key}": duplicate slug "${s}"`);
      if (s && !KEBAB_RE.test(s)) err(`collection "${key}": slug "${s}" must be kebab-case`);
      seen.add(s);
    }
  }

  // --- Site and redirects -----------------------------------------------------------
  const site = pkg.site;
  if (!site) err('site settings are missing');
  else {
    for (const k of ['name', 'base_url', 'default_locale', 'default_og_image', 'organization', 'ai_crawlers', 'llms']) if (!site[k]) err(`site.${k} is missing`);
    if (fictional && site.base_url && !/^https:\/\/[a-z0-9.-]+\.example$/.test(site.base_url)) err(`site.base_url must be an https://….example domain`);
    if (!fictional && site.base_url && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(site.base_url)) err(`site.base_url must be an https:// URL`);
    if (site.default_og_image && !isMedia(site.default_og_image)) err(`site.default_og_image is not package media`);
    if (site.organization) {
      if (!site.organization.name || !site.organization.type) err(`site.organization needs name and type`);
      if (!isMedia(site.organization.logo)) err(`site.organization.logo is not package media`);
      if (!Array.isArray(site.organization.same_as)) err(`site.organization.same_as must be a list`);
    }
    if (site.llms && !site.llms.summary) err(`site.llms.summary is missing`);
    if (site.banners !== undefined && site.banners !== null) for (const e of checkBanners(site.banners)) err(e);
    if (site.social !== undefined && site.social !== null) for (const e of checkSocial(site.social, { fictional })) err(e);
    if (site.sharing !== undefined && site.sharing !== null) for (const e of checkSharing(site.sharing)) err(e);
  }
  if (!Array.isArray(pkg.redirects)) err('redirects must be a list');
  else {
    const froms = new Set();
    for (const r of pkg.redirects) {
      if (!r.from?.startsWith('/') || !(r.status === 410 || r.to?.startsWith('/') || /^https?:\/\//.test(r.to ?? ''))) err(`redirect ${JSON.stringify(r)}: needs from and to paths`);
      if (![301, 302, 307, 308, 410].includes(r.status)) err(`redirect ${r.from}: bad status ${r.status}`);
      if (froms.has(r.from)) err(`redirect ${r.from}: duplicate`);
      froms.add(r.from);
    }
  }

  // --- Forms (spec 053): structure only; the API tests validate them with the form engine ---
  if (!Array.isArray(pkg.forms)) err('forms must be a list');
  else {
    const keys = new Set();
    for (const f of pkg.forms) {
      if (!/^[a-z0-9-]{1,40}$/.test(f.key ?? '')) err(`form "${f.key}": key must be 1-40 lowercase letters, digits or dashes`);
      if (keys.has(f.key)) err(`form "${f.key}": duplicate key`);
      keys.add(f.key);
      if (!f.name) err(`form "${f.key}": name is missing`);
      if (!['draft', 'published', 'closed'].includes(f.status)) err(`form "${f.key}": bad status ${f.status}`);
      const fields = f.definition?.fields;
      if (!Array.isArray(fields) || fields.length === 0) err(`form "${f.key}": definition.fields must be a non-empty list`);
      else {
        const fk = new Set();
        for (const field of fields) {
          if (!/^[a-z][a-z0-9_]{0,39}$/.test(field.key ?? '')) err(`form "${f.key}": bad field key "${field.key}"`);
          if (fk.has(field.key)) err(`form "${f.key}": duplicate field "${field.key}"`);
          fk.add(field.key);
        }
        if (fictional && !fields.some((x) => x.type === 'statement' && /demo/i.test(x.text ?? ''))) err(`form "${f.key}": needs a demo notice (a statement saying the business is fictional)`);
      }
    }
    if (!keys.has('contact')) err('every set needs a "contact" form');
  }

  return errors;
}

/** Counts for reports. */
export function packCounts(pkg) {
  return {
    page_types: pkg.page_types.length,
    collections: pkg.collections.length,
    authors: pkg.authors.length,
    categories: pkg.categories.length,
    tags: pkg.tags.length,
    pages: pkg.pages.length,
    posts: pkg.posts.length,
    collection_items: pkg.collection_items.length,
    media: pkg.media.length,
    redirects: pkg.redirects?.length ?? 0,
    forms: pkg.forms?.length ?? 0,
  };
}

/**
 * The core schema (templates/core-schema.json) is shared by every set so starter kits
 * can render home, landing, contact and FAQ pages generically. A set may add to it
 * but must keep every core field and component field with the same key and type.
 */
export function checkCoreSchema(pkg, core) {
  const errors = [];
  const sameFields = (have, want, where) => {
    for (const w of want) {
      const h = (have ?? []).find((x) => x.key === w.key);
      if (!h) errors.push(`${where}: core field "${w.key}" is missing`);
      else if (h.type !== w.type) errors.push(`${where}: core field "${w.key}" must be ${w.type}, not ${h.type}`);
      else if (w.type === 'repeater') sameFields(h.fields, w.fields, `${where}.${w.key}`);
      else if (w.type === 'component_picker') {
        for (const c of w.components) if (!h.components?.includes(c)) errors.push(`${where}: "${w.key}" must allow core component "${c}"`);
      } else if (w.type === 'reference' && (h.collection_key !== w.collection_key || h.reference_type !== w.reference_type)) {
        errors.push(`${where}: core reference "${w.key}" must point at ${w.reference_type} "${w.collection_key ?? w.page_type}"`);
      } else if (!!h.multiple !== !!w.multiple) errors.push(`${where}: core field "${w.key}" must ${w.multiple ? '' : 'not '}be multiple`);
    }
  };
  for (const t of core.page_types) {
    const have = pkg.page_types.find((x) => x.slug === t.slug);
    if (!have) {
      errors.push(`core page type "${t.slug}" is missing`);
      continue;
    }
    sameFields(have.schema?.fields, t.schema.fields, `page type "${t.slug}"`);
    for (const [name, c] of Object.entries(t.schema.components ?? {})) {
      const hc = have.schema?.components?.[name];
      if (!hc) errors.push(`page type "${t.slug}": core component "${name}" is missing`);
      else sameFields(hc.fields, c.fields, `page type "${t.slug}" component "${name}"`);
    }
  }
  for (const c of core.collections) {
    const have = pkg.collections.find((x) => x.key === c.key);
    if (!have) errors.push(`core collection "${c.key}" is missing`);
    else sameFields(have.schema?.fields, c.schema.fields, `collection "${c.key}"`);
  }
  return errors;
}

/**
 * Sets that sell (spec 057) have the Commerce catalog collections (templates/commerce-schema.json). An existing shop
 * collection may keep its own `name` / `image` fields in place of `title` / `images`, but every other catalog field,
 * and every variant field, must be there with the same type.
 */
export function checkCommerceSchema(pkg, template) {
  const errors = [];
  const aliases = { title: ['name'], images: ['image'], image_alt: ['image_alt', 'image'] };
  for (const t of template.collections) {
    const have = pkg.collections.find((c) => c.key === t.key);
    if (!have) {
      errors.push(`commerce collection "${t.key}" is missing`);
      continue;
    }
    const fields = have.schema?.fields ?? [];
    for (const w of t.schema.fields) {
      const h = fields.find((f) => f.key === w.key);
      if (!h) {
        if (!(aliases[w.key] ?? []).some((a) => fields.some((f) => f.key === a))) errors.push(`collection "${t.key}": catalog field "${w.key}" is missing`);
        continue;
      }
      if (h.type !== w.type) errors.push(`collection "${t.key}": catalog field "${w.key}" must be ${w.type}, not ${h.type}`);
      if (w.type === 'repeater') {
        for (const sw of w.fields) {
          const sh = (h.fields ?? []).find((f) => f.key === sw.key);
          if (!sh) errors.push(`collection "${t.key}": variant field "${sw.key}" is missing`);
          else if (sh.type !== sw.type) errors.push(`collection "${t.key}": variant field "${sw.key}" must be ${sw.type}`);
        }
      }
    }
  }
  // Every SKU is unique and every price is integer minor units with an ISO currency
  const skus = new Set();
  for (const item of pkg.collection_items.filter((i) => i.collection === 'products')) {
    for (const v of item.versions ?? []) {
      for (const variant of v.fields?.variants ?? []) {
        const where = `product ${item.ref} [${v.locale}] variant ${variant.sku}`;
        if (v.locale === (pkg.site?.default_locale ?? 'en')) {
          if (skus.has(variant.sku)) errors.push(`${where}: duplicate SKU`);
          skus.add(variant.sku);
        }
        if (!Number.isInteger(variant.price) || variant.price < 0) errors.push(`${where}: price must be integer minor units`);
        if (variant.compare_at_price != null && !Number.isInteger(variant.compare_at_price)) errors.push(`${where}: compare_at_price must be integer minor units`);
        if (!/^[A-Z]{3}$/.test(variant.currency ?? '')) errors.push(`${where}: currency must be ISO 4217`);
        if (variant.stock != null && !(Number.isInteger(variant.stock) && variant.stock >= 0)) errors.push(`${where}: stock must be a whole number or null`);
      }
    }
  }
  return errors;
}

// --- Notification banners (spec 061): the API's rules (seo.schemas.ts) --------------------------------------

const BANNER_URL = /^(\/(?!\/)|https:\/\/)[^\s]*$/;
const BANNER_PATH = /^\/[^\s*]*(\/\*)?$/;
const BANNER_KEYS = new Set(['id', 'message', 'title', 'link', 'tone', 'starts_at', 'ends_at', 'timezone', 'scope', 'paths', 'exclude_paths', 'dismissible', 'collapsible', 'locales', 'translations', 'updated_at']);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function checkBannerText(where, b, required) {
  const out = [];
  if (required || b.message !== undefined) {
    if (typeof b.message !== 'string' || !b.message.trim() || b.message.length > 300) out.push(`${where}: message is required, at most 300 characters`);
    else for (const m of b.message.matchAll(/\]\(([^)]*)\)/g)) if (!BANNER_URL.test(m[1])) out.push(`${where}: link "${m[1]}" must be a site path or an https URL`);
  }
  if (b.title != null && (typeof b.title !== 'string' || b.title.length > 80)) out.push(`${where}: title must be text, at most 80 characters`);
  if (b.link != null && (typeof b.link?.label !== 'string' || !b.link.label.trim() || !BANNER_URL.test(b.link?.url ?? ''))) out.push(`${where}: link needs a label and a site path or https URL`);
  return out;
}

/** Errors in `site.banners`, as the API would reject them. */
export function checkBanners(banners) {
  if (!Array.isArray(banners)) return ['site.banners must be a list'];
  const out = [];
  if (banners.length > 10) out.push('site.banners: at most 10 banners');
  const ids = new Set();
  banners.forEach((b, i) => {
    const where = `site.banners[${i}]${b?.id ? ` "${b.id}"` : ''}`;
    if (!b || typeof b !== 'object') return out.push(`${where}: must be an object`);
    for (const k of Object.keys(b)) if (!BANNER_KEYS.has(k)) out.push(`${where}: unknown key "${k}"`);
    if (!/^[a-z0-9-]{1,64}$/.test(b.id ?? '')) out.push(`${where}: id must be 1-64 lowercase letters, digits or dashes`);
    if (ids.has(b.id)) out.push(`${where}: duplicate id`);
    ids.add(b.id);
    out.push(...checkBannerText(where, b, true));
    if (b.tone !== undefined && !['info', 'success', 'warning', 'critical'].includes(b.tone)) out.push(`${where}: unknown tone "${b.tone}"`);
    for (const k of ['starts_at', 'ends_at']) if (b[k] != null && !ISO.test(b[k])) out.push(`${where}: ${k} must be an ISO 8601 date-time with a zone`);
    if (b.starts_at && b.ends_at && Date.parse(b.ends_at) <= Date.parse(b.starts_at)) out.push(`${where}: ends_at must be after starts_at`);
    if (b.timezone != null) {
      try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); } catch { out.push(`${where}: unknown time zone "${b.timezone}"`); }
    }
    if (b.scope !== undefined && !['site', 'pages'].includes(b.scope)) out.push(`${where}: scope must be "site" or "pages"`);
    for (const k of ['paths', 'exclude_paths']) {
      if (b[k] === undefined) continue;
      if (!Array.isArray(b[k]) || b[k].length > 50) out.push(`${where}: ${k} must be a list of at most 50 paths`);
      else for (const p of b[k]) if (typeof p !== 'string' || p.length > 255 || !BANNER_PATH.test(p)) out.push(`${where}: ${k} "${p}" must be a path, optionally ending in /*`);
    }
    if (b.scope === 'pages' && !(Array.isArray(b.paths) && b.paths.length)) out.push(`${where}: a page banner needs at least one path`);
    for (const k of ['dismissible', 'collapsible']) if (b[k] !== undefined && typeof b[k] !== 'boolean') out.push(`${where}: ${k} must be true or false`);
    if (b.translations != null) for (const [loc, t] of Object.entries(b.translations)) out.push(...checkBannerText(`${where} (${loc})`, t ?? {}, false));
  });
  return out;
}

// --- Social links and sharing (spec 062): the API's rules (seo.schemas.ts, social.ts) -----------------------

export const SOCIAL_NETWORKS = ['instagram', 'facebook', 'x', 'threads', 'bluesky', 'mastodon', 'linkedin', 'youtube', 'tiktok', 'pinterest', 'github', 'spotify', 'soundcloud', 'mixcloud', 'twitch', 'discord', 'whatsapp', 'email', 'rss', 'other'];
const SHARE_NETWORKS = ['x', 'linkedin', 'facebook', 'bluesky', 'threads', 'whatsapp', 'reddit', 'email'];
const SHARE_KINDS = ['posts', 'pages', 'items', 'products'];
const SOCIAL_KEYS = new Set(['network', 'url', 'label', 'handle']);

/**
 * Errors in `site.social`, as the API would reject them. Fictional packs (the demos) may only use reserved
 * `.example` hosts and addresses, so no sample ever points at someone's real account.
 */
export function checkSocial(social, { fictional = true } = {}) {
  if (!Array.isArray(social)) return ['site.social must be a list'];
  const out = [];
  if (social.length > 12) out.push('site.social: at most 12 profiles');
  social.forEach((p, i) => {
    const where = `site.social[${i}]${p?.network ? ` (${p.network})` : ''}`;
    if (!p || typeof p !== 'object') return out.push(`${where}: must be an object`);
    for (const k of Object.keys(p)) if (!SOCIAL_KEYS.has(k)) out.push(`${where}: unknown key "${k}"`);
    if (!SOCIAL_NETWORKS.includes(p.network)) out.push(`${where}: unknown network "${p.network}"`);
    const url = typeof p.url === 'string' ? p.url : '';
    let host = null;
    if (p.network === 'email') {
      if (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(url)) out.push(`${where}: an email link must be mailto: followed by an address`);
      else host = url.split('@')[1].toLowerCase();
    } else if (!/^https:\/\/[^\s]+$/i.test(url)) out.push(`${where}: must be an https URL`);
    else host = new URL(url).hostname.toLowerCase();
    if (fictional && host && !/\.example$/.test(host)) out.push(`${where}: "${url}" must use a reserved .example host (no real accounts in samples)`);
    for (const k of ['label', 'handle']) if (p[k] != null && (typeof p[k] !== 'string' || p[k].length > (k === 'label' ? 80 : 100))) out.push(`${where}: ${k} must be short text`);
  });
  return out;
}

/** Errors in `site.sharing`, as the API would reject them. */
export function checkSharing(sharing) {
  if (!sharing || typeof sharing !== 'object' || Array.isArray(sharing)) return ['site.sharing must be an object'];
  const out = [];
  for (const k of Object.keys(sharing)) if (!['networks', 'enabled_on', 'via'].includes(k)) out.push(`site.sharing: unknown key "${k}"`);
  const list = (key, allowed, noun) => {
    const v = sharing[key];
    if (v === undefined || v === null) return;
    if (!Array.isArray(v)) return out.push(`site.sharing.${key} must be a list`);
    if (new Set(v).size !== v.length) out.push(`site.sharing.${key}: duplicate values`);
    for (const x of v) if (!allowed.includes(x)) out.push(`site.sharing.${key}: unknown ${noun} "${x}"`);
  };
  list('networks', SHARE_NETWORKS, 'share network');
  list('enabled_on', SHARE_KINDS, 'page kind');
  if (sharing.via != null && !/^@?[A-Za-z0-9_]{1,15}$/.test(sharing.via)) out.push('site.sharing.via must be an X handle');
  return out;
}
