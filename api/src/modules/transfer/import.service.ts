import { ContentRefusedError, describeProblems } from '../content-model/enforce.js';
import { adopt, lockModel } from '../content-model/library-store.js';
import { recordModel, type ModelSource } from '../content-model/history-store.js';
import { importComponents } from './components.js';
import { problemsOf, type Entry, type TypedKind } from '../content-model/validate.js';
import { DOC_LABEL, DOC_SLUG, MAX_DOC_DEPTH, MAX_DOC_PAGES, urlPattern } from '../docs/docs.types.js';
import { generatedPageSlug, placePages } from '../docs/places.js';
import { accessColumns, accessInputSchema } from '../visitor-access/access.js';
import { creditsFromPackage } from '../media/media-credits.js';
import { requestShareCards } from '../share-cards/request.js';
import { closeWorkInFlight } from './in-flight.js';
import { prepareMediaBuffer, objectHeadersFor, extensionOf } from '../media/content-type.js';
import { getMimeTypeFromExtension } from '../media/media.types.js';
import { randomUUID } from 'node:crypto';
import { Prisma, type ContentStatus, type VersionStatus } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { getStorageDriver } from '../../shared/storage/index.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { getStoredSite, mergeImportedSite, saveSite } from '../seo/site.service.js';
import { siteSettingsSchema } from '../seo/seo.schemas.js';
import { validateDefinition, type FormDefinition } from '@loomwork-cms/forms';
import { parseSettings } from '../forms/settings.js';
import { stableJson } from '../forms/definition.js';
import { remapFieldReferences } from './remap-references.js';
import { updateMediaFromPackage } from './update-media.service.js';
import {
  PACKAGE_FORMAT,
  READABLE_PACKAGE_VERSIONS,
  type VerifyReport,
  CONTENT_KINDS,
  collectionReferenceFields,
  emptyCounts,
  type ContentKind,
  type ImportMode,
  type ImportReport,
  type LoomworkPackage,
  type Status,
} from './package.types.js';
import { verifyPackage } from './manifest.js';
import { restoreCompleteSections } from './complete.js';
import { decryptSections } from './package-crypto.js';
import { crossEnvironmentOptions, parseOptIn } from './cross-environment.js';
import { installationFingerprint } from '../commerce/secret-box.js';
import { isProvider } from '../commerce/credentials.js';
import { checkProviderWebhook, recordWebhookCheck } from '../commerce/webhook-check.js';

export interface ImportOptions {
  mode?: ImportMode | undefined;
  dryRun?: boolean | undefined;
  /**
   * Spec 064: import a package that fails its checksums anyway, leaving out every damaged section and file.
   * Without it a damaged package is refused (422 PACKAGE_DAMAGED) and nothing is changed.
   */
  allowDamaged?: boolean | undefined;
  /**
   * Spec 064 §5: the password of a package with encrypted sections. Without it those sections are skipped and the
   * rest is imported. Used to derive the key, then dropped: never stored, logged or returned.
   */
  password?: string | undefined;
  /**
   * Spec 064 §7.3: what to carry over from another environment of the same tenant, one item at a time (see
   * cross-environment.ts). Only a Replace restore from a sibling environment uses it.
   */
  optIn?: unknown;
  /** The API's public address, for the provider webhook address check after a key was copied (spec 064 §7.3) */
  apiBase?: string | undefined;
  /**
   * Spec 078: when a thing here is matched by its name (slug, a collection item's `slug` field, a file's address)
   * and the package knows it by another origin key, take the package's key. That pairs the two for good: the
   * next sync matches them exactly, also after a rename. Off for ordinary imports.
   */
  adoptOrigin?: boolean | undefined;
  /**
   * Spec 078: things of the package that are known here under another key (`<kind>:<key there>` ->
   * `<kind>:<key here>`, kinds `page`, `post`, `item`, `media`): the comparison paired them by name or content.
   */
  pairs?: Record<string, string> | undefined;
  /**
   * Spec 078: the numbers the source gives its collection items, as origin keys (collection key -> number ->
   * origin key). A reference to an item that is not in the package is then pointed at the same item here.
   */
  originRefs?: Record<string, Record<string, string>> | undefined;
  /**
   * Spec 078: a file the package names without its bytes is read from the storage of the environment it came
   * from, when the database says that file belongs to another environment of this tenant. Never otherwise.
   */
  siblingMedia?: boolean | undefined;
  /**
   * Spec 078: a page, post or collection item of the package is the one here only when its origin key (or its
   * pair) says so. Never by name: the comparison a sync was decided on did not pair them, so a name that
   * happens to be in use here belongs to something else. (Doc pages keep their place as their name.)
   */
  exact?: boolean | undefined;
  /** Spec 078: origin keys here that a sync already knows by: they are not replaced by the package's key */
  keepOrigins?: ReadonlySet<string> | undefined;
  /** Spec 078: the source's schemas, to find reference fields by when the type itself is not in the package */
  remapSchemas?: { pageTypes: Record<string, unknown>; collections: Record<string, unknown> } | undefined;
  /** Spec 078: credits and licence of a file that is here already follow the package's */
  updateKnownMedia?: boolean | undefined;
  /** What the history of the content model says made its changes (spec 079). Default `import` */
  modelSource?: ModelSource | undefined;
  /** Spec 078: runs first inside the import's transaction; a throw ends the import with nothing written */
  before?: ((tx: Prisma.TransactionClient) => Promise<void>) | undefined;
  /** Spec 078: runs inside the import's transaction after the content is written (and is rolled back with it) */
  after?: ((tx: Prisma.TransactionClient, tools: ImportTools) => Promise<void>) | undefined;
  /**
   * Spec 079: refuse the import when it would put content live that does not fit its type (a preview lists it
   * among the warnings). Not for putting back a backup, which has to work whatever became of the types.
   */
  checkContent?: boolean | undefined;
  /** update_media only: text replacements applied in place to all content (see update-media.service.ts) */
  replaceText?: Array<{ from: string; to: string }> | undefined;
}

type Tx = Prisma.TransactionClient;

/** What `after` gets to finish a sync with the import's own maps */
export interface ImportTools {
  /** Addresses of files in the package -> their addresses here */
  rewrite<T>(value: T): T;
  /** References to collection items, by the schema that says which fields are references */
  remap(fields: Record<string, unknown>, schema: unknown): Record<string, unknown>;
  report: ImportReport;
}

const dbStatus = (s: Status | undefined): ContentStatus =>
  s === 'published' ? 'PUBLISHED' : s === 'scheduled' ? 'SCHEDULED' : 'DRAFT';
const versionStatus = (isDraft: boolean): VersionStatus => (isDraft ? 'DRAFT' : 'PUBLISHED');
const date = (s: string | null | undefined) => (s ? new Date(s) : null);
const json = (v: unknown) => (v ?? {}) as Prisma.InputJsonValue;
/** Spread into a version create: seo values (spec 039) only when present */
const seoData = (seo: unknown) => (seo && typeof seo === 'object' ? { seo: seo as Prisma.InputJsonValue } : {});

/** A documentation workspace's own locales from a package, when they are what they should be */
function docLocales(value: unknown): { locales: string[]; default_locale: string } | null {
  const v = value as { locales?: unknown; default_locale?: unknown } | null;
  const ok = (l: unknown): l is string => typeof l === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l);
  if (!v || !Array.isArray(v.locales) || v.locales.length === 0 || v.locales.length > 50 || !v.locales.every(ok) || !ok(v.default_locale) || !v.locales.includes(v.default_locale)) return null;
  return { locales: [...new Set(v.locales)], default_locale: v.default_locale };
}

