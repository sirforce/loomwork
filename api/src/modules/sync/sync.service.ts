/**
 * Copy and sync between environments of one tenant (spec 078).
 *
 * Each environment answers for itself, with its own key:
 *   source  manifest()      what it holds (names and checksums)
 *   target  compare()       how that compares with what is here
 *   source  buildPackage()  the chosen things, with their history, schedules and review notes
 *   target  run()           preview (dry run) or apply
 *   source  recordSent()    its side of the record
 * Whoever holds both keys (the Admin UI, a script) carries the answers across. Nothing here reads another
 * environment's content, with one exception: a file's bytes, when the database says the file belongs to a
 * sibling environment (see `siblingMedia` in the import).
 *
 * What never moves: orders, form submissions, analytics, audit entries, keys, members, signing secrets,
 * payment provider settings, the site address. Stock stays the target's. A run sends no webhook, hook or
 * email per item: one refresh at the end.
 */
import { isTimeOfDay, isValidRecurringRule, isValidTimeZone, windowInOrder } from '../scheduling/zones.js';
import { Prisma, type ScheduleType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorHasRole as hasActorRole, cleanStoredActor, type Actor } from '../../shared/actor/index.js';
import { installationFingerprint, installationMac } from '../commerce/secret-box.js';
import { PRODUCTS_KEY } from '../commerce/catalog-template.js';
import { getStoredSite, saveSite } from '../seo/site.service.js';
import { invalidateFeedCache } from '../feeds/feeds.service.js';
import { WebhooksService } from '../webhooks/webhooks.service.js';
import type { SiteBanner, SiteSettings } from '../seo/seo.types.js';
import { exportPackage } from '../transfer/export.service.js';
import { definitionOf, sameDefinition } from '../content-model/library.js';
import { componentsFor } from '../transfer/components.js';
import { importPackage, type ImportTools } from '../transfer/import.service.js';
import { createBackup } from '../transfer/backup.service.js';
import { canonicalJson, sealPackage, verifyPackage } from '../transfer/manifest.js';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { ImportReport, LoomworkPackage, PackageCollectionItem, PackageHistoryVersion, PackagePage, PackagePost } from '../transfer/package.types.js';
import { bringModel, modelSection, type ModelChange, type SyncModel } from './content-model.js';
import { compareEntries, entriesOf, lookupsOf, SYNC_KINDS, type Baseline, type ComparedThing, type Lookups, type SyncEntry, type SyncEnvironment, type SyncManifest, type SyncState } from './manifest.js';

type Tx = Prisma.TransactionClient;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const date = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);
const SAFETY_BACKUP_DAYS = 30;
export const MAX_SYNC_ITEMS = 5000;

// ---------------------------------------------------------------- what is here

export async function environmentOf(organizationId: string): Promise<SyncEnvironment> {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { slug: true, name: true, externalId: true, tenantExternalId: true } });
  return { slug: org.slug, name: org.name, id: org.externalId, tenant: org.tenantExternalId, installation: installationFingerprint() };
}

/** What the other side is called in this side's records */
const peerOf = (env: Pick<SyncEnvironment, 'id' | 'slug'>) => env.id ?? env.slug;

interface Described { pkg: LoomworkPackage; entries: SyncEntry[]; lookups: Lookups; environment: SyncEnvironment }

async function describe(organizationId: string): Promise<Described> {
  const [pkg, environment] = await Promise.all([exportPackage(organizationId, { includeMedia: 'reference' }), environmentOf(organizationId)]);
  const lookups = lookupsOf(pkg);
  return { pkg, entries: entriesOf(pkg, lookups), lookups, environment };
}

export async function manifest(organizationId: string): Promise<SyncManifest> {
  const { entries, environment } = await describe(organizationId);
  return { format: 'loomwork-sync-manifest', version: 1, made_at: new Date().toISOString(), environment, entries };
}

// ---------------------------------------------------------------- checked input

const entrySchema = z.object({
  key: z.string().min(1).max(400),
  kind: z.enum(SYNC_KINDS),
  title: z.string().max(400),
  detail: z.string().max(600),
  status: z.string().max(40),
  natural: z.string().max(700).nullable(),
  checksum: z.string().regex(/^[0-9a-f]{24}$/),
  live: z.string().regex(/^[0-9a-f]{24}$/).nullable(),
  draft: z.string().regex(/^[0-9a-f]{24}$/).nullable(),
  parts: z.record(z.string().max(400), z.string().regex(/^[0-9a-f]{24}$/)),
  collection: z.string().max(200).optional(),
  uses: z.array(z.string().max(400)).max(5000),
});
const environmentSchema = z.object({ slug: z.string().min(1).max(200), name: z.string().max(300), id: z.string().max(200).nullable(), tenant: z.string().max(200).nullable(), installation: z.string().max(200) });
export const manifestSchema = z.object({
  format: z.literal('loomwork-sync-manifest'),
  version: z.literal(1),
  made_at: z.string().max(40),
  environment: environmentSchema,
  entries: z.array(entrySchema).max(200_000),
});

/** Only another environment of the same tenant, on this installation. Between tenants nothing is offered. */
function assertSibling(source: SyncEnvironment, here: SyncEnvironment): void {
  if (source.slug === here.slug) throw new ApiError({ status: 422, code: 'SAME_ENVIRONMENT', message: 'Source and target are the same environment.' });
  if (!here.tenant || !source.tenant || source.tenant !== here.tenant || source.installation !== here.installation) {
    throw new ApiError({ status: 422, code: 'NOT_A_SIBLING', message: 'Copy and sync work between environments of the same tenant on the same installation. For anything else, export a package and import it.' });
  }
}

// ---------------------------------------------------------------- compare

export interface CompareResult {
  source: SyncEnvironment;
  target: SyncEnvironment;
  last_synced_at: string | null;
  counts: Record<SyncState, number>;
  things: ComparedThing[];
}

/** A row that changes with every run into an environment: how a run knows another one finished meanwhile */
const RUN_MARK = '#run';
const runsSoFar = async (db: Pick<Tx, 'syncBaseline'>, organizationId: string): Promise<string> =>
  (await db.syncBaseline.findMany({ where: { organizationId, key: RUN_MARK }, select: { peer: true, mine: true }, orderBy: { peer: 'asc' } })).map((m) => `${m.peer}:${m.mine}`).join(',');

async function baselinesFor(organizationId: string, peer: string): Promise<{ rows: Baseline[]; last: Date | null }> {
  const rows = await prisma.syncBaseline.findMany({ where: { organizationId, peer, key: { not: RUN_MARK } }, select: { key: true, mine: true, theirs: true, syncedAt: true } });
  const last = rows.reduce<Date | null>((latest, r) => (!latest || r.syncedAt > latest ? r.syncedAt : latest), null);
  return { rows, last };
}

const STATES: SyncState[] = ['only_source', 'only_target', 'same', 'pending', 'source_changed', 'target_changed', 'conflict', 'different'];
const countStates = (things: ComparedThing[]) => Object.fromEntries(STATES.map((s) => [s, things.filter((t) => t.state === s).length])) as Record<SyncState, number>;

/** How the source's manifest compares with this environment. Changes nothing. */
export async function compare(organizationId: string, source: SyncManifest): Promise<CompareResult> {
  const here = await describe(organizationId);
  assertSibling(source.environment, here.environment);
  const { rows, last } = await baselinesFor(organizationId, peerOf(source.environment));
  const things = compareEntries(source.entries, here.entries, rows);
  return { source: source.environment, target: here.environment, last_synced_at: last?.toISOString() ?? null, counts: countStates(things), things };
}

// ---------------------------------------------------------------- the source's package

export interface SyncNote {
  key: string;
  ref: string;
  type: string;
  body: string;
  status: string;
  locale: string | null;
  version: number | null;
  anchor: { field: string; block?: string } | null;
  author: unknown;
  resolved_by: unknown;
  mentions: string[];
  resolved_at: string | null;
  edited_at: string | null;
  created_at: string;
  replies: Array<{ ref: string; body: string; author: unknown; mentions: string[]; edited_at: string | null; created_at: string }>;
}
export interface SyncSchedule {
  key: string;
  status: string;
  next_execution_at: string | null;
  schedule_type: string;
  publish_at: string | null;
  unpublish_at: string | null;
  recurring_rule: unknown;
  window_start: string | null;
  window_end: string | null;
  timezone: string;
}
export interface SyncSection {
  version: 1;
  environment: SyncEnvironment;
  /** What was asked for, and what came along because a chosen thing refers to it and the target has none */
  selected: string[];
  added: string[];
  entries: SyncEntry[];
  /** Collection key -> the source's number of an item -> its origin key */
  refs: Record<string, Record<string, string>>;
  history: Record<string, PackageHistoryVersion[]>;
  schedules: SyncSchedule[];
  notes: SyncNote[];
  site: { theme?: unknown; banners?: SiteBanner[] };
  /** Spec 079: renamed keys of the types and components in the package */
  model?: SyncModel;
  made_at: string;
  /** Made by this installation over the package and everything above: a run takes nothing it cannot check */
  signature: string;
}