function validatePackage(pkg: unknown): asserts pkg is LoomworkPackage {
  const p = pkg as Partial<LoomworkPackage> | null;
  if (!p || p.format !== PACKAGE_FORMAT) {
    throw ApiError.validationError({ package: ['Not a Loomwork package (format must be "loomwork-package")'] });
  }
  if (!(READABLE_PACKAGE_VERSIONS as readonly unknown[]).includes(p.version)) {
    throw ApiError.validationError({ package: [`Unsupported package version ${String(p.version)}; this server reads versions ${READABLE_PACKAGE_VERSIONS.join(' and ')}`] });
  }
  for (const kind of CONTENT_KINDS) {
    if (p[kind] !== undefined && !Array.isArray(p[kind])) {
      throw ApiError.validationError({ package: [`"${kind}" must be a list`] });
    }
  }
  if (p.components !== undefined && !Array.isArray(p.components)) throw ApiError.validationError({ package: ['"components" must be a list'] });
  if (p.docs !== undefined && !Array.isArray(p.docs)) throw ApiError.validationError({ package: ['"docs" must be a list'] });
}

/**
 * The package as it may be imported (spec 064 §4). A package that verifies, or has no checksums (version 1), is
 * returned as it is. A damaged one is refused, unless `allowDamaged`: then every damaged section is emptied and
 * every damaged file dropped, so nothing damaged is half-applied, and each is named in the warnings.
 */
export function checkedPackage(
  input: LoomworkPackage,
  allowDamaged: boolean
): { pkg: LoomworkPackage; verification: VerifyReport; warnings: string[] } {
  const verification = verifyPackage(input);
  if (verification.ok) return { pkg: input, verification, warnings: [] };
  if (!allowDamaged) {
    const what = [
      ...(verification.manifest_ok ? [] : ['the manifest']),
      ...verification.damaged.filter((d) => d !== 'manifest'),
      ...(verification.media.damaged.length ? [`${verification.media.damaged.length} media file(s)`] : []),
    ];
    throw new ApiError({
      status: 422,
      code: 'PACKAGE_DAMAGED',
      message: `This package does not match its checksums (${what.join(', ')}). Nothing was changed.`,
      details: { verification },
    });
  }
  if (!input.manifest) {
    throw ApiError.validationError({ package: ['This package has no manifest, so its parts cannot be told apart from damage. It cannot be imported.'] });
  }
  const warnings: string[] = [];
  const pkg = { ...input } as LoomworkPackage & Record<string, unknown>;
  if (!verification.manifest_ok) warnings.push('The manifest itself does not match its checksum: the sections were still checked one by one against it.');
  for (const name of verification.damaged) {
    if ((CONTENT_KINDS as readonly string[]).includes(name)) pkg[name] = [];
    else if (pkg.encrypted && name in pkg.encrypted) {
      const { [name]: _damaged, ...rest } = pkg.encrypted;
      pkg.encrypted = rest;
    } else delete pkg[name];
    warnings.push(`Skipped "${name}": it does not match its checksum.`);
  }
  if (verification.media.damaged.length) {
    const bad = new Set(verification.media.damaged);
    pkg.media = (pkg.media ?? []).filter((m) => !bad.has(m.filename) && !bad.has(m.ref));
    for (const name of verification.media.damaged) warnings.push(`Skipped media file "${name}": it does not match its checksum.`);
  }
  return { pkg, verification, warnings };
}

/**
 * Site settings from a package: unknown keys (e.g. from a newer version) are
 * dropped with a warning; invalid values of known keys still fail the import.
 */
function cleanSite(site: unknown, warnings: string[]): unknown {
  if (site === undefined) return undefined;
  const strict = siteSettingsSchema.safeParse(site);
  if (strict.success) return site;
  const unknownKeys = strict.error.issues.flatMap((i) => (i.code === 'unrecognized_keys' ? i.keys : []));
  const lenient = siteSettingsSchema.strip().safeParse(site);
  if (!lenient.success || strict.error.issues.some((i) => i.code !== 'unrecognized_keys')) {
    throw ApiError.validationError({ package: ['"site" is not valid site settings'] });
  }
  for (const key of unknownKeys) warnings.push(`Ignored unknown site setting "${key}"`);
  return lenient.data;
}

/** Replace every occurrence of each old URL with its new URL, in any string, recursively. */
function rewriteUrls<T>(value: T, urlMap: Map<string, string>): T {
  if (urlMap.size === 0) return value;
  // Ignore empty or single-character keys: splitting the whole package on them exhausts memory
  const pairs = [...urlMap].filter(([from]) => from.length > 1);
  if (pairs.length === 0) return value;
  const rewrite = (v: unknown): unknown => {
    if (typeof v === 'string') {
      let out = v;
      for (const [from, to] of pairs) if (out.includes(from)) out = out.split(from).join(to);
      return out;
    }
    if (Array.isArray(v)) return v.map(rewrite);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x)]));
    return v;
  };
  return rewrite(value) as T;
}

/** Kinds this import replaces: all of them for a full package, else those it contains. */
function replacedKinds(pkg: LoomworkPackage): Set<ContentKind> {
  if (pkg.scope?.kind === 'full') return new Set(CONTENT_KINDS);
  return new Set(CONTENT_KINDS.filter((k) => (pkg[k]?.length ?? 0) > 0));
}

async function deleteKinds(tx: Tx, organizationId: string, kinds: Set<ContentKind>, report: ImportReport) {
  const org = { organizationId };
  // Children before parents
  if (kinds.has('posts')) report.deleted.posts = (await tx.post.deleteMany({ where: org })).count;
  if (kinds.has('pages')) report.deleted.pages = (await tx.page.deleteMany({ where: org })).count;
  if (kinds.has('collection_items')) report.deleted.collection_items = (await tx.collectionItem.deleteMany({ where: org })).count;
  // Spec 071: review notes name their item by id, and these ids are gone. A package that carries notes puts
  // them back on the restored items (complete.ts); one that does not leaves none pointing at nothing.
  const gone = [...(kinds.has('pages') ? ['PAGE' as const] : []), ...(kinds.has('posts') ? ['POST' as const] : []), ...(kinds.has('collection_items') ? ['COLLECTION_ITEM' as const] : [])];
  if (gone.length) {
    const { count } = await tx.contentNote.deleteMany({ where: { ...org, contentType: { in: gone } } });
    if (count) report.warnings.push(`${count} review note${count === 1 ? '' : 's'} on the replaced content ${count === 1 ? 'was' : 'were'} deleted with it.`);
  }
  if (kinds.has('page_types')) report.deleted.page_types = (await tx.pageType.deleteMany({ where: { ...org, pages: { none: {} } } })).count;
  if (kinds.has('collections')) report.deleted.collections = (await tx.collection.deleteMany({ where: { ...org, items: { none: {} } } })).count;
  if (kinds.has('authors')) report.deleted.authors = (await tx.author.deleteMany({ where: { ...org, posts: { none: {} } } })).count;
  if (kinds.has('categories')) report.deleted.categories = (await tx.category.deleteMany({ where: org })).count;
  if (kinds.has('tags')) report.deleted.tags = (await tx.tag.deleteMany({ where: org })).count;
  // Media records only: files stay in storage, other content may still link to them
  if (kinds.has('media')) report.deleted.media = (await tx.media.deleteMany({ where: org })).count;
  if (kinds.has('redirects')) report.deleted.redirects = (await tx.redirect.deleteMany({ where: org })).count;
  // Forms that still have responses are kept (and updated from the package): responses are personal data that
  // packages never carry, so a restore must not delete them
  if (kinds.has('forms')) report.deleted.forms = (await tx.form.deleteMany({ where: { ...org, submissions: { none: {} } } })).count;
}

/**
 * Import a Loomwork package into an organization (environment).
 * Media files are uploaded first; all database writes happen in one transaction.
 */
/**
 * An item's `access` from a package (spec 073). A package made before there was any has none: nothing is set, so
 * an existing item keeps its access and a new one is public. One that is there must be right: an access that
 * cannot be read is never taken for "public".
 */
function packageAccess(access: unknown, what: string, kept?: ReturnType<typeof accessColumns>): ReturnType<typeof accessColumns> {
  if (access === undefined || access === null) return kept ?? {};
  const parsed = accessInputSchema.safeParse(access);
  if (!parsed.success) throw ApiError.validationError({ access: [`The access of ${what} is not valid: ${parsed.error.issues[0]?.message ?? 'unreadable'}`] });
  return accessColumns({ mode: parsed.data.mode, tags: parsed.data.tags ?? [] });
}

/** Spec 074: where an item came from in an import of another site. Text of a known shape, or nothing. */
function packageImportRef(value: unknown): { importRef?: string } {
  return typeof value === 'string' && /^[a-z]{1,20}:[a-z0-9.-]{1,253}:[\w.-]{1,100}$/.test(value) ? { importRef: value } : {};
}

export async function importPackage(
  organizationId: string,
  original: LoomworkPackage,
  options: ImportOptions = {}
): Promise<ImportReport> {
  let input = original;
  validatePackage(input);
  const mode: ImportMode = options.mode ?? 'merge';
  const dryRun = options.dryRun === true;
  // Choices that are not choices are refused before anything is read or written
  const optIn = parseOptIn(options.optIn);
  // Spec 064: check the package against its manifest before anything is read from it
  const { pkg: checked, verification, warnings: damageWarnings } = checkedPackage(input, options.allowDamaged === true);
  input = checked;
  if (mode === 'update_media') {
    const updated = await updateMediaFromPackage(organizationId, { ...input, media: input.media ?? [] }, dryRun, options.replaceText ?? []);
    return { ...updated, ...(verification.verifiable && { verification }), warnings: [...damageWarnings, ...updated.warnings] };
  }
  const report: ImportReport = {
    dry_run: dryRun,
    mode,
    created: emptyCounts(),
    updated: emptyCounts(),
    skipped: emptyCounts(),
    deleted: emptyCounts(),
    warnings: [...damageWarnings],
    ...(verification.verifiable && { verification }),
    sections: [],
    to_finish: [],
  };
  // Spec 064 §5: decrypt before anything is written, so a wrong password changes nothing
  const encryptedNames = Object.keys(input.encrypted ?? {});
  let sensitive: Record<string, unknown> | null = null;
  if (encryptedNames.length && input.manifest?.encryption) {
    if (options.password) {
      sensitive = decryptSections(options.password, { encryption: input.manifest.encryption, encrypted: input.encrypted! }, { slug: input.source?.slug ?? '', created_at: input.exported_at });
    } else {
      report.encryption = { hint: input.manifest.encryption.hint ?? null, sections: encryptedNames };
    }
  }

  const site = cleanSite(input.site, report.warnings);
  const pkg: LoomworkPackage = {
    ...input,
    ...(site !== undefined && { site: site as LoomworkPackage['site'] }),
    ...Object.fromEntries(CONTENT_KINDS.map((k) => [k, input[k] ?? []])),
  } as LoomworkPackage;

  const target = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { slug: true, tenantExternalId: true } });
  const sameEnvironment = pkg.source?.slug === target.slug;
  // A sibling: another environment of the same tenant, backed up on this installation (spec 064 §7.3). Anything
  // else is another tenant or installation (§7.4), where nothing that belongs to the source can be asked for.
  const from = input.manifest?.source;
  const sibling = !sameEnvironment && !!from?.tenant_id && from.tenant_id === target.tenantExternalId && from.installation === installationFingerprint();
  report.relation = sameEnvironment ? 'same' : sibling ? 'tenant' : 'other';
  if (sibling && mode === 'replace') report.options = await crossEnvironmentOptions(prisma, organizationId, input, sensitive, encryptedNames);

  // --- Media files (outside the transaction: storage is not transactional) -------
  const urlMap = new Map<string, string>();
  const mediaRows: Array<Prisma.MediaCreateManyInput & { sourceRef: string }> = [];
  const liveMedia = await prisma.media.findMany({ where: { organizationId, deletedAt: null }, select: { id: true, url: true, originKey: true } });
  const existingMediaUrls = new Set(liveMedia.map((m) => m.url));
  // Spec 078: a file that was copied here before is known by its origin key, whatever its address here is
  const mediaByOrigin = new Map(liveMedia.map((m) => [m.originKey, m]));
  const takenOrigins = new Set((await prisma.media.findMany({ where: { organizationId }, select: { originKey: true } })).map((m) => m.originKey));
  const adoptMedia: Array<{ id: string; originKey: string }> = [];
  const knownMedia: Array<{ id: string; credits: ReturnType<typeof creditsFromPackage> }> = [];
  /** The key a thing of the package has here, when the comparison paired it with one */
  const pairedKey = (kind: 'page' | 'post' | 'item' | 'media', origin: string | null): string | null => {
    const here = origin ? options.pairs?.[`${kind}:${origin}`] : undefined;
    return typeof here === 'string' && here.startsWith(`${kind}:`) ? here.slice(kind.length + 1) : null;
  };
  /** The package's key for a new row, unless something here (in the trash, say) already has it */
  const freeOrigin = (origin: string | null): string | null => {
    if (!origin || takenOrigins.has(origin)) return null;
    takenOrigins.add(origin);
    return origin;
  };
  const replacing = mode === 'replace' ? replacedKinds(pkg) : new Set<ContentKind>();
  const driver = getStorageDriver();
  let storageReady = false;
  for (const m of pkg.media) {
    const origin = originOf(m);
    const pairedMedia = !replacing.has('media') && !mediaByOrigin.has(origin ?? '') ? mediaByOrigin.get(pairedKey('media', origin) ?? '') : undefined;
    if (pairedMedia && origin && options.adoptOrigin && !takenOrigins.has(origin) && !options.keepOrigins?.has(pairedMedia.originKey)) {
      adoptMedia.push({ id: pairedMedia.id, originKey: origin });
      takenOrigins.add(origin);
    }
    const known = pairedMedia ?? (!replacing.has('media') && origin ? mediaByOrigin.get(origin) : undefined);
    if (known) {
      // Content that names the source's address is pointed at the copy that is here
      if (known.url !== m.url) urlMap.set(m.url, known.url);
      if (options.updateKnownMedia) knownMedia.push({ id: known.id, credits: creditsFromPackage(m as unknown as Record<string, unknown>) });
      report.skipped.media++;
      continue;
    }
    const exists = !replacing.has('media') && existingMediaUrls.has(m.url);
    if (exists) {
      const here = liveMedia.find((x) => x.url === m.url);
      if (options.adoptOrigin && origin && here && here.originKey !== origin && !takenOrigins.has(origin) && !options.keepOrigins?.has(here.originKey)) {
        adoptMedia.push({ id: here.id, originKey: origin });
        takenOrigins.add(origin);
      }
      report.skipped.media++;
      continue;
    }
    let data = m.data;
    if (!data && options.siblingMedia && origin && driver && target.tenantExternalId) {
      const theirs = await prisma.media.findFirst({
        where: { originKey: origin, url: m.url, deletedAt: null, organizationId: { not: organizationId }, organization: { tenantExternalId: target.tenantExternalId } },
        select: { storageKey: true },
      });
      if (theirs && dryRun) {
        // A preview does not read files: it would be made, that is all there is to say
        report.created.media++;
        continue;
      }
      if (theirs) data = (await driver.get(theirs.storageKey)).toString('base64');
    }
    if (data) {
      if (!driver) throw ApiError.internal('Storage is not configured; cannot import media files');
      if (!storageReady && !dryRun) {
        await driver.ensureReady();
        storageReady = true;
      }
      const buffer = Buffer.from(data, 'base64');
      // Derive type from the file name and the bytes; ignore the package's mime_type (it can claim text/html)
      const prepared = prepareMediaBuffer(m.filename, buffer);
      if (!prepared.ok) {
        throw ApiError.validationError({
          package: [`Media "${m.filename}": ${prepared.error.message}`],
        });
      }
      const { mimeType } = prepared.value;
      const storageKey = `${organizationId}/imported/${randomUUID()}-${m.filename.replace(/[^\w.-]+/g, '_')}`;
      if (!dryRun) {
        const headers = objectHeadersFor(mimeType);
        await driver.put(storageKey, buffer, mimeType, {
          ...(headers.contentDisposition && { contentDisposition: headers.contentDisposition }),
          ...(headers.contentSecurityPolicy && { contentSecurityPolicy: headers.contentSecurityPolicy }),
          ...(headers.contentTypeOptions && { contentTypeOptions: headers.contentTypeOptions }),
        });
      }
      const url = driver.publicUrl(storageKey);
      urlMap.set(m.url, url);
      mediaRows.push(mediaRow(organizationId, { ...m, mime_type: mimeType, size: buffer.length }, url, storageKey, freeOrigin(origin)));
    } else {
      // Reference-only: no bytes to sniff. Require an allowlisted extension and store the MIME from that
      // extension, never the package's mime_type (which can claim text/html).
      if (!extensionOf(m.filename)) {
        throw ApiError.validationError({
          package: [`Media "${m.filename}": file type not allowed`],
        });
      }
      const mimeType = getMimeTypeFromExtension(m.filename);
      mediaRows.push(mediaRow(organizationId, { ...m, mime_type: mimeType }, m.url, storageKeyFromUrl(m.url), freeOrigin(origin)));
      report.warnings.push(`Media "${m.filename}" was exported without its file; it still points at ${m.url}`);
    }
    report.created.media++;
  }

  const content = rewriteUrls(
    { authors: pkg.authors, pages: pkg.pages, posts: pkg.posts, collection_items: pkg.collection_items, site: pkg.site, history: pkg.history },
    urlMap
  );

  const keptAccess = new Map<string, ReturnType<typeof accessColumns>>();
  let keptCount = 0;
  const kept = (key: string, access: unknown) => {
    const found = access === undefined || access === null ? keptAccess.get(key) : undefined;
    if (found) keptCount++;
    return found;
  };
  const run = async (tx: Tx) => {
    // Before the first write: a change to the model takes this lock first and the content after it
    await lockModel(tx, organizationId);
    if (options.before) await options.before(tx);
    if (mode === 'replace') {
      // Spec 073: Replace deletes and makes again. A package from before there was any access says nothing of
      // it, and what is made again must not come back public: remember who could read what is restricted now.
      const select = { accessMode: true, accessTags: true } as const;
      const restricted = { organizationId, accessMode: 'RESTRICTED' as const };
      for (const p of await tx.page.findMany({ where: restricted, select: { slug: true, ...select } })) keptAccess.set(`page:${p.slug}`, { accessMode: p.accessMode, accessTags: p.accessTags });
      for (const p of await tx.post.findMany({ where: restricted, select: { slug: true, ...select } })) keptAccess.set(`post:${p.slug}`, { accessMode: p.accessMode, accessTags: p.accessTags });
      for (const i of await tx.collectionItem.findMany({ where: restricted, select: { numericId: true, collection: { select: { key: true } }, ...select } })) keptAccess.set(`item:${i.collection.key}#${i.numericId}`, { accessMode: i.accessMode, accessTags: i.accessTags });
      await closeWorkInFlight(tx, organizationId, replacing, report);
      await deleteKinds(tx, organizationId, replacing, report);
    }
    if (mediaRows.length) await tx.media.createMany({ data: mediaRows.map(({ sourceRef: _ref, ...row }) => row) });
    for (const adopt of adoptMedia) await tx.media.update({ where: { id: adopt.id }, data: { originKey: adopt.originKey } });
    for (const k of knownMedia) await tx.media.update({ where: { id: k.id }, data: k.credits });

    /**
     * Spec 078: how a page, post or collection item of the package is known here. By its origin key first; by
     * its name otherwise, and then (when asked) the package's key is taken, which pairs the two for good.
     */
    const claimed = new Set<string>();
    /** An entry's origin key, once per run: a second entry that names the same key is a thing of its own */
    const claim = (model: 'page' | 'post' | 'collectionItem', entry: { origin_key?: unknown }): string | null => {
      const origin = originOf(entry);
      if (!origin || claimed.has(`${model}:${origin}`)) return null;
      claimed.add(`${model}:${origin}`);
      return origin;
    };
    const keyFor = async (model: 'page' | 'post' | 'collectionItem', origin: string | null, existing: { id: string; originKey: string } | null): Promise<{ originKey?: string }> => {
      if (!origin || existing?.originKey === origin) return {};
      if (existing && (!options.adoptOrigin || options.keepOrigins?.has(existing.originKey))) return {};
      const where = { organizationId, originKey: origin };
      const taken = model === 'page' ? await tx.page.findFirst({ where, select: { id: true } }) : model === 'post' ? await tx.post.findFirst({ where, select: { id: true } }) : await tx.collectionItem.findFirst({ where, select: { id: true } });
      return taken ? {} : { originKey: origin };
    };

    const decide = async <T>(kind: ContentKind, existing: T | null, create: () => Promise<unknown>, update: (e: T) => Promise<unknown>) => {
      if (!existing) {
        await create();
        report.created[kind]++;
      } else if (mode === 'skip_existing') {
        report.skipped[kind]++;
      } else {
        await update(existing);
        report.updated[kind]++;
      }
    };

    // --- Schemas and taxonomy ---------------------------------------------------
    // A sync has brought the library already, and by what the source says it is, not by what its page types carry
    if (options.modelSource !== 'sync') await importComponents(tx, organizationId, pkg, mode, mode === 'replace' && pkg.scope?.kind === 'full', report);
    const pageTypeIds = new Map<string, string>();
    for (const t of pkg.page_types) {
      const existing = await tx.pageType.findUnique({ where: { slug_organizationId: { slug: t.slug, organizationId } } });
      await decide('page_types', existing,
        async () => pageTypeIds.set(t.slug, (await tx.pageType.create({ data: { organizationId, slug: t.slug, name: t.name, schema: json(t.schema) } })).id),
        async (e) => pageTypeIds.set(t.slug, (await tx.pageType.update({ where: { id: e.id }, data: { name: t.name, schema: json(t.schema) } })).id));
      if (existing && mode === 'skip_existing') pageTypeIds.set(t.slug, existing.id);
    }
    // What the types carry and the library has none of (a type the package does not hold may, after Replace)
    await adopt(tx, organizationId);
    const collectionIds = new Map<string, { id: string; refFields: string[] }>();
    for (const c of pkg.collections) {
      const existing = await tx.collection.findUnique({ where: { key_organizationId: { key: c.key, organizationId } } });
      await decide('collections', existing,
        async () => collectionIds.set(c.key, { id: (await tx.collection.create({ data: { organizationId, key: c.key, name: c.name, schema: json(c.schema) } })).id, refFields: collectionReferenceFields(c.schema) }),
        async (e) => collectionIds.set(c.key, { id: (await tx.collection.update({ where: { id: e.id }, data: { name: c.name, schema: json(c.schema) } })).id, refFields: collectionReferenceFields(c.schema) }));
      if (existing && mode === 'skip_existing') collectionIds.set(c.key, { id: existing.id, refFields: collectionReferenceFields(existing.schema) });
    }
    await recordModel(tx, organizationId, { source: options.modelSource ?? 'import' });
    for (const a of content.authors) {
      const data = {
        firstName: a.first_name, lastName: a.last_name, email: a.email, bio: a.bio, title: a.title, profileImage: a.profile_image,
        linkedin: a.social?.linkedin ?? null, twitter: a.social?.twitter ?? null, facebook: a.social?.facebook ?? null,
        instagram: a.social?.instagram ?? null, pinterest: a.social?.pinterest ?? null,
      };
      const existing = await tx.author.findUnique({ where: { slug_organizationId: { slug: a.slug, organizationId } } });
      await decide('authors', existing,
        () => tx.author.create({ data: { organizationId, slug: a.slug, ...data } }),
        (e) => tx.author.update({ where: { id: e.id }, data }));
    }
    for (const [kind, terms] of [['categories', pkg.categories], ['tags', pkg.tags]] as const) {
      for (const term of terms) {
        const model = (kind === 'categories' ? tx.category : tx.tag) as unknown as {
          findUnique(a: unknown): Promise<{ id: string } | null>;
          create(a: unknown): Promise<unknown>;
          update(a: unknown): Promise<unknown>;
        };
        const existing = await model.findUnique({ where: { slug_organizationId: { slug: term.slug, organizationId } } });
        await decide(kind, existing,
          () => model.create({ data: { organizationId, slug: term.slug, name: term.name } }),
          (e) => model.update({ where: { id: e.id }, data: { name: term.name } }));
      }
    }

    // Look up schemas the package references but doesn't carry (e.g. already in the target)
    const pageTypeId = async (slug: string) => {
      if (!pageTypeIds.has(slug)) {
        const found = await tx.pageType.findUnique({ where: { slug_organizationId: { slug, organizationId } } });
        if (found) pageTypeIds.set(slug, found.id);
      }
      return pageTypeIds.get(slug);
    };
    const collection = async (key: string) => {
      if (!collectionIds.has(key)) {
        const found = await tx.collection.findUnique({ where: { key_organizationId: { key, organizationId } } });
        if (found) collectionIds.set(key, { id: found.id, refFields: collectionReferenceFields(found.schema) });
      }
      return collectionIds.get(key);
    };

    // --- Collection item numbers first, so references anywhere can be remapped ---
    const refMaps = new Map<string, Map<number, number>>(); // collection key -> package ref -> numeric id
    const usedRefs = new Set<number>();
    const itemPlans: Array<{ item: (typeof content.collection_items)[number]; numericId: number; existingId: string | null; wasLive: boolean; origin: { originKey?: string } }> = [];
    for (const item of content.collection_items) {
      const col = await collection(item.collection);
      if (!col) {
        report.warnings.push(`Skipped collection item ${item.ref}: collection "${item.collection}" not found`);
        report.skipped.collection_items++;
        continue;
      }
      // Within the same environment refs are the real numeric ids. From elsewhere, merge and skip_existing match an
      // item of the same collection by its `slug` field (packages built from samples or another environment), so
      // importing a newer package updates items instead of adding copies; without a slug they are fresh items.
      // Spec 078: by origin key first, in any environment: an item without a `slug` field is then updated by
      // a second import from elsewhere instead of being added again
      const itemOrigin = claim('collectionItem', item);
      const byOrigin = itemOrigin && !replacing.has('collection_items')
        ? (await tx.collectionItem.findFirst({ where: { organizationId, originKey: itemOrigin, collectionId: col.id } }))
          ?? (pairedKey('item', itemOrigin) ? await tx.collectionItem.findFirst({ where: { organizationId, originKey: pairedKey('item', itemOrigin)!, collectionId: col.id } }) : null)
        : null;
      const existing = byOrigin
        ?? (options.exact
          ? null
          : sameEnvironment
            ? await tx.collectionItem.findFirst({ where: { organizationId, numericId: item.ref, collectionId: col.id } })
            : mode !== 'replace'
              ? await findItemBySlug(tx, organizationId, col.id, item.versions)
              : null);
      let numericId = existing?.numericId;
      // Spec 064: an item restored into the environment it came from keeps its number when that number is free
      // (a Replace restore, or a deleted item picked from a backup), so that links, orders and anything else that
      // names it by number still fits
      if (numericId === undefined && sameEnvironment && Number.isInteger(item.ref) && item.ref > 0 && !usedRefs.has(item.ref)) {
        const taken = await tx.collectionItem.findFirst({ where: { organizationId, numericId: item.ref }, select: { id: true } });
        if (!taken) {
          numericId = item.ref;
          await tx.$executeRaw`UPDATE "Organization" SET "collectionItemCounter" = GREATEST("collectionItemCounter", ${item.ref}) WHERE id = ${organizationId}`;
        }
      }
      if (numericId !== undefined) usedRefs.add(numericId);
      if (numericId === undefined) {
        const org = await tx.organization.update({ where: { id: organizationId }, data: { collectionItemCounter: { increment: 1 } }, select: { collectionItemCounter: true } });
        numericId = org.collectionItemCounter;
      }
      if (!refMaps.has(item.collection)) refMaps.set(item.collection, new Map());
      refMaps.get(item.collection)!.set(item.ref, numericId);
      itemPlans.push({ item, numericId, existingId: existing?.id ?? null, wasLive: existing?.status === 'PUBLISHED', origin: await keyFor('collectionItem', itemOrigin, existing) });
    }
    // Spec 078: items that are not in the package but are here already, by their origin key
    for (const [collectionKey, numbers] of Object.entries(options.originRefs ?? {})) {
      const map = refMaps.get(collectionKey) ?? new Map<number, number>();
      const wanted = Object.entries(numbers).filter(([n, key]) => /^\d{1,12}$/.test(n) && !map.has(Number(n)) && typeof key === 'string' && ORIGIN_KEY.test(key));
      if (!wanted.length) continue;
      // An item here may be known by its own key still, when the comparison paired the two by name or content
      const hereKey = (key: string) => pairedKey('item', key) ?? key;
      const here = await tx.collectionItem.findMany({ where: { organizationId, deletedAt: null, collection: { key: collectionKey }, originKey: { in: wanted.flatMap(([, key]) => [key, hereKey(key)]) } }, select: { originKey: true, numericId: true } });
      const numberOf = new Map(here.map((i) => [i.originKey, i.numericId]));
      for (const [n, key] of wanted) {
        const number = numberOf.get(key) ?? numberOf.get(hereKey(key));
        if (number !== undefined) map.set(Number(n), number);
      }
      if (map.size) refMaps.set(collectionKey, map);
    }
    const remapAll = (fields: Record<string, unknown>, schema: unknown) => remapFieldReferences(fields, schema, refMaps);
    /** What this import puts live, to be checked when everything it may refer to is there */
    const goesLive: Array<Entry & { item: string; locale: string }> = [];
    const live = (kind: TypedKind, item: string, status: Status | undefined, schema: unknown, versions: Array<{ locale: string; isDraft: boolean; fields: Record<string, unknown> }>) => {
      if (!options.checkContent || !schema || (status !== 'published' && status !== 'scheduled')) return;
      for (const v of versions) if (!v.isDraft) goesLive.push({ kind, item, locale: v.locale, schema, fields: v.fields, stored: v.fields });
    };

    for (const { item, numericId, existingId, wasLive, origin } of itemPlans) {
      const col = (await collection(item.collection))!;
      const schema = options.remapSchemas?.collections[item.collection]
        ?? pkg.collections.find((c) => c.key === item.collection)?.schema
        ?? (await tx.collection.findUnique({ where: { id: col.id } }))?.schema;
      const versions = item.versions.map((v) => ({ ...v, fields: remapAll(v.fields, schema) }));
      const data = { status: dbStatus(item.status), publishedAt: date(item.published_at), ...packageAccess(item.access, `collection item ${item.collection} #${item.ref}`, sameEnvironment ? kept(`item:${item.collection}#${numericId}`, item.access) : undefined) };
      if (existingId && mode === 'skip_existing') {
        report.skipped.collection_items++;
        continue;
      }
      if (existingId) {
        await tx.collectionItem.update({ where: { id: existingId }, data: { ...data, ...origin, deletedAt: null } });
        const added = await appendVersions(tx, 'collectionItem', existingId, versions.map((v) => ({ locale: v.locale, isDraft: v.is_draft, fields: v.fields, seo: v.seo })));
        if (added || !wasLive) live('collection_item', `${item.collection} #${item.ref}`, item.status, schema, versions.map((v) => ({ ...v, isDraft: v.is_draft })));
        report.updated.collection_items++;
      } else {
        await tx.collectionItem.create({
          data: {
            ...data, ...origin, organizationId, collectionId: col.id, numericId,
            versions: { create: numbered(versions).map(([v, n]) => ({ locale: v.locale, versionNumber: n, status: versionStatus(v.is_draft), fields: json(v.fields), isDraft: v.is_draft, ...seoData(v.seo) })) },
          },
        });
        live('collection_item', `${item.collection} #${item.ref}`, item.status, schema, versions.map((v) => ({ ...v, isDraft: v.is_draft })));
        report.created.collection_items++;
      }
    }

    // --- Documentation workspaces and versions (spec 075) --------------------------
    // Made before the pages that live in them. Replacing pages replaces the documentation's structure with the
    // package's (maintainers, who are people and are in no package, are kept by workspace key). Otherwise what
    // is here is left as it is and what is missing is added.
    const docVersionIds = new Map<string, string>();
    const keptMaintainers = new Map<string, Prisma.JsonValue>();
    if (replacing.has('pages')) {
      for (const w of await tx.docWorkspace.findMany({ where: { organizationId }, select: { key: true, maintainers: true } })) keptMaintainers.set(w.key, w.maintainers);
      await tx.docVersion.deleteMany({ where: { workspace: { organizationId } } });
      await tx.docWorkspace.deleteMany({ where: { organizationId } });
    }
    for (const w of pkg.docs ?? []) {
      if (!w || typeof w !== 'object' || typeof w.key !== 'string' || w.key.length > 60 || !DOC_SLUG.test(w.key) || !Array.isArray(w.versions)) {
        report.warnings.push('Skipped a documentation workspace that could not be read');
        continue;
      }
      const pattern = urlPattern.safeParse(w.url_pattern);
      const localeList = docLocales(w.locales);
      const kept = keptMaintainers.get(w.key);
      const workspace =
        (await tx.docWorkspace.findUnique({ where: { organizationId_key: { organizationId, key: w.key } } })) ??
        (await tx.docWorkspace.create({
          data: { organizationId, key: w.key, name: String(w.name ?? w.key).slice(0, 100) || w.key, ...(pattern.success && { urlPattern: pattern.data }), ...(localeList && { locales: localeList }), ...(kept !== undefined && kept !== null && { maintainers: kept }) },
        }));
      let hasLatest = (await tx.docVersion.count({ where: { workspaceId: workspace.id, isLatest: true } })) > 0;
      for (const v of w.versions.slice(0, 500)) {
        if (!v || typeof v.label !== 'string' || !DOC_LABEL.test(v.label) || v.label.toLowerCase() === 'latest') continue;
        const status = v.status === 'published' ? 'PUBLISHED' : v.status === 'archived' ? 'ARCHIVED' : 'DRAFT';
        let version = await tx.docVersion.findUnique({ where: { workspaceId_label: { workspaceId: workspace.id, label: v.label } } });
        if (!version) {
          const latest = !hasLatest && v.is_latest === true && status === 'PUBLISHED';
          version = await tx.docVersion.create({ data: { workspaceId: workspace.id, label: v.label, status, indexable: v.indexable === true, isLatest: latest, ...(status === 'PUBLISHED' && { publishedAt: new Date() }) } });
          hasLatest ||= latest;
        }
        docVersionIds.set(`${w.key}\u0000${v.label}`, version.id);
      }
      // A workspace with something published has a latest version, whatever the package said
      if (!hasLatest) {
        const newest = await tx.docVersion.findFirst({ where: { workspaceId: workspace.id, status: 'PUBLISHED' }, orderBy: { createdAt: 'desc' } });
        if (newest) await tx.docVersion.update({ where: { id: newest.id }, data: { isLatest: true } });
      }
    }
    const docCounts = new Map<string, number>();
    const roomIn = async (versionId: string): Promise<boolean> => {
      if (!docCounts.has(versionId)) docCounts.set(versionId, await tx.page.count({ where: { organizationId, docVersionId: versionId, deletedAt: null } }));
      return docCounts.get(versionId)! < MAX_DOC_PAGES;
    };
    /** Doc pages get their parents once every page of the package is there */
    const docParents: Array<{ versionId: string; slug: string; parent: string | null }> = [];

    // --- Pages ------------------------------------------------------------------
    for (const page of content.pages) {
      const typeId = page.page_type ? await pageTypeId(page.page_type) : null;
      if (page.page_type && !typeId) {
        report.warnings.push(`Skipped page "${page.slug}": page type "${page.page_type}" not found`);
        report.skipped.pages++;
        continue;
      }
      const schema = page.page_type
        ? options.remapSchemas?.pageTypes[page.page_type] ?? pkg.page_types.find((t) => t.slug === page.page_type)?.schema ?? (await tx.pageType.findUnique({ where: { id: typeId! } }))?.schema
        : null;
      const versions = page.versions.map((v) => ({ locale: v.locale, isDraft: v.is_draft, title: v.title, fields: remapAll(v.fields, schema), seo: v.seo }));
      const data = { status: dbStatus(page.status), publishedAt: date(page.published_at), pageTypeId: typeId ?? null, ...packageAccess(page.access, `page ${page.slug}`, kept(`page:${page.slug}`, page.access)), ...packageImportRef(page.import_ref) };
      // A doc page is found by its place, not by its slug as a page (which names the version it is in here)
      const docVersionId = page.doc && typeof page.doc.slug === 'string' && DOC_SLUG.test(page.doc.slug) ? docVersionIds.get(`${page.doc.workspace}\u0000${page.doc.version}`) : undefined;
      if (page.doc && !docVersionId) {
        report.warnings.push(`Skipped doc page "${String(page.doc.slug).slice(0, 60)}": its workspace or version is not in the package`);
        report.skipped.pages++;
        continue;
      }
      // A doc page has no page type (the docs routes would not find it), and a version has room for so many
      if (page.doc && (typeId || !(await roomIn(docVersionId!)))) {
        report.warnings.push(`Skipped doc page "${String(page.doc.slug).slice(0, 60)}": ${typeId ? 'a doc page cannot have a page type' : 'its version is full'}`);
        report.skipped.pages++;
        continue;
      }
      const doc = page.doc && docVersionId ? { docVersionId, docSlug: page.doc.slug, docOrder: Number.isInteger(page.doc.order) && page.doc.order >= 0 && page.doc.order <= 100_000 ? page.doc.order : 0 } : null;
      if (doc) docParents.push({ versionId: doc.docVersionId, slug: doc.docSlug, parent: typeof page.doc!.parent === 'string' ? page.doc!.parent : null });
      Object.assign(data, doc ?? {});
      // Spec 078: the same page by its origin key (it may have another slug here by now), else by its name
      const pageOrigin = claim('page', page);
      const byOrigin = pageOrigin && !replacing.has('pages')
        ? (await tx.page.findFirst({ where: { organizationId, originKey: pageOrigin } })) ?? (pairedKey('page', pageOrigin) ? await tx.page.findFirst({ where: { organizationId, originKey: pairedKey('page', pageOrigin)! } }) : null)
        : null;
      const existing = byOrigin
        ?? (doc
          ? await tx.page.findFirst({ where: { organizationId, docVersionId: doc.docVersionId, docSlug: doc.docSlug } })
          : options.exact
            ? null
            : await tx.page.findUnique({ where: { slug_organizationId: { slug: page.slug, organizationId } } }));
      Object.assign(data, await keyFor('page', pageOrigin, existing));
      // Renamed in the source since it was copied here: the name follows, when it is free here
      if (byOrigin && !doc && !byOrigin.docVersionId && byOrigin.slug !== page.slug && !(await tx.page.findUnique({ where: { slug_organizationId: { slug: page.slug, organizationId } }, select: { id: true } }))) {
        Object.assign(data, { slug: page.slug });
      }
      if (doc && (!existing || existing.deletedAt)) docCounts.set(doc.docVersionId, (docCounts.get(doc.docVersionId) ?? 0) + 1);
      // A new doc page keeps the slug it had as a page when that is free here, so that what a backup holds by
      // slug (history, schedules, review notes) finds it again; otherwise it gets one made for this version
      const pageSlug = !doc || (!existing && !(await tx.page.findUnique({ where: { slug_organizationId: { slug: page.slug, organizationId } }, select: { id: true } }))) ? page.slug : generatedPageSlug(doc.docVersionId, doc.docSlug);
      let written = false;
      await decide('pages', existing,
        () => {
          written = true;
          return tx.page.create({
          data: {
            ...data, organizationId, slug: pageSlug,
            versions: { create: numbered(versions).map(([v, n]) => ({ locale: v.locale, versionNumber: n, status: versionStatus(v.isDraft), title: v.title, fields: json(v.fields), isDraft: v.isDraft, ...seoData(v.seo) })) },
          },
          });
        },
        async (e) => {
          await tx.page.update({ where: { id: e.id }, data: { ...data, deletedAt: null } });
          written = (await appendVersions(tx, 'page', e.id, versions)) > 0 || e.status !== 'PUBLISHED';
        });
      if (written) live('page', `page ${page.page_type ?? '*'}/${page.slug}`, page.status, schema, versions);
    }

    for (const place of docParents) {
      const parent = place.parent && DOC_SLUG.test(place.parent) ? await tx.page.findFirst({ where: { organizationId, docVersionId: place.versionId, docSlug: place.parent, deletedAt: null }, select: { id: true } }) : null;
      await tx.page.updateMany({ where: { organizationId, docVersionId: place.versionId, docSlug: place.slug }, data: { docParentId: parent?.id ?? null } });
    }
    // The trees a package describes are not taken on trust: a page in a loop, or deeper than pages go, would be
    // on no list and still hold its name. Such pages are moved to the top of their version.
    for (const versionId of new Set(docParents.map((p) => p.versionId))) {
      const rows = (await tx.page.findMany({ where: { organizationId, docVersionId: versionId, deletedAt: null }, select: { id: true, docSlug: true, docParentId: true, docOrder: true } })).map((r) => ({ ...r, docSlug: r.docSlug ?? '' }));
      let moved = 0;
      for (;;) {
        const reached = placePages(rows).byId;
        const lost = rows.filter((r) => !reached.has(r.id));
        if (!lost.length) break;
        // Those just below what is reached (too deep), or one of a loop
        const below = lost.filter((r) => r.docParentId && reached.has(r.docParentId));
        for (const row of below.length ? below : [lost[0]!]) {
          row.docParentId = null;
          moved++;
          await tx.page.update({ where: { id: row.id }, data: { docParentId: null } });
        }
      }
      if (moved) report.warnings.push(`${moved} doc page${moved === 1 ? ' was' : 's were'} moved to the top of ${moved === 1 ? 'its' : 'their'} version: the package placed ${moved === 1 ? 'it' : 'them'} in a loop or more than ${MAX_DOC_DEPTH} deep`);
    }

    // --- Posts ------------------------------------------------------------------
    for (const post of content.posts) {
      const author = await tx.author.findUnique({ where: { slug_organizationId: { slug: post.author, organizationId } } });
      if (!author) {
        report.warnings.push(`Skipped post "${post.slug}": author "${post.author}" not found`);
        report.skipped.posts++;
        continue;
      }
      const data = { status: dbStatus(post.status), publishedAt: date(post.published_at), authorId: author.id, ...packageAccess(post.access, `post ${post.slug}`, kept(`post:${post.slug}`, post.access)), ...packageImportRef(post.import_ref) };
      const versions = post.versions.map((v) => ({
        locale: v.locale, isDraft: v.is_draft, title: v.title, body: v.body, summary: v.summary,
        featuredImage: v.featured_image, featuredImageAlt: v.featured_image_alt, seoTitle: v.seo_title, seoDescription: v.seo_description,
        ...seoData(v.seo),
      }));
      const postOrigin = claim('post', post);
      const existing = (postOrigin && !replacing.has('posts')
        ? (await tx.post.findFirst({ where: { organizationId, originKey: postOrigin } })) ?? (pairedKey('post', postOrigin) ? await tx.post.findFirst({ where: { organizationId, originKey: pairedKey('post', postOrigin)! } }) : null)
        : null)
        ?? (options.exact ? null : await tx.post.findUnique({ where: { slug_organizationId: { slug: post.slug, organizationId } } }));
      Object.assign(data, await keyFor('post', postOrigin, existing));
      if (existing && existing.slug !== post.slug && !(await tx.post.findUnique({ where: { slug_organizationId: { slug: post.slug, organizationId } }, select: { id: true } }))) {
        Object.assign(data, { slug: post.slug });
      }
      let postId: string | null = null;
      await decide('posts', existing,
        async () => {
          postId = (await tx.post.create({
            data: {
              ...data, organizationId, slug: post.slug,
              versions: { create: numbered(versions).map(([v, n]) => ({ ...v, versionNumber: n, status: versionStatus(v.isDraft) })) },
            },
          })).id;
        },
        async (e) => {
          postId = e.id;
          await tx.post.update({ where: { id: e.id }, data: { ...data, deletedAt: null } });
          await appendVersions(tx, 'post', e.id, versions);
        });
      if (postId) await linkTaxonomy(tx, organizationId, postId, post.categories, post.tags, report);
    }

    // --- Redirects and site settings (spec 039) ----------------------------------------
    for (const r of pkg.redirects) {
      const existing = await tx.redirect.findUnique({ where: { organizationId_from: { organizationId, from: r.from } } });
      await decide('redirects', existing,
        () => tx.redirect.create({ data: { organizationId, from: r.from, to: r.to ?? '', status: r.status ?? 301 } }),
        (e) => tx.redirect.update({ where: { id: e.id }, data: { to: r.to ?? '', status: r.status ?? 301, isActive: true } }));
    }
    // --- Forms (spec 053) -------------------------------------------------------------
    for (const f of pkg.forms) {
      const draft = (f.definition && typeof f.definition === 'object' ? f.definition : { fields: [] }) as Prisma.InputJsonValue;
      const parsedSettings = parseSettings(f.settings ?? {});
      if (!parsedSettings.success) report.warnings.push(`Form "${f.key}": invalid settings were not imported (${Object.keys(parsedSettings.errors).join(', ')})`);
      const settings = (parsedSettings.success ? parsedSettings.data : {}) as Prisma.InputJsonValue;
      let published = f.published?.definition ?? null;
      if (published && !validateDefinition(published as FormDefinition).ok) {
        report.warnings.push(`Form "${f.key}": its published definition is not valid, so it was not published`);
        published = null;
      }
      const existing = await tx.form.findUnique({ where: { organizationId_key: { organizationId, key: f.key } } });
      const status = published ? (f.status === 'closed' ? 'closed' : 'published') : 'draft';
      const publish = async (formId: string, current: number | null) => {
        if (!published) return { publishedVersion: current };
        const latest = current ? await tx.formVersion.findUnique({ where: { formId_version: { formId, version: current } } }) : null;
        if (latest && stableJson(latest.definition) === stableJson(published)) return { publishedVersion: current };
        const version = (current ?? 0) + 1;
        await tx.formVersion.create({ data: { formId, version, definition: published } });
        return { publishedVersion: version };
      };
      await decide('forms', existing,
        async () => {
          const created = await tx.form.create({ data: { organizationId, key: f.key, name: f.name, description: f.description ?? null, definition: draft, settings, status } });
          await tx.form.update({ where: { id: created.id }, data: await publish(created.id, null) });
        },
        async (e) => {
          await tx.form.update({
            where: { id: e.id },
            data: { name: f.name, description: f.description ?? null, definition: draft, settings, ...(published ? { status, ...(await publish(e.id, e.publishedVersion)) } : {}) },
          });
        });
    }

    if (content.site && Object.keys(content.site).length) {
      const current = await getStoredSite(organizationId, tx);
      await saveSite(organizationId, mergeImportedSite(current, content.site), tx);
    }

    // Spec 064: what only a complete package has (history, schedules, settings, integrations)
    const { history, ...withoutHistory } = pkg;
    await restoreCompleteSections(
      tx,
      organizationId,
      { ...withoutHistory, ...(history && content.history && { history: content.history }) },
      { mode, same: sameEnvironment, sibling, optIn, replacing, refMaps, encrypted: encryptedNames, sensitive },
      report
    );
    if (options.after) await options.after(tx, { rewrite: (value) => rewriteUrls(value, urlMap), remap: remapAll, report });
    if (goesLive.length) {
      const problems = (await problemsOf(organizationId, goesLive, tx)).flatMap((found, i) => found.map((p) => ({ item: goesLive[i]!.item, locale: goesLive[i]!.locale, ...p })));
      if (problems.length && !dryRun) throw new ContentRefusedError('Nothing was imported, because some published content does not fit its type', problems);
      if (problems.length) report.warnings.push(`This would be refused, because some published content does not fit its type: ${describeProblems(problems)}`);
    }
    if (keptCount) report.warnings.push(`${keptCount} item${keptCount === 1 ? '' : 's'} restricted to some visitors kept that restriction: this package says nothing about visitor access.`);
  };

  if (dryRun) {
    // Run every write, then roll back, so the report reflects exactly what would happen
    await prisma
      .$transaction(async (tx) => {
        await run(tx);
        throw new DryRunRollback();
      }, { timeout: 120_000 })
      .catch((e) => {
        if (!(e instanceof DryRunRollback)) throw e;
      });
  } else {
    await prisma.$transaction(run, { timeout: 120_000 });
    // A provider key was copied in: does the provider know this environment's webhook address? It usually does
    // not, since the key came with another environment's. Asked after the restore, never inside its transaction.
    const base = options.apiBase ?? process.env.API_PUBLIC_URL;
    const providers = [...new Set((report.opted ?? []).filter((o) => o.startsWith('provider_key:')).map((o) => o.split(':')[1]!))];
    for (const provider of providers) {
      if (!base || !isProvider(provider)) continue;
      const check = await checkProviderWebhook(organizationId, provider, base);
      await recordWebhookCheck(organizationId, provider, check);
      if (check.state !== 'registered') (report.to_finish ??= []).push(`${provider}: ${check.message}${check.blocks ? ` ${provider} cannot be switched on here until then.` : ''}`);
    }
  }
  // Spec 070: share cards are not in packages; they are drawn again from what was imported
  if (!dryRun) void requestShareCards(organizationId);
  return report;
}