export const packageRequestSchema = z.object({
  /** Keys from the manifest */
  items: z.array(z.string().min(1).max(400)).max(MAX_SYNC_ITEMS),
  /** Keys the target already has: things the chosen ones refer to come along only when they are not among these */
  have: z.array(z.string().min(1).max(400)).max(200_000).optional(),
});

const CONTENT = new Set(['page', 'post', 'item']);
const originOf = (key: string) => key.slice(key.indexOf(':') + 1);

/** The chosen things as a package, and beside it what a package does not carry between environments. */
export async function buildPackage(organizationId: string, request: z.infer<typeof packageRequestSchema>, actor: Actor): Promise<{ package: LoomworkPackage; sync: SyncSection }> {
  const { pkg, entries, environment } = await describe(organizationId);
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const unknown = request.items.filter((k) => !byKey.has(k));
  if (unknown.length) throw ApiError.validationError({ items: [`Not in this environment: ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? ` and ${unknown.length - 5} more` : ''}`] });
  const admin = hasActorRole(actor, 'ADMIN');
  if (!admin) assertSingleCopy(request.items.map((k) => byKey.get(k)!));

  // What the chosen things refer to comes along when the target has none of it (and so on from those)
  const have = new Set(request.have ?? []);
  const chosen = new Set(request.items);
  const added: string[] = [];
  const queue = [...chosen];
  while (queue.length) {
    const entry = byKey.get(queue.pop()!);
    for (const used of entry?.uses ?? []) {
      if (chosen.has(used) || !byKey.has(used)) continue;
      const kind = byKey.get(used)!.kind;
      const needed = CONTENT.has(kind) || kind === 'component';
      if (kind === 'media' || kind === 'author' || (needed && !have.has(used))) {
        chosen.add(used);
        if (needed) added.push(used);
        queue.push(used);
      }
    }
  }
  if (chosen.size > MAX_SYNC_ITEMS * 4) throw ApiError.validationError({ items: ['Too many things at once: sync in parts'] });

  const has = (kind: string, name: string | undefined | null) => !!name && chosen.has(`${kind}:${name}`);
  const pages = pkg.pages.filter((p) => has('page', p.origin_key));
  const posts = pkg.posts.filter((p) => has('post', p.origin_key));
  const items = pkg.collection_items.filter((i) => has('item', i.origin_key));
  const docs = (pkg.docs ?? []).filter((w) => pages.some((p) => p.doc?.workspace === w.key));
  const page_types = pkg.page_types.filter((t) => has('page_type', t.slug) || pages.some((p) => p.page_type === t.slug));
  const carried = new Set(componentsFor(pkg.components, page_types));
  const components = (pkg.components ?? []).filter((c) => has('component', c.key) || carried.has(c));
  const out: LoomworkPackage = {
    format: pkg.format,
    version: pkg.version,
    exported_at: pkg.exported_at,
    source: pkg.source,
    scope: { kind: 'selection', items: [...chosen] },
    // A type that a chosen thing needs is in the package; whether the target's own copy is changed is the run's call
    page_types,
    ...(components.length > 0 && { components }),
    collections: pkg.collections.filter((c) => has('collection', c.key) || items.some((i) => i.collection === c.key)),
    authors: pkg.authors.filter((a) => has('author', a.slug)),
    categories: pkg.categories.filter((c) => posts.some((p) => p.categories.includes(c.slug))),
    tags: pkg.tags.filter((t) => posts.some((p) => p.tags.includes(t.slug))),
    pages,
    posts,
    collection_items: items,
    media: pkg.media.filter((m) => has('media', m.origin_key)),
    redirects: pkg.redirects.filter((r) => has('redirect', r.from)),
    forms: pkg.forms.filter((f) => has('form', f.key)),
    ...(docs.length && { docs }),
  };

  const refs: Record<string, Record<string, string>> = {};
  for (const i of pkg.collection_items) if (i.origin_key) (refs[i.collection] ??= {})[String(i.ref)] = i.origin_key;

  // History, schedules and review notes of the chosen content, by the thing's key
  const idsOf = async <R extends { id: string; originKey: string }>(rows: Promise<R[]>, kind: string) => new Map((await rows).map((r) => [r.id, `${kind}:${r.originKey}`]));
  const live = { organizationId, deletedAt: null };
  const pageRows = await prisma.page.findMany({ where: { ...live, originKey: { in: pages.map((p) => p.origin_key!) } }, include: { versions: { orderBy: { versionNumber: 'asc' } } } });
  const postRows = await prisma.post.findMany({ where: { ...live, originKey: { in: posts.map((p) => p.origin_key!) } }, include: { versions: { orderBy: { versionNumber: 'asc' } } } });
  const itemRows = await prisma.collectionItem.findMany({ where: { ...live, originKey: { in: items.map((i) => i.origin_key!) } }, include: { versions: { orderBy: { versionNumber: 'asc' } } } });
  const keyById = new Map([
    ...(await idsOf(Promise.resolve(pageRows), 'page')),
    ...(await idsOf(Promise.resolve(postRows), 'post')),
    ...(await idsOf(Promise.resolve(itemRows), 'item')),
  ]);
  const history: Record<string, PackageHistoryVersion[]> = {};
  const common = (v: { versionNumber: number; locale: string; isDraft: boolean; status: string; createdAt: Date; changeSummary: string | null; changedFields: string[]; seo?: unknown }) => ({
    version: v.versionNumber, locale: v.locale, is_draft: v.isDraft, status: v.status, created_at: v.createdAt.toISOString(), change_summary: v.changeSummary, changed_fields: v.changedFields,
    ...(v.seo !== null && v.seo !== undefined && { seo: v.seo }),
  });
  for (const p of pageRows) history[`page:${p.originKey}`] = p.versions.map((v) => ({ ...common(v), title: v.title, fields: (v.fields ?? {}) as Obj }));
  for (const p of postRows) {
    history[`post:${p.originKey}`] = p.versions.map((v) => ({ ...common(v), title: v.title, body: v.body, summary: v.summary, featured_image: v.featuredImage, featured_image_alt: v.featuredImageAlt, seo_title: v.seoTitle, seo_description: v.seoDescription }));
  }
  for (const i of itemRows) history[`item:${i.originKey}`] = i.versions.map((v) => ({ ...common(v), fields: (v.fields ?? {}) as Obj }));

  const ids = [...keyById.keys()];
  // An Editor's copy brings the draft and the notes, never a schedule (spec 078 §5.4)
  const scheduleRows = admin && ids.length ? await prisma.contentSchedule.findMany({ where: { organizationId, contentId: { in: ids }, status: { in: ['PENDING', 'ACTIVE', 'INACTIVE'] } }, orderBy: { createdAt: 'asc' } }) : [];
  const noteRows = ids.length ? await prisma.contentNote.findMany({ where: { organizationId, contentId: { in: ids } }, include: { replies: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }) : [];

  const site = pkg.site ?? {};
  const banners = (site.banners ?? []).filter((b) => has('banner', b.id));
  const unsigned: Omit<SyncSection, 'signature'> = {
    version: 1,
    environment,
    selected: request.items,
    added,
    entries: entries.filter((e) => chosen.has(e.key)),
    refs,
    history,
    schedules: scheduleRows.map((s) => ({
      key: keyById.get(s.contentId)!, status: s.status, next_execution_at: s.nextExecutionAt?.toISOString() ?? null, schedule_type: s.scheduleType, publish_at: s.publishAt?.toISOString() ?? null, unpublish_at: s.unpublishAt?.toISOString() ?? null,
      recurring_rule: s.recurringRule ?? null, window_start: s.windowStart, window_end: s.windowEnd, timezone: s.timezone,
    })),
    notes: noteRows.map((n) => ({
      key: keyById.get(n.contentId)!, ref: n.originKey, type: n.type, body: n.body, status: n.status, locale: n.locale, version: n.versionNumber,
      anchor: n.anchorField ? { field: n.anchorField, ...(n.anchorBlock && { block: n.anchorBlock }) } : null,
      author: n.author, resolved_by: n.resolvedBy, mentions: n.mentions,
      resolved_at: n.resolvedAt?.toISOString() ?? null, edited_at: n.editedAt?.toISOString() ?? null, created_at: n.createdAt.toISOString(),
      replies: n.replies.map((r) => ({ ref: r.originKey, body: r.body, author: r.author, mentions: r.mentions, edited_at: r.editedAt?.toISOString() ?? null, created_at: r.createdAt.toISOString() })),
    })),
    site: { ...(chosen.has('theme') && site.theme && { theme: site.theme }), ...(banners.length && { banners }) },
    model: await modelSection(prisma, organizationId, out),
    made_at: new Date().toISOString(),
  };
  const sealed = sealPackage(out, { environmentId: environment.id, tenantId: environment.tenant, installation: environment.installation });
  // Signed as it will arrive: through JSON
  const sync = JSON.parse(JSON.stringify(unsigned)) as Omit<SyncSection, 'signature'>;
  return { package: sealed, sync: { ...sync, signature: signatureOf(sealed.manifest?.package_sha256, sync) } };
}

const PACKAGE_HOURS = 24;
function signatureOf(packageSha: unknown, sync: Omit<SyncSection, 'signature'> | Record<string, unknown>): string {
  return installationMac('sync-package', canonicalJson({ package: typeof packageSha === 'string' ? packageSha : '', sync }));
}

/**
 * The package and what came beside it are what this installation's `package` route made, unchanged, and not
 * long ago. Whoever holds only the target's key cannot make one: this is what lets the target believe that the
 * caller was allowed to read the source, and that the names on review notes are the ones the source has.
 */
function assertFromSource(input: RunInput): void {
  const refuse = (why: string) => new ApiError({ status: 422, code: 'PACKAGE_NOT_FROM_SOURCE', message: `${why} Ask the source environment's package route for a new one and send it unchanged.` });
  const { signature, ...sync } = input.sync;
  const pkg = input.package as unknown as LoomworkPackage;
  const sha = pkg.manifest?.package_sha256;
  const expected = Buffer.from(signatureOf(sha, sync), 'hex');
  const given = /^[0-9a-f]{64}$/.test(signature) ? Buffer.from(signature, 'hex') : Buffer.alloc(0);
  if (typeof sha !== 'string' || given.length !== expected.length || !timingSafeEqual(given, expected)) throw refuse('This package was not made by this installation, or was changed after it was made.');
  // A package without a manifest to check against proves nothing about its content
  const verified = verifyPackage(pkg);
  if (Number(pkg.version) !== 2 || !verified.verifiable || !verified.ok) throw refuse('This package does not match its checksums.');
  const made = Date.parse(sync.made_at);
  if (!Number.isFinite(made) || Date.now() - made > PACKAGE_HOURS * 3_600_000 || made - Date.now() > 300_000) throw refuse(`A package is good for ${PACKAGE_HOURS} hours.`);
}

/** What someone who is not an Admin may copy: one page, post or item (what it refers to comes along). */
function assertSingleCopy(entries: SyncEntry[]): void {
  if (entries.length !== 1 || !CONTENT.has(entries[0]!.kind)) {
    throw new ApiError({ status: 403, code: 'ADMIN_REQUIRED', message: 'An Editor can copy one page, post or collection item at a time. Syncing more, or settings, needs an Admin.' });
  }
}

// ---------------------------------------------------------------- run

const syncSectionSchema = z.object({
  version: z.literal(1),
  environment: environmentSchema,
  selected: z.array(z.string().max(400)).max(MAX_SYNC_ITEMS),
  added: z.array(z.string().max(400)).max(MAX_SYNC_ITEMS * 4),
  entries: z.array(entrySchema).max(MAX_SYNC_ITEMS * 5),
  refs: z.record(z.string().max(200), z.record(z.string().regex(/^\d{1,12}$/), z.string().max(64))),
  history: z.record(z.string().max(400), z.array(z.record(z.string(), z.unknown())).max(10_000)),
  schedules: z.array(z.record(z.string(), z.unknown())).max(50_000),
  notes: z.array(z.record(z.string(), z.unknown())).max(100_000),
  site: z.object({ theme: z.unknown().optional(), banners: z.array(z.record(z.string(), z.unknown())).max(200).optional() }),
  model: z.object({
    components: z.array(z.string().max(100)).max(10_000),
    renames: z.array(z.object({ origin_key: z.string().max(64), kind: z.string().max(20), key: z.string().max(300), renamed_from: z.string().max(100).nullable(), renames: z.record(z.string().max(500), z.string().max(100)), created_at: z.string().max(40) })).max(50_000),
  }).optional(),
  made_at: z.string().max(40),
  signature: z.string().max(64),
});

export const runSchema = z.object({
  package: z.record(z.string(), z.unknown()),
  sync: syncSectionSchema,
  /** The source's whole manifest: needed to remove anything, and for `replace_all` */
  manifest: manifestSchema.optional(),
  /** `draft`: what arrives waits as a draft over what is live here. `keep`: it arrives as it is in the source. */
  arrive: z.enum(['draft', 'keep']).optional(),
  /** Keys of things that are only here, to remove */
  remove: z.array(z.string().min(1).max(400)).max(MAX_SYNC_ITEMS).optional(),
  /** Make this environment a mirror of the source: everything that is only here is removed */
  replace_all: z.boolean().optional(),
  /**
   * Make this environment a mirror of the source for these kinds only: what of them is only here is removed.
   * (`replace_all` is every kind at once.)
   */
  replace: z.array(z.enum(['page', 'post', 'item', 'media', 'redirect', 'banner'])).max(6).optional(),
  /** For things changed here since the last sync: `source` puts the source's text over it, `target` leaves it */
  resolutions: z.record(z.string().max(400), z.enum(['source', 'target'])).optional(),
  /** Keys of content whose schedules lie in the past and should be brought anyway (they run at once) */
  run_past_schedules: z.array(z.string().max(400)).max(MAX_SYNC_ITEMS).optional(),
  dry_run: z.boolean().optional(),
  /** This environment's slug, typed: required for anything but a dry run */
  confirm: z.string().max(200).optional(),
  safety_backup: z.boolean().optional(),
});
export type RunInput = z.infer<typeof runSchema>;

export interface SyncReport {
  dry_run: boolean;
  source: SyncEnvironment;
  target: SyncEnvironment;
  arrive: 'draft' | 'keep';
  created: string[];
  updated: string[];
  /** In the package and already the same here, or already waiting here as a draft */
  unchanged: string[];
  /** Changed here since the last sync and left as they are, because that was chosen */
  left: string[];
  removed: string[];
  /** Asked to be removed and kept, with the reason */
  kept: Array<{ key: string; reason: string }>;
  paired: string[];
  history: number;
  schedules: { brought: number; past: string[] };
  notes: number;
  commerce: {
    price_changes: Array<{ product: string; sku: string; from: number | null; to: number | null; currency: string | null }>;
    stock_kept: number;
    new_variants: Array<{ product: string; sku: string; stock: number | null }>;
    /** Changed products that have orders here */
    with_orders: Array<{ product: string; skus: string[] }>;
    /** Removed products that paid, unfulfilled orders here still hold */
    removed_with_orders: Array<{ product: string; skus: string[] }>;
  };
  warnings: string[];
  /** Spec 079: what a component, page type or collection that arrives does to the content that is here */
  content_model: ModelChange[];
  safety_backup?: { id: string; label: string; expires_at: string };
  import: Pick<ImportReport, 'created' | 'updated' | 'skipped'>;
  /** What the source needs to keep its side of the record: send it to the source's `record` route */
  record?: RecordInput;
}

export const recordSchema = z.object({
  peer: environmentSchema,
  arrive: z.enum(['draft', 'keep']),
  entries: z.array(z.object({ key: z.string().max(400), mine: z.string().regex(/^[0-9a-f]{24}$/), theirs: z.string().regex(/^[0-9a-f]{24}$/) })).max(MAX_SYNC_ITEMS * 5),
  counts: z.object({ created: z.number().int().min(0), updated: z.number().int().min(0), removed: z.number().int().min(0) }),
});
export type RecordInput = z.infer<typeof recordSchema>;

type AnyContent = (PackagePage | PackagePost | PackageCollectionItem) & { origin_key?: string };
const newestPerLocale = <V extends { locale: string; is_draft: boolean }>(versions: V[], prefer: 'live' | 'draft'): V[] => {
  const by = new Map<string, V>();
  for (const v of [...versions].sort((a, b) => (prefer === 'live' ? Number(b.is_draft) - Number(a.is_draft) : Number(a.is_draft) - Number(b.is_draft)))) by.set(v.locale, v);
  return [...by.values()];
};

interface Variant { sku?: unknown; stock?: unknown; price?: unknown; currency?: unknown }
const variantsOf = (fields: unknown): Variant[] => (isObj(fields) && Array.isArray(fields.variants) ? fields.variants.filter(isObj) : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export async function run(organizationId: string, input: RunInput, actor: Actor): Promise<SyncReport> {
  // Read before anything is compared: if it has changed when the writing starts, the comparison is stale
  const runsAtStart = await runsSoFar(prisma, organizationId);
  const here = await describe(organizationId);
  const source = input.sync.environment;
  assertSibling(source, here.environment);
  const from = (input.package as { manifest?: { source?: { tenant_id?: unknown; installation?: unknown } } }).manifest?.source;
  if (from?.tenant_id !== here.environment.tenant || from?.installation !== here.environment.installation) assertSibling({ ...source, tenant: null }, here.environment);

  assertFromSource(input);
  const dryRun = input.dry_run === true;
  const admin = hasActorRole(actor, 'ADMIN');
  const arrive = input.arrive ?? 'draft';
  const removing = (input.remove?.length ?? 0) > 0 || input.replace_all === true || (input.replace?.length ?? 0) > 0;
  const entries = input.sync.entries as SyncEntry[];
  if (!admin) {
    assertSingleCopy(entries.filter((e) => input.sync.selected.includes(e.key)));
    if (input.sync.selected.length !== 1 || removing || arrive !== 'draft' || input.run_past_schedules?.length) {
      throw new ApiError({ status: 403, code: 'ADMIN_REQUIRED', message: 'An Editor can copy one page, post or collection item, and it arrives as a draft. Anything else needs an Admin.' });
    }
  }
  if (!dryRun && input.confirm !== here.environment.slug) {
    throw new ApiError({ status: 422, code: 'CONFIRMATION_REQUIRED', message: `To change this environment, send "confirm" with its slug: ${here.environment.slug}` });
  }
  if (removing && !input.manifest) throw ApiError.validationError({ manifest: ["Removing needs the source's whole manifest, so that nothing the source still has is removed"] });
  if (input.manifest && (input.manifest.environment.slug !== source.slug || input.manifest.environment.tenant !== source.tenant)) throw ApiError.validationError({ manifest: ['The manifest is of another environment than the package'] });

  const peer = peerOf(source);
  const { rows: baselines } = await baselinesFor(organizationId, peer);
  // Everything the source has when we know it, else what the package holds: enough to pair and to tell states
  const compared = compareEntries((input.manifest?.entries as SyncEntry[] | undefined) ?? entries, here.entries, baselines);
  const stateOf = new Map(compared.map((c) => [c.key, c]));
  const inPackage = new Set(entries.map((e) => e.key));

  // --- Changed here since the last sync: each needs a choice (spec 078 §5.5) -----
  const undecided = entries.filter((e) => ['conflict', 'target_changed'].includes(stateOf.get(e.key)?.state ?? '') && !input.resolutions?.[e.key]);
  if (undecided.length) {
    throw new ApiError({
      status: 409, code: 'SYNC_CONFLICTS',
      message: `${undecided.length} ${undecided.length === 1 ? 'thing was' : 'things were'} changed here since the last sync. Choose for each: "source" to put the source's text over it, "target" to leave it.`,
      details: { conflicts: undecided.slice(0, 200).map((e) => ({ key: e.key, title: e.title, state: stateOf.get(e.key)!.state, changed: stateOf.get(e.key)!.changed })) },
    });
  }

  const report: SyncReport = {
    dry_run: dryRun, source, target: here.environment, arrive,
    created: [], updated: [], unchanged: [], left: [], removed: [], kept: [], paired: [], history: 0, schedules: { brought: 0, past: [] }, notes: 0,
    commerce: { price_changes: [], stock_kept: 0, new_variants: [], with_orders: [], removed_with_orders: [] }, warnings: [], content_model: [],
    import: { created: {} as ImportReport['created'], updated: {} as ImportReport['updated'], skipped: {} as ImportReport['skipped'] },
  };

  // The manifest is not signed; the entries of the package are. Where both speak of a thing they must agree
  if (input.manifest) {
    const said = new Map(input.manifest.entries.map((e) => [e.key, e.checksum]));
    const off = entries.filter((e) => said.get(e.key) !== e.checksum);
    if (off.length) throw new ApiError({ status: 409, code: 'SOURCE_CHANGED', message: `The source changed between the comparison and the package (${off.length} ${off.length === 1 ? 'thing' : 'things'}). Compare again, then run.` });
  }

  // --- What to do with each thing of the package --------------------------------
  const hereKeys = new Set(here.entries.map((e) => e.key));
  /** The key the thing has here: its own, or the one the comparison paired it with. Null when it is not here. */
  const existing = (key: string) => stateOf.get(key)?.target_key ?? (hereKeys.has(key) ? key : null);
  const skip = new Set<string>();
  const leftAlone = new Set<string>();
  for (const e of entries) {
    const c = stateOf.get(e.key);
    if (c?.paired_by) report.paired.push(e.key);
    // "New here" is what this environment says, not what a comparison was told
    if (!existing(e.key)) report.created.push(e.key);
    else if (!c || c.state === 'same' || (c.state === 'pending' && arrive === 'draft')) {
      report.unchanged.push(e.key);
      // A thing paired by name still goes through the import once, to take the source's key
      if (!c?.paired_by) skip.add(e.key);
    } else if (input.resolutions?.[e.key] === 'target') {
      report.left.push(e.key);
      skip.add(e.key);
      leftAlone.add(e.key);
    } else report.updated.push(e.key);
  }

  const pkg = structuredClone(input.package) as unknown as LoomworkPackage;
  const selected = new Set(input.sync.selected);
  const targetPages = new Map(here.pkg.pages.map((p) => [`page:${p.origin_key}`, p]));
  const targetPosts = new Map(here.pkg.posts.map((p) => [`post:${p.origin_key}`, p]));
  const targetItems = new Map(here.pkg.collection_items.map((i) => [`item:${i.origin_key}`, i]));

  // A name that is in use here by something else (the trash included) cannot be given to a new thing
  const newPages = (pkg.pages ?? []).filter((p) => !p.doc && report.created.includes(`page:${p.origin_key}`));
  const newPosts = (pkg.posts ?? []).filter((p) => report.created.includes(`post:${p.origin_key}`));
  const takenPages = newPages.length ? await prisma.page.findMany({ where: { organizationId, slug: { in: newPages.map((p) => p.slug) } }, select: { slug: true, deletedAt: true } }) : [];
  const takenPosts = newPosts.length ? await prisma.post.findMany({ where: { organizationId, slug: { in: newPosts.map((p) => p.slug) } }, select: { slug: true, deletedAt: true } }) : [];
  if (takenPages.length || takenPosts.length) {
    const names = [...takenPages.map((p) => `page "${p.slug}"${p.deletedAt ? ' (in the trash)' : ''}`), ...takenPosts.map((p) => `post "${p.slug}"${p.deletedAt ? ' (in the trash)' : ''}`)];
    throw new ApiError({
      status: 409, code: 'NAME_TAKEN',
      message: `This environment already has ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''} under the same address, and it is not the same thing. Rename or remove it here (empty the trash if it is there), then compare again.`,
    });
  }

  // The source's schemas say which fields are references, also for a type that is not written here
  const sourceSchemas = {
    pageTypes: Object.fromEntries((pkg.page_types ?? []).map((t) => [t.slug, t.schema])),
    collections: Object.fromEntries((pkg.collections ?? []).map((c) => [c.key, c.schema])),
  };
  const schemaByKey = new Map<string, unknown>([
    ...(pkg.pages ?? []).map((p): [string, unknown] => [`page:${p.origin_key}`, p.page_type ? sourceSchemas.pageTypes[p.page_type] : undefined]),
    ...(pkg.collection_items ?? []).map((i): [string, unknown] => [`item:${i.origin_key}`, sourceSchemas.collections[i.collection]]),
  ]);

  // Documentation: a workspace and its versions are structure, as types are. An Editor's copy never makes one.
  if (!admin) {
    const places = new Set((here.pkg.docs ?? []).flatMap((w) => w.versions.map((v) => `${w.key}/${v.label}`)));
    const missing = (pkg.pages ?? []).filter((p) => p.doc && !places.has(`${p.doc.workspace}/${p.doc.version}`)).map((p) => `${p.doc!.workspace} ${p.doc!.version}`);
    if (missing.length) throw new ApiError({ status: 403, code: 'ADMIN_REQUIRED', message: `This environment has no documentation version ${[...new Set(missing)].join(', ')}. An Admin has to sync that first.` });
    delete (pkg as { docs?: unknown }).docs;
  }

  // Types, collections and authors that are here already change only when they were chosen, by an Admin
  const keepMine = (kind: string, name: string) => hereKeys.has(`${kind}:${name}`) && !(admin && selected.has(`${kind}:${name}`) && !leftAlone.has(`${kind}:${name}`));
  const missingTypes = [
    ...(pkg.page_types ?? []).filter((t) => !hereKeys.has(`page_type:${t.slug}`)).map((t) => `page type "${t.slug}"`),
    ...(pkg.collections ?? []).filter((c) => !hereKeys.has(`collection:${c.key}`)).map((c) => `collection "${c.key}"`),
  ];
  if (!admin && missingTypes.length) {
    throw new ApiError({ status: 403, code: 'ADMIN_REQUIRED', message: `This environment has no ${missingTypes.join(', ')}. An Admin has to sync that first: an Editor's copy never adds or changes a type.` });
  }
  pkg.page_types = (pkg.page_types ?? []).filter((t) => !keepMine('page_type', t.slug));
  pkg.collections = (pkg.collections ?? []).filter((c) => !keepMine('collection', c.key));
  const source_components = pkg.components ?? [];
  const forTypes = new Set(componentsFor(source_components, pkg.page_types));
  const bringing = admin ? source_components.filter((c) => (hereKeys.has(`component:${c.key}`) ? !keepMine('component', c.key) : forTypes.has(c) || inPackage.has(`component:${c.key}`))) : [];
  const mineNow = new Map((here.pkg.components ?? []).map((c) => [c.key, definitionOf(c)]));
  const kept = [...forTypes].filter((c) => !bringing.includes(c) && mineNow.has(c.key) && !sameDefinition(c, mineNow.get(c.key))).map((c) => `"${c.key}"`);
  if (kept.length) report.warnings.push(`${kept.length === 1 ? 'The component' : 'The components'} ${kept.join(', ')} ${kept.length === 1 ? 'differs here and was' : 'differ here and were'} not chosen: the page types that arrive use what is here. Choose ${kept.length === 1 ? 'it' : 'them'} too to bring the source's.`);
  delete (pkg as { components?: unknown }).components;
  pkg.authors = (pkg.authors ?? []).filter((a) => !keepMine('author', a.slug));
  const mine = { categories: new Set((here.pkg.categories ?? []).map((c) => c.slug)), tags: new Set((here.pkg.tags ?? []).map((t) => t.slug)) };
  pkg.categories = (pkg.categories ?? []).filter((c) => !mine.categories.has(c.slug));
  pkg.tags = (pkg.tags ?? []).filter((t) => !mine.tags.has(t.slug));
  pkg.forms = admin ? (pkg.forms ?? []).filter((f) => !skip.has(`form:${f.key}`)) : [];
  pkg.redirects = admin ? (pkg.redirects ?? []).filter((r) => !skip.has(`redirect:${r.from}`)) : [];
  pkg.media = (pkg.media ?? []).map(({ data: _bytes, ...m }) => m);
  delete (pkg as { site?: unknown }).site;
  delete (pkg as { history?: unknown }).history;
  delete (pkg as { settings?: unknown }).settings;
  delete (pkg as { integrations?: unknown }).integrations;
  delete (pkg as { schedules?: unknown }).schedules;
  delete (pkg as { notes?: unknown }).notes;
  delete (pkg as { encrypted?: unknown }).encrypted;

  // --- Stock stays the target's; prices are listed (spec 078 §6) -----------------
  const openSkus = new Map<string, number>();
  if ((pkg.collection_items ?? []).some((i) => i.collection === PRODUCTS_KEY) || removing) {
    const orders = await prisma.order.findMany({ where: { organizationId }, select: { lines: true, status: true, fulfillmentStatus: true } });
    for (const o of orders) for (const line of Array.isArray(o.lines) ? o.lines : []) if (isObj(line) && typeof line.sku === 'string') openSkus.set(line.sku, (openSkus.get(line.sku) ?? 0) + (o.status === 'paid' && o.fulfillmentStatus === 'unfulfilled' ? 1 : 0));
  }
  for (const item of pkg.collection_items ?? []) {
    const key = `item:${item.origin_key}`;
    if (item.collection !== PRODUCTS_KEY || skip.has(key)) continue;
    const there = targetItems.get(existing(key) ?? '');
    const name = entries.find((e) => e.key === key)?.title ?? key;
    const stockHere = new Map<string, unknown>();
    const priceHere = new Map<string, number | null>();
    // What is live is what is sold: its stock is the stock (a draft's only where nothing is live)
    for (const v of newestPerLocale(there?.versions ?? [], 'live')) for (const variant of variantsOf(v.fields)) if (typeof variant.sku === 'string' && !stockHere.has(variant.sku)) stockHere.set(variant.sku, variant.stock ?? null);
    for (const v of newestPerLocale(there?.versions ?? [], 'live')) for (const variant of variantsOf(v.fields)) if (typeof variant.sku === 'string' && !priceHere.has(variant.sku)) priceHere.set(variant.sku, num(variant.price));
    const seen = new Set<string>();
    for (const v of item.versions) {
      for (const variant of variantsOf(v.fields)) {
        if (typeof variant.sku !== 'string') continue;
        const first = !seen.has(variant.sku);
        seen.add(variant.sku);
        if (there && stockHere.has(variant.sku)) {
          variant.stock = stockHere.get(variant.sku);
          if (first) {
            report.commerce.stock_kept++;
            const was = priceHere.get(variant.sku) ?? null;
            if (was !== num(variant.price)) report.commerce.price_changes.push({ product: name, sku: variant.sku, from: was, to: num(variant.price), currency: typeof variant.currency === 'string' ? variant.currency : null });
          }
        } else if (first && there) report.commerce.new_variants.push({ product: name, sku: variant.sku, stock: num(variant.stock) });
      }
    }
    const ordered = [...seen].filter((sku) => openSkus.has(sku));
    if (there && ordered.length && report.updated.includes(key)) report.commerce.with_orders.push({ product: name, skus: ordered });
  }

  // --- How content arrives (spec 078 §5.2) --------------------------------------
  const arriving = <T extends AnyContent>(list: T[] | undefined, kind: string, targets: Map<string, AnyContent>): T[] =>
    (list ?? []).filter((e) => !skip.has(`${kind}:${e.origin_key}`)).map((e) => {
      const there = targets.get(existing(`${kind}:${e.origin_key}`) ?? '');
      if (arrive === 'keep') return e;
      // As a draft: the source's published text (its draft where it was never published), waiting here
      const versions = newestPerLocale(e.versions as Array<{ locale: string; is_draft: boolean }>, 'live').map((v) => ({ ...v, is_draft: true }));
      if (there) {
        // Only the text waits as a draft. Everything that would take effect at once stays as it is here: the
        // address, the type, the place in the documentation, who may read it, a post's author and terms.
        const stays = Object.fromEntries(['slug', 'page_type', 'doc', 'author', 'categories', 'tags'].filter((k) => k in there).map((k) => [k, (there as unknown as Obj)[k]]));
        return { ...e, ...stays, status: there.status, published_at: there.published_at, access: there.access, versions } as unknown as T;
      }
      return { ...e, status: 'draft', published_at: null, versions } as unknown as T;
    });
  pkg.pages = arriving(pkg.pages, 'page', targetPages);
  pkg.posts = arriving(pkg.posts, 'post', targetPosts);
  pkg.collection_items = arriving(pkg.collection_items, 'item', targetItems);
  if (arrive === 'draft') {
    const waiting = entries.filter((e) => CONTENT.has(e.kind) && e.live && e.draft && !skip.has(e.key)).length;
    if (waiting) report.warnings.push(`${waiting} ${waiting === 1 ? 'thing has' : 'things have'} an unpublished draft in the source. Content arrives here as a draft of what is published there; those newer drafts stay in the source until they are published.`);
  }
  if (arrive === 'draft') {
    const atOnce = entries.filter((e) => !skip.has(e.key) && !CONTENT.has(e.kind) && e.kind !== 'media' && e.kind !== 'author' && selected.has(e.key)).length;
    if (atOnce) report.warnings.push(`${atOnce} ${atOnce === 1 ? 'thing that is' : 'things that are'} not a page, post or item (forms, redirects, banners, the theme, types, collections, components) ${atOnce === 1 ? 'takes' : 'take'} effect at once: only content waits as a draft.`);
    if ((pkg.docs ?? []).length) report.warnings.push('Documentation workspaces and versions that are new here are made as they are in the source; their pages arrive as drafts.');
  }
  // The package no longer matches the checksums it was sealed with: it is this module's own from here on
  pkg.version = 1;
  delete (pkg as { manifest?: unknown }).manifest;

  // --- What to remove -------------------------------------------------------------
  const REMOVABLE = new Set(['page', 'post', 'item', 'media', 'redirect', 'banner']);
  const onlyHere = new Set(compared.filter((c) => c.state === 'only_target').map((c) => c.key));
  const toRemove = new Set<string>();
  // Replacing a kind removes everything of that kind that is here alone, beside what was named one by one
  const replaced = new Set<string>(input.replace_all ? REMOVABLE : (input.replace ?? []));
  const kindOf = (key: string) => (key === 'theme' ? 'theme' : key.slice(0, key.indexOf(':')));
  const mirrored = [...onlyHere].filter((key) => replaced.has(kindOf(key)) || (input.replace_all === true && kindOf(key) === 'form'));
  const named = new Set(input.remove ?? []);
  for (const key of [...new Set([...mirrored, ...named])]) {
    const kind = kindOf(key);
    if (!onlyHere.has(key)) {
      if (named.has(key)) report.kept.push({ key, reason: hereKeys.has(key) ? 'The source has it too: only things that are here alone can be removed.' : 'Not in this environment.' });
    } else if (!REMOVABLE.has(kind)) {
      if (named.has(key) || kind === 'form') report.kept.push({ key, reason: kind === 'form' ? 'A form is never removed by a sync: its submissions would go with it.' : 'Types, collections, components, authors and the theme are never removed by a sync.' });
    } else toRemove.add(key);
  }

  const titleHere = new Map(compared.map((c) => [c.key, c.title]));
  const entryTitle = (key: string) => titleHere.get(key) ?? key;
  const created = new Set(report.created);
  const pastOk = new Set(input.run_past_schedules ?? []);
  const now = new Date();

  /**
   * One sync at a time into an environment. Everything above was worked out from what the target held a moment
   * ago; a second run that wrote in between would be overwritten without anyone having chosen that.
   */
  /** Product item id -> its newest version number before this run wrote anything */
  const versionsBefore = new Map<string, number>();
  const before = async (tx: Tx): Promise<void> => {
    const busy = new ApiError({ status: 409, code: 'SYNC_IN_PROGRESS', message: 'Another sync into this environment is running or has just finished. Compare again, then run.' });
    const [lock] = await tx.$queryRaw<Array<{ locked: boolean }>>`select pg_try_advisory_xact_lock(hashtext(${`loomwork-sync:${organizationId}`})) as locked`;
    if (!lock?.locked) throw busy;
    if ((await runsSoFar(tx, organizationId)) !== runsAtStart) throw busy;
    const products = (pkg.collection_items ?? []).filter((i) => i.collection === PRODUCTS_KEY).map((i) => originOf(existing(`item:${i.origin_key}`) ?? '')).filter(Boolean);
    if (products.length) {
      const tops = await tx.collectionItemVersion.groupBy({ by: ['collectionItemId'], where: { collectionItem: { organizationId, originKey: { in: products } } }, _max: { versionNumber: true } });
      for (const t of tops) versionsBefore.set(t.collectionItemId, t._max.versionNumber ?? 0);
    }
    await tx.syncBaseline.upsert({
      where: { organizationId_peer_key: { organizationId, peer, key: RUN_MARK } },
      create: { organizationId, peer, key: RUN_MARK, mine: randomBytes(12).toString('hex'), theirs: '0'.repeat(24) },
      update: { mine: randomBytes(12).toString('hex'), syncedAt: new Date() },
    });
    // Before the content: what arrives fits the types as they are in the source
    report.content_model = await bringModel(tx, organizationId, { components: bringing, source: { components: source_components, page_types: [] }, page_types: pkg.page_types, collections: pkg.collections, model: input.sync.model ?? { components: [], renames: [] } }, report.warnings);
  };

  const after = async (tx: Tx, tools: ImportTools): Promise<void> => {
    const rowOf = async (key: string): Promise<{ type: 'PAGE' | 'POST' | 'COLLECTION_ITEM'; id: string } | null> => {
      const where = { organizationId, originKey: originOf(key), deletedAt: null };
      if (key.startsWith('page:')) { const r = await tx.page.findFirst({ where, select: { id: true } }); return r && { type: 'PAGE', id: r.id }; }
      if (key.startsWith('post:')) { const r = await tx.post.findFirst({ where, select: { id: true } }); return r && { type: 'POST', id: r.id }; }
      if (key.startsWith('item:')) { const r = await tx.collectionItem.findFirst({ where, select: { id: true } }); return r && { type: 'COLLECTION_ITEM', id: r.id }; }
      return null;
    };
    const schemaOf = async (key: string): Promise<unknown> => {
      if (schemaByKey.get(key) !== undefined) return schemaByKey.get(key);
      if (key.startsWith('page:')) return (await tx.page.findFirst({ where: { organizationId, originKey: originOf(key) }, select: { pageType: { select: { schema: true } } } }))?.pageType?.schema;
      if (key.startsWith('item:')) return (await tx.collectionItem.findFirst({ where: { organizationId, originKey: originOf(key) }, select: { collection: { select: { schema: true } } } }))?.collection.schema;
      return undefined;
    };

    // History comes with a thing when it is first copied. A thing that is here already keeps the history it
    // has here and gains what arrived: putting older published versions over it could change what is live.
    for (const [key, versions] of Object.entries(input.sync.history)) {
      if (!created.has(key) || skip.has(key) || !inPackage.has(key) || !Array.isArray(versions) || versions.length === 0) continue;
      const row = await rowOf(key);
      if (!row) continue;
      const schema = await schemaOf(key);
      const VERSION_STATUS = new Set(['DRAFT', 'PUBLISHED', 'RESTORED', 'SUPERSEDED']);
      const seenNumbers = new Set<string>();
      const clean = (tools.rewrite(versions) as Obj[]).filter((v) => {
        const id = `${String(v.locale)}:${String(v.version)}`;
        const ok = isObj(v) && typeof v.locale === 'string' && v.locale.length <= 35 && Number.isInteger(v.version) && (v.version as number) >= 1 && (v.version as number) < 1_000_000 && !seenNumbers.has(id);
        seenNumbers.add(id);
        return ok;
      });
      if (!clean.length) continue;
      const arrived = arrive === 'draft';
      const base = (v: Obj) => ({
        locale: v.locale as string, versionNumber: v.version as number, isDraft: v.is_draft === true,
        // Arriving as a draft: nothing of the history is live here until someone publishes
        status: (arrived && v.status === 'PUBLISHED' ? 'SUPERSEDED' : VERSION_STATUS.has(String(v.status)) ? String(v.status) : v.is_draft === true ? 'DRAFT' : 'PUBLISHED') as 'DRAFT',
        ...(date(v.created_at) && { createdAt: date(v.created_at)! }),
        changeSummary: typeof v.change_summary === 'string' ? v.change_summary.slice(0, 1000) : null,
        changedFields: Array.isArray(v.changed_fields) ? v.changed_fields.filter((f): f is string => typeof f === 'string').slice(0, 500) : [],
        ...(isObj(v.seo) && { seo: v.seo as Prisma.InputJsonValue }),
      });
      const text = (x: unknown) => (typeof x === 'string' ? x : null);
      const top = new Map<string, number>();
      for (const v of clean) top.set(v.locale as string, Math.max(top.get(v.locale as string) ?? 0, v.version as number));
      if (row.type === 'PAGE') {
        const arrivedRows = arrived ? await tx.pageVersion.findMany({ where: { pageId: row.id }, orderBy: { versionNumber: 'desc' } }) : [];
        await tx.pageVersion.deleteMany({ where: { pageId: row.id } });
        await tx.pageVersion.createMany({ data: clean.map((v) => ({ ...base(v), pageId: row.id, title: text(v.title) ?? '', fields: tools.remap(isObj(v.fields) ? v.fields : {}, schema) as Prisma.InputJsonValue })) });
        for (const a of newestOf(arrivedRows)) await tx.pageVersion.create({ data: { pageId: row.id, locale: a.locale, versionNumber: (top.get(a.locale) ?? 0) + 1, isDraft: true, status: 'DRAFT', title: a.title, fields: a.fields as Prisma.InputJsonValue, ...(a.seo !== null && { seo: a.seo }) } });
      } else if (row.type === 'POST') {
        const arrivedRows = arrived ? await tx.postVersion.findMany({ where: { postId: row.id }, orderBy: { versionNumber: 'desc' } }) : [];
        await tx.postVersion.deleteMany({ where: { postId: row.id } });
        await tx.postVersion.createMany({ data: clean.map((v) => ({ ...base(v), postId: row.id, title: text(v.title) ?? '', body: text(v.body) ?? '', summary: text(v.summary), featuredImage: text(v.featured_image), featuredImageAlt: text(v.featured_image_alt), seoTitle: text(v.seo_title), seoDescription: text(v.seo_description) })) });
        for (const a of newestOf(arrivedRows)) await tx.postVersion.create({ data: { postId: row.id, locale: a.locale, versionNumber: (top.get(a.locale) ?? 0) + 1, isDraft: true, status: 'DRAFT', title: a.title, body: a.body, summary: a.summary, featuredImage: a.featuredImage, featuredImageAlt: a.featuredImageAlt, seoTitle: a.seoTitle, seoDescription: a.seoDescription, ...(a.seo !== null && { seo: a.seo }) } });
      } else {
        const arrivedRows = arrived ? await tx.collectionItemVersion.findMany({ where: { collectionItemId: row.id }, orderBy: { versionNumber: 'desc' } }) : [];
        await tx.collectionItemVersion.deleteMany({ where: { collectionItemId: row.id } });
        await tx.collectionItemVersion.createMany({ data: clean.map((v) => ({ ...base(v), collectionItemId: row.id, fields: tools.remap(isObj(v.fields) ? v.fields : {}, schema) as Prisma.InputJsonValue })) });
        for (const a of newestOf(arrivedRows)) await tx.collectionItemVersion.create({ data: { collectionItemId: row.id, locale: a.locale, versionNumber: (top.get(a.locale) ?? 0) + 1, isDraft: true, status: 'DRAFT', fields: a.fields as Prisma.InputJsonValue, ...(a.seo !== null && { seo: a.seo }) } });
      }
      report.history += clean.length;
    }

    // Schedules follow their content (Admins only: an Editor's package has none, and none is taken from one)
    const SCHEDULE_TYPES = new Set(['ONE_TIME', 'RECURRING', 'EMBARGO']);
    const bySchedule = new Map<string, Obj[]>();
    if (admin) for (const s of input.sync.schedules) if (isObj(s) && typeof s.key === 'string' && inPackage.has(s.key) && !leftAlone.has(s.key)) bySchedule.set(s.key, [...(bySchedule.get(s.key) ?? []), s]);
    for (const [key, schedules] of bySchedule) {
      const row = await rowOf(key);
      if (!row) continue;
      const wanted = schedules.filter((s) => {
        if (!SCHEDULE_TYPES.has(String(s.schedule_type))) return false;
        // Spec 083: a rule or a window that could make every run throw does not arrive
        const windows = [s.window_start, s.window_end].every((w) => w === null || w === undefined || isTimeOfDay(typeof w === 'string' ? w.slice(0, 5) : w));
        if (!windows || (s.schedule_type === 'RECURRING' && (!isValidRecurringRule(s.recurring_rule) || !windowInOrder(typeof s.window_start === 'string' ? s.window_start.slice(0, 5) : null, typeof s.window_end === 'string' ? s.window_end.slice(0, 5) : null)))) return false;
        // Anything whose first moment has passed would act the moment it arrives: only when asked for
        const at = date(s.publish_at) ?? date(s.unpublish_at);
        const past = s.schedule_type !== 'RECURRING' && at !== null && at <= now;
        if (past && !pastOk.has(key)) {
          if (!report.schedules.past.includes(key)) report.schedules.past.push(key);
          return false;
        }
        return true;
      });
      if (!wanted.length) continue;
      // One schedule per item (a finished or cancelled one counts): what arrives takes its place
      await tx.contentSchedule.deleteMany({ where: { organizationId, contentType: row.type, contentId: row.id } });
      const s = wanted[0]!;
      const recurring = s.schedule_type === 'RECURRING';
      // A recurring schedule runs by the clock both environments share: it arrives where the source's is
      const status = recurring && (s.status === 'ACTIVE' || s.status === 'INACTIVE') && arrive === 'keep' ? s.status : 'PENDING';
      await tx.contentSchedule.create({
        data: {
          organizationId, contentType: row.type, contentId: row.id, scheduleType: s.schedule_type as ScheduleType,
          publishAt: date(s.publish_at), unpublishAt: date(s.unpublish_at),
          ...(s.recurring_rule !== null && s.recurring_rule !== undefined && { recurringRule: s.recurring_rule }),
          windowStart: typeof s.window_start === 'string' ? s.window_start.slice(0, 5) : null, windowEnd: typeof s.window_end === 'string' ? s.window_end.slice(0, 5) : null,
          timezone: isValidTimeZone(s.timezone) ? s.timezone : 'UTC', status,
          nextExecutionAt: recurring ? (date(s.next_execution_at) ?? now) : (date(s.publish_at) ?? date(s.unpublish_at)),
        },
      });
      report.schedules.brought++;
    }

    // Review notes: the same note keeps its id, so a second sync updates it. Names are kept; nobody is emailed.
    const NOTE_TYPES = new Set(['bug', 'information', 'suggestion', 'question', 'task', 'other']);
    const ID = /^[A-Za-z0-9_-]{8,64}$/;
    const body = (v: unknown) => (typeof v === 'string' ? v.slice(0, 5000) : '');
    const emails = (v: unknown): string[] => (Array.isArray(v) ? v.filter((e): e is string => typeof e === 'string' && e.length <= 320 && /^[^\s@]+@[^\s@]+$/.test(e)).map((e) => e.toLowerCase()).slice(0, 50) : []);
    const who = (v: unknown) => cleanStoredActor(v) as unknown as Prisma.InputJsonValue;
    const rows = new Map<string, Awaited<ReturnType<typeof rowOf>>>();
    for (const n of input.sync.notes) {
      if (!isObj(n) || typeof n.key !== 'string' || !inPackage.has(n.key) || leftAlone.has(n.key) || typeof n.ref !== 'string' || !ID.test(n.ref) || !NOTE_TYPES.has(String(n.type)) || !body(n.body)) continue;
      if (!rows.has(n.key)) rows.set(n.key, await rowOf(n.key));
      const row = rows.get(n.key);
      if (!row) continue;
      const known = await tx.contentNote.findUnique({ where: { organizationId_originKey: { organizationId, originKey: n.ref } }, select: { id: true, contentId: true } });
      // The same note on another item here: something is off, leave both alone
      if (known && known.contentId !== row.id) continue;
      const anchor = isObj(n.anchor) && typeof n.anchor.field === 'string' && n.anchor.field.length <= 600 && /^[A-Za-z0-9_.\-[\]]+$/.test(n.anchor.field) ? n.anchor : null;
      const resolved = n.status === 'resolved';
      const data = {
        type: String(n.type), body: body(n.body), status: resolved ? 'resolved' : 'open',
        locale: typeof n.locale === 'string' ? n.locale.slice(0, 35) : null,
        // Version numbers are this environment's own: the note is about the item, not a version here
        versionNumber: null,
        anchorField: anchor ? (anchor.field as string) : null,
        anchorBlock: anchor && typeof anchor.block === 'string' && /^(0|[1-9]\d{0,3})$/.test(anchor.block) ? anchor.block : null,
        author: who(n.author), mentions: emails(n.mentions),
        resolvedBy: resolved && n.resolved_by ? who(n.resolved_by) : Prisma.DbNull, resolvedAt: resolved ? (date(n.resolved_at) ?? now) : null,
        editedAt: date(n.edited_at),
      };
      const noteId = known
        ? (await tx.contentNote.update({ where: { id: known.id }, data, select: { id: true } })).id
        : (await tx.contentNote.create({ data: { ...data, originKey: n.ref, organizationId, contentType: row.type, contentId: row.id, ...(date(n.created_at) && { createdAt: date(n.created_at)! }) }, select: { id: true } })).id;
      for (const r of Array.isArray(n.replies) ? n.replies.slice(0, 200) : []) {
        if (!isObj(r) || typeof r.ref !== 'string' || !ID.test(r.ref) || !body(r.body)) continue;
        const reply = await tx.contentNoteReply.findUnique({ where: { noteId_originKey: { noteId, originKey: r.ref } }, select: { id: true } });
        const replyData = { body: body(r.body), author: who(r.author), mentions: emails(r.mentions), editedAt: date(r.edited_at) };
        if (reply) await tx.contentNoteReply.update({ where: { id: reply.id }, data: replyData });
        else await tx.contentNoteReply.create({ data: { ...replyData, originKey: r.ref, noteId, ...(date(r.created_at) && { createdAt: date(r.created_at)! }) } });
      }
      report.notes++;
    }

    // Banners and the theme, each on its own. Never the site address or anything else of the site settings.
    const site = input.sync.site;
    const wantTheme = admin && site.theme !== undefined && !skip.has('theme');
    const wantBanners = admin ? (site.banners ?? []).filter((b) => typeof b.id === 'string' && !skip.has(`banner:${b.id}`)) : [];
    const dropBanners = [...toRemove].filter((k) => k.startsWith('banner:')).map(originOf);
    if (wantTheme || wantBanners.length || dropBanners.length) {
      const current: SiteSettings = await getStoredSite(organizationId, tx);
      const banners = [...(current.banners ?? [])].filter((b) => !dropBanners.includes(b.id));
      for (const b of tools.rewrite(wantBanners) as unknown as SiteBanner[]) {
        const at = banners.findIndex((x) => x.id === b.id);
        if (at >= 0) banners[at] = b;
        else banners.push(b);
      }
      await saveSite(organizationId, { ...current, ...(wantTheme && { theme: (tools.rewrite(site.theme) ?? null) }), banners }, tx);
      report.removed.push(...dropBanners.map((id) => `banner:${id}`));
    }

    // Removals: only what is here alone, and never a product someone is still waiting for
    const gone = new Date();
    for (const key of toRemove) {
      if (key.startsWith('banner:')) continue;
      if (key.startsWith('redirect:')) {
        const { count } = await tx.redirect.deleteMany({ where: { organizationId, from: originOf(key) } });
        if (count) report.removed.push(key);
        continue;
      }
      // Files go last: whether one is still used depends on what else went
      if (key.startsWith('media:')) continue;
      const row = await rowOf(key);
      if (!row) continue;
      if (row.type === 'COLLECTION_ITEM') {
        const item = targetItems.get(key);
        const waiting = item?.collection === PRODUCTS_KEY ? [...new Set(item.versions.flatMap((v) => variantsOf(v.fields)).map((v) => v.sku).filter((sku): sku is string => typeof sku === 'string' && (openSkus.get(sku) ?? 0) > 0))] : [];
        // Removed all the same (Brent, 19 December 2026): the orders keep the name and price they were placed with
        if (waiting.length) report.commerce.removed_with_orders.push({ product: entryTitle(key), skus: waiting });
        await tx.collectionItem.update({ where: { id: row.id }, data: { deletedAt: gone } });
      } else if (row.type === 'PAGE') await tx.page.update({ where: { id: row.id }, data: { deletedAt: gone } });
      else await tx.post.update({ where: { id: row.id }, data: { deletedAt: gone } });
      await tx.contentSchedule.updateMany({ where: { organizationId, contentType: row.type, contentId: row.id, status: { in: ['PENDING', 'ACTIVE', 'INACTIVE'] } }, data: { status: 'CANCELLED' } });
      report.removed.push(key);
    }
    for (const key of toRemove) {
      if (!key.startsWith('media:')) continue;
      const file = await tx.media.findFirst({ where: { organizationId, originKey: originOf(key), deletedAt: null }, select: { id: true, url: true } });
      if (!file) continue;
      if (await mediaInUse(tx, organizationId, file.url)) {
        report.kept.push({ key, reason: 'Something in this environment still shows this file.' });
        continue;
      }
      await tx.media.update({ where: { id: file.id }, data: { deletedAt: gone } });
      report.removed.push(key);
    }

    // Stock, read again now that nothing else can write: an order paid since the comparison keeps its effect
    for (const [itemId, top] of versionsBefore) {
      const versions = await tx.collectionItemVersion.findMany({ where: { collectionItemId: itemId }, orderBy: { versionNumber: 'desc' }, select: { id: true, versionNumber: true, isDraft: true, fields: true } });
      const earlier = versions.filter((v) => v.versionNumber <= top);
      const truth = earlier.find((v) => !v.isDraft) ?? earlier[0];
      if (!truth) continue;
      const stock = new Map(variantsOf(truth.fields).filter((v) => typeof v.sku === 'string').map((v) => [v.sku as string, v.stock ?? null]));
      for (const v of versions.filter((x) => x.versionNumber > top)) {
        let changed = false;
        const fields = structuredClone(v.fields) as Obj;
        for (const variant of variantsOf(fields)) {
          if (typeof variant.sku === 'string' && stock.has(variant.sku) && (variant.stock ?? null) !== stock.get(variant.sku)) {
            variant.stock = stock.get(variant.sku);
            changed = true;
          }
        }
        if (changed) await tx.collectionItemVersion.update({ where: { id: v.id }, data: { fields: fields as Prisma.InputJsonValue } });
      }
    }
  };

  // --- A way back, then the run ------------------------------------------------
  const changes = report.created.length + report.updated.length + toRemove.size > 0;
  if (!dryRun && admin && changes && (removing || input.safety_backup !== false)) {
    const safety = await createBackup(organizationId, {
      label: `Before sync from ${source.name || source.slug}`.slice(0, 200), includeMedia: false, kind: 'safety',
      expiresAt: new Date(Date.now() + SAFETY_BACKUP_DAYS * 86_400_000),
    });
    report.safety_backup = { id: safety.id, label: safety.label!, expires_at: safety.expires_at! };
  }
  const pairs = Object.fromEntries(compared.filter((c) => c.target_key).map((c) => [c.key, c.target_key!]));
  // A key a sync already goes by stays: with three environments, taking each source's key in turn would never settle
  const known = await prisma.syncBaseline.findMany({ where: { organizationId, key: { not: RUN_MARK } }, select: { key: true }, distinct: ['key'] });
  const keepOrigins = new Set(known.map((k) => originOf(k.key)));
  const imported = await importPackage(organizationId, pkg, { mode: 'merge', dryRun, checkContent: true, adoptOrigin: true, originRefs: input.sync.refs, siblingMedia: true, pairs, exact: true, keepOrigins, remapSchemas: sourceSchemas, modelSource: 'sync', updateKnownMedia: admin, before, after });
  report.import = { created: imported.created, updated: imported.updated, skipped: imported.skipped };
  report.warnings.push(...imported.warnings);
  if (dryRun) return report;
  // Feeds this process holds were made from what was here before
  invalidateFeedCache(organizationId);
  // One event for the whole run (decision 7, and Brent, 19 December 2026): a site rebuilds or revalidates once.
  // Counts, kinds and the source's name; never content.
  const changedKinds = [...new Set([...report.created, ...report.updated, ...report.removed].map(kindOf))].sort();
  if (changedKinds.length) {
    try {
      await new WebhooksService().trigger(organizationId, 'environment.synced', {
        type: 'environment',
        source: { slug: source.slug, name: source.name },
        arrive,
        counts: { created: report.created.length, updated: report.updated.length, removed: report.removed.length },
        kinds: changedKinds,
      });
    } catch {
      report.warnings.push('The sync is done; the webhook that announces it could not be queued.');
    }
  }

  // --- The record: what each side looked like when they were last the same --------
  const afterwards = new Map((await describe(organizationId)).entries.map((e) => [e.key, e.checksum]));
  const record: RecordInput['entries'] = [];
  for (const e of entries) {
    // (Where the pairing was kept and the key was not taken, the thing is here under its own key)
    const mineNow = afterwards.get(e.key) ?? afterwards.get(pairs[e.key] ?? '');
    if (!mineNow || report.left.includes(e.key)) continue;
    record.push({ key: e.key, mine: e.checksum, theirs: mineNow });
    await prisma.syncBaseline.upsert({
      where: { organizationId_peer_key: { organizationId, peer, key: e.key } },
      create: { organizationId, peer, key: e.key, mine: mineNow, theirs: e.checksum },
      update: { mine: mineNow, theirs: e.checksum, syncedAt: now },
    });
  }
  if (report.removed.length) await prisma.syncBaseline.deleteMany({ where: { organizationId, peer, key: { in: report.removed } } });
  report.record = { peer: here.environment, arrive, entries: record, counts: { created: report.created.length, updated: report.updated.length, removed: report.removed.length } };
  return report;
}

/** The newest version per language of what the import just wrote (the draft that arrived) */
function newestOf<V extends { locale: string; versionNumber: number }>(rows: V[]): V[] {
  const by = new Map<string, V>();
  for (const r of rows) if (!by.has(r.locale) || by.get(r.locale)!.versionNumber < r.versionNumber) by.set(r.locale, r);
  return [...by.values()];
}

/** The source's side of the record of a sync that the target ran. Checksums and counts only. */
export async function recordSent(organizationId: string, input: RecordInput): Promise<{ recorded: number }> {
  const here = await environmentOf(organizationId);
  assertSibling(input.peer, here);
  const peer = peerOf(input.peer);
  const now = new Date();
  for (const e of input.entries) {
    await prisma.syncBaseline.upsert({
      where: { organizationId_peer_key: { organizationId, peer, key: e.key } },
      create: { organizationId, peer, key: e.key, mine: e.mine, theirs: e.theirs },
      update: { mine: e.mine, theirs: e.theirs, syncedAt: now },
    });
  }
  return { recorded: input.entries.length };
}

/** What the audit log keeps about a run: counts and names of environments, never content */
export const auditOf = (report: SyncReport) => ({
  source: report.source.slug,
  arrive: report.arrive,
  created: report.created.length,
  updated: report.updated.length,
  removed: report.removed.length,
  left: report.left.length,
  history_versions: report.history,
  schedules: report.schedules.brought,
  notes: report.notes,
  ...(report.safety_backup && { safety_backup: report.safety_backup.id }),
  ...(report.commerce.price_changes.length && { price_changes: report.commerce.price_changes.length }),
});

export const sameJson = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

/** Does anything that is not in the trash still name this file? Asked before a file is removed. */
async function mediaInUse(tx: Tx, organizationId: string, url: string): Promise<boolean> {
  if (url.length < 9) return true;
  const [row] = await tx.$queryRaw<Array<{ used: boolean }>>`
    select (
      exists (select 1 from "PageVersion" v join "Page" p on p.id = v."pageId" where p."organizationId" = ${organizationId} and p."deletedAt" is null and strpos(v.fields::text, ${url}) > 0)
      or exists (select 1 from "CollectionItemVersion" v join "CollectionItem" i on i.id = v."collectionItemId" where i."organizationId" = ${organizationId} and i."deletedAt" is null and strpos(v.fields::text, ${url}) > 0)
      or exists (select 1 from "PostVersion" v join "Post" p on p.id = v."postId" where p."organizationId" = ${organizationId} and p."deletedAt" is null and (strpos(v.body, ${url}) > 0 or v."featuredImage" = ${url}))
      or exists (select 1 from "Author" a where a."organizationId" = ${organizationId} and a."profileImage" = ${url})
      or exists (select 1 from "Organization" o where o.id = ${organizationId} and strpos(o.settings::text, ${url}) > 0)
      or exists (select 1 from "Form" f where f."organizationId" = ${organizationId} and strpos(f.definition::text, ${url}) > 0)
    ) as used`;
  return row?.used === true;
}