class DryRunRollback extends Error {}

/**
 * Version numbers for the versions a new item starts with: 1, 2, … per language, the published version before
 * the draft made after it. (An item with a published version and unpublished changes has two per language.)
 */
function numbered<V extends { locale: string }>(versions: V[]): Array<[V, number]> {
  const next = new Map<string, number>();
  const draft = (v: V) => Number((v as { is_draft?: boolean; isDraft?: boolean }).is_draft ?? (v as { isDraft?: boolean }).isDraft ?? false);
  return [...versions].sort((a, b) => draft(a) - draft(b)).map((v) => {
    const n = (next.get(v.locale) ?? 0) + 1;
    next.set(v.locale, n);
    return [v, n];
  });
}

/** The item of a collection whose content has the same `slug` field as the package item's, if any. */
const ORIGIN_KEY = /^[A-Za-z0-9_-]{8,64}$/;
/** A package's origin key, when it is one */
const originOf = (entry: { origin_key?: unknown }): string | null => (typeof entry.origin_key === 'string' && ORIGIN_KEY.test(entry.origin_key) ? entry.origin_key : null);

async function findItemBySlug(tx: Tx, organizationId: string, collectionId: string, versions: Array<{ fields: Record<string, unknown> }>) {
  const slug = versions.map((v) => v.fields?.slug).find((x): x is string => typeof x === 'string' && x.trim() !== '');
  if (!slug) return null;
  const match = await tx.collectionItemVersion.findFirst({
    where: { fields: { path: ['slug'], equals: slug }, collectionItem: { organizationId, collectionId, deletedAt: null } },
    orderBy: { createdAt: 'desc' },
    select: { collectionItem: true },
  });
  return match?.collectionItem ?? null;
}

function mediaRow(organizationId: string, m: LoomworkPackage['media'][number], url: string, storageKey: string, originKey?: string | null) {
  return {
    sourceRef: m.ref,
    organizationId,
    ...(originKey && { originKey }),
    filename: m.filename,
    mimeType: m.mime_type,
    size: m.size,
    url,
    storageKey,
    width: m.width,
    height: m.height,
    duration: m.duration,
    metadata: m.metadata === null || m.metadata === undefined ? Prisma.DbNull : (m.metadata as Prisma.InputJsonValue),
    ...creditsFromPackage(m as unknown as Record<string, unknown>),
  };
}

/**
 * Storage key for a reference-only media entry. Kept as a non-resolvable placeholder so a later
 * inline export cannot pull an arbitrary object from the bucket by guessing a key in the package.
 */
function storageKeyFromUrl(url: string): string {
  return `external/${Buffer.from(url).toString('base64url').slice(0, 200)}`;
}

/** Add new versions (next version number per locale and draft flag) to existing content. */
/**
 * Adds the package's text as the newest version of something that exists. Text that is already the newest
 * version (same content, same draft flag) adds nothing: importing or syncing twice leaves one version, not two.
 * Returns how many versions were written.
 */
async function appendVersions(
  tx: Tx,
  kind: 'page' | 'post' | 'collectionItem',
  id: string,
  versions: Array<{ locale: string; isDraft: boolean } & Record<string, unknown>>
): Promise<number> {
  let written = 0;
  const same = (a: unknown, b: unknown) => stableJson(a ?? null) === stableJson(b ?? null);
  for (const v of versions) {
    const { locale, isDraft, ...rest } = v;
    if (kind === 'page') {
      const last = await tx.pageVersion.findFirst({ where: { pageId: id, locale }, orderBy: { versionNumber: 'desc' } });
      if (last && last.isDraft === isDraft && last.title === rest.title && same(last.fields, rest.fields ?? {}) && same(last.seo, seoData(rest.seo).seo)) continue;
      await tx.pageVersion.create({
        data: { pageId: id, locale, isDraft, versionNumber: (last?.versionNumber ?? 0) + 1, status: versionStatus(isDraft), title: rest.title as string, fields: json(rest.fields), ...seoData(rest.seo) },
      });
    } else if (kind === 'post') {
      const last = await tx.postVersion.findFirst({ where: { postId: id, locale }, orderBy: { versionNumber: 'desc' } });
      const columns = rest as Record<string, unknown>;
      if (last && last.isDraft === isDraft && Object.entries(columns).every(([column, value]) => same((last as unknown as Record<string, unknown>)[column], value))) continue;
      await tx.postVersion.create({
        data: { postId: id, locale, isDraft, versionNumber: (last?.versionNumber ?? 0) + 1, status: versionStatus(isDraft), ...(rest as { title: string; body: string }) },
      });
    } else {
      const last = await tx.collectionItemVersion.findFirst({ where: { collectionItemId: id, locale }, orderBy: { versionNumber: 'desc' } });
      if (last && last.isDraft === isDraft && same(last.fields, rest.fields ?? {}) && same(last.seo, seoData(rest.seo).seo)) continue;
      await tx.collectionItemVersion.create({
        data: { collectionItemId: id, locale, isDraft, versionNumber: (last?.versionNumber ?? 0) + 1, status: versionStatus(isDraft), fields: json(rest.fields), ...seoData(rest.seo) },
      });
    }
    written++;
  }
  return written;
}

async function linkTaxonomy(tx: Tx, organizationId: string, postId: string, categories: string[], tags: string[], report: ImportReport) {
  await tx.postCategory.deleteMany({ where: { postId } });
  await tx.postTag.deleteMany({ where: { postId } });
  for (const slug of categories) {
    const c = await tx.category.findUnique({ where: { slug_organizationId: { slug, organizationId } } });
    if (c) await tx.postCategory.create({ data: { postId, categoryId: c.id } });
    else report.warnings.push(`Category "${slug}" not found; not linked`);
  }
  for (const slug of tags) {
    const t = await tx.tag.findUnique({ where: { slug_organizationId: { slug, organizationId } } });
    if (t) await tx.postTag.create({ data: { postId, tagId: t.id } });
    else report.warnings.push(`Tag "${slug}" not found; not linked`);
  }
}
