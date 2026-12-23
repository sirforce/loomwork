/**
 * The content model in a sync (spec 079): components, page types and collections that arrive over ones that are
 * here change them as an Admin would have, so the content of this environment follows. Renames that were made in
 * the source are repeated, a field that is gone is retired.
 *
 * Runs inside the import's transaction, before any content is written. The page types and collections of the
 * package are left with the schemas they have here afterwards, so the import writes the same again.
 */
import type { Prisma } from '@prisma/client';
import { ApiError } from '../../shared/errors/api-error.js';
import { change, type FieldCount, type TypeChanges, type TypeKind } from '../content-model/change-type.js';
import { changeComponent, renameComponent, separateInType } from '../content-model/components.js';
import { recordModel } from '../content-model/history-store.js';
import { stable, type Schema } from '../content-model/groups.js';
import { carriedRenames, componentsOf, definitionOf, has, replacedFields, sameDefinition, type RenameRow } from '../content-model/library.js';
import { without } from '../content-model/history-diff.js';
import { loadLibrary, loadRenames, localised, lockModel, saveComponent } from '../content-model/library-store.js';
import { libraryOf } from '../transfer/components.js';
import type { LoomworkPackage, PackageComponent } from '../transfer/package.types.js';

type Tx = Prisma.TransactionClient;
export interface SyncRename extends RenameRow { kind: string; created_at: string }
export interface SyncModel { /** Every component key of the source */ components: string[]; renames: SyncRename[] }

/** What a sync did, or would do, to content that was here because its type changed */
export interface ModelChange {
  key: string;
  renamed: Array<FieldCount & { to: string }>;
  retired: Array<FieldCount & { reason: string }>;
  converted: Array<FieldCount & { from: string; to: string }>;
  items: number;
  versions: number;
}

const SPLIT = /^components\.([^.]+)$/;

/** The renames of these components and types, for the source's package */
export async function modelSection(tx: Tx, organizationId: string, pkg: Pick<LoomworkPackage, 'components' | 'page_types' | 'collections'>): Promise<SyncModel> {
  const names = new Set([...(pkg.components ?? []).map((c) => `component:${c.key}`), ...pkg.page_types.map((t) => `page_type:${t.slug}`), ...pkg.collections.map((c) => `collection:${c.key}`)]);
  const rows = await tx.contentModelRename.findMany({ where: { organizationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  return {
    components: (await tx.component.findMany({ where: { organizationId }, select: { key: true }, orderBy: { key: 'asc' } })).map((c) => c.key),
    renames: rows.filter((r) => names.has(`${r.kind}:${r.key}`)).map((r) => ({ origin_key: r.originKey, kind: r.kind, key: r.key, renamed_from: r.renamedFrom, renames: r.renames as Record<string, string>, created_at: r.createdAt.toISOString() })),
  };
}

export interface Arriving {
  /** The components to bring: new ones, and those that were chosen */
  components: PackageComponent[];
  /** The package, for the source's whole definitions of what its types carry */
  source: Pick<LoomworkPackage, 'components' | 'page_types'>;
  page_types: LoomworkPackage['page_types'];
  collections: LoomworkPackage['collections'];
  model: SyncModel;
}

export async function bringModel(tx: Tx, organizationId: string, arriving: Arriving, warnings: string[]): Promise<ModelChange[]> {
  await lockModel(tx, organizationId);
  const out: ModelChange[] = [];
  const renamed = new Map<string, Record<string, string>>();
  const rekeyed = new Map<string, { from: string; to: string }>();
  const told = (key: string, title: string, c: TypeChanges | null) => {
    if (!c || !(c.renamed.length || c.retired.length || c.converted.length)) return;
    out.push({ key, renamed: c.renamed, retired: c.retired, converted: c.converted, items: c.items, versions: c.versions });
    const list = (rows: FieldCount[]) => rows.map((r) => `"${r.path}"`).join(', ');
    if (c.renamed.length) warnings.push(`${title}: ${c.renamed.map((r) => `"${r.path}" becomes "${r.to}"`).join(', ')}, here too and at once, with its content. Sites that read the old key have to change.`);
    const gone = c.retired.filter((r) => r.items);
    if (gone.length) warnings.push(`${title}: ${list(gone)} ${gone.length === 1 ? 'leaves' : 'leave'} the content of this environment at once. The values are kept as retired fields and can be restored.`);
  };

  // --- Which renames are news here -------------------------------------------------
  const here = await loadRenames(tx, organizationId);
  const ids = new Set(here.map((r) => r.origin_key));
  const sent = new Set(arriving.model.renames.map((r) => r.origin_key));
  const known = new Set<string>();
  const same = (r: RenameRow & { kind: string }) => stable([r.kind, r.key, r.renamed_from, r.renames]);
  // The same rename made by hand on both sides counts as one
  const byHand = here.filter((r) => !sent.has(r.origin_key)).map(same);
  for (const r of arriving.model.renames) {
    const at = ids.has(r.origin_key) ? -1 : byHand.indexOf(same(r));
    if (at >= 0) byHand.splice(at, 1);
    if (ids.has(r.origin_key) || at >= 0) known.add(r.origin_key);
  }
  const rowsOf = (kind: string, key: string) => arriving.model.renames.filter((r) => r.kind === kind && r.key === key);

  // --- Components: renamed ones and ones made for one type first, so that the rest finds them -----
  const attempt = async (work: () => Promise<unknown>) => {
    // What refuses a rename does so before it writes: the definition then arrives as a new one
    try { await work(); } catch (e) { if (!(e instanceof ApiError) || e.status !== 409) throw e; warnings.push(e.message); }
  };
  for (const c of arriving.components) {
    const library = await loadLibrary(tx, organizationId);
    if (library.has(c.key)) continue;
    const from = rowsOf('component', c.key).reverse().map((r) => r.renamed_from).find((k): k is string => !!k && library.has(k) && !arriving.model.components.includes(k));
    if (from) await attempt(async () => { await renameComponent(tx, organizationId, from, c.key, { record: false }); rekeyed.set(`component:${c.key}`, { from, to: c.key }); });
  }
  const types = new Map((await tx.pageType.findMany({ where: { organizationId, slug: { in: arriving.page_types.map((t) => t.slug) } }, select: { id: true, slug: true } })).map((t) => [t.slug, t.id]));
  const schemaOf = async (id: string) => ((await tx.pageType.findUniqueOrThrow({ where: { id }, select: { schema: true } })).schema ?? {}) as unknown as Schema;
  for (const t of arriving.page_types) {
    const id = types.get(t.slug);
    if (!id) continue;
    for (const [path, to] of rowsOf('page_type', t.slug).flatMap((r) => Object.entries(r.renames))) {
      const from = SPLIT.exec(path)?.[1];
      const [mine, theirs] = [componentsOf(await schemaOf(id)), componentsOf(t.schema)];
      if (from && to && has(mine, from) && !has(mine, to) && has(theirs, to) && !has(theirs, from)) await attempt(async () => { await separateInType(tx, organizationId, id, from, to, { record: false }); rekeyed.set(`page_type:${t.slug}`, { from, to }); });
    }
  }
  const before = await loadLibrary(tx, organizationId);
  for (const c of arriving.components) if (!before.has(c.key)) await saveComponent(tx, organizationId, c.key, definitionOf(c));
  for (const c of arriving.components) {
    const mine = before.get(c.key);
    const theirs = definitionOf(c);
    if (!mine || sameDefinition(mine, theirs)) continue;
    // A field that was removed in the source and has a successor of its key there goes first, or that one gets its values
    const replaced = replacedFields({ fields: mine.fields }, { fields: theirs.fields }, rowsOf('component', c.key), known);
    let fields = mine.fields;
    if (replaced.length) {
      fields = without({ fields }, replaced).fields ?? [];
      told(`component:${c.key}`, `Component "${c.key}"`, (await changeComponent(tx, organizationId, c.key, { fields }, true, { trusted: true, record: false })).changes);
    }
    const renames = carriedRenames({ fields }, { fields: theirs.fields }, rowsOf('component', c.key), known);
    renamed.set(`component:${c.key}`, renames);
    const { changes } = await changeComponent(tx, organizationId, c.key, { name: theirs.name ?? null, description: theirs.description ?? null, fields: theirs.fields, renames }, true, { trusted: true, record: false });
    told(`component:${c.key}`, `Component "${c.key}"`, changes);
  }

  // --- Page types and collections ---------------------------------------------------
  const library = await loadLibrary(tx, organizationId);
  const theirs = libraryOf({ ...(arriving.source.components && { components: arriving.source.components }), page_types: [] });
  const follow = async (kind: TypeKind, id: string, key: string, name: string, schema: Schema) => {
    const read = async () => (kind === 'page_type' ? await schemaOf(id) : (((await tx.collection.findUniqueOrThrow({ where: { id }, select: { schema: true } })).schema ?? {}) as unknown as Schema));
    let row = await read();
    const rows = rowsOf(kind, key).map((r) => ({ ...r, renames: Object.fromEntries(Object.entries(r.renames).filter(([path]) => kind !== 'page_type' || !SPLIT.test(path))) }));
    const replaced = replacedFields(row, schema, rows, known);
    if (replaced.length) {
      told(`${kind}:${key}`, `${kind === 'page_type' ? 'Page type' : 'Collection'} "${key}"`, (await change(tx, kind, organizationId, id, { schema: without(row, replaced) }, true, { trusted: true })).changes);
      row = await read();
    }
    const renames = carriedRenames(row, schema, rows, known);
    renamed.set(`${kind}:${key}`, renames);
    const { changes } = await change(tx, kind, organizationId, id, { name, schema, renames }, true, { trusted: true });
    told(`${kind}:${key}`, `${kind === 'page_type' ? 'Page type' : 'Collection'} "${key}"`, changes);
  };
  for (const t of arriving.page_types) {
    const schema = localised((t.schema ?? {}) as Schema, theirs, library);
    const id = types.get(t.slug);
    if (id) await follow('page_type', id, t.slug, t.name, schema);
    t.schema = schema;
  }
  for (const c of arriving.collections) {
    const row = await tx.collection.findUnique({ where: { key_organizationId: { key: c.key, organizationId } }, select: { id: true } });
    if (row) await follow('collection', row.id, c.key, c.name, (c.schema ?? {}) as Schema);
  }

  // What arrived has these renames behind it now
  const brought = new Set([...arriving.components.map((c) => `component:${c.key}`), ...arriving.page_types.map((t) => `page_type:${t.slug}`), ...arriving.collections.map((c) => `collection:${c.key}`)]);
  const news = arriving.model.renames.filter((r) => brought.has(`${r.kind}:${r.key}`) && !ids.has(r.origin_key));
  if (news.length) await tx.contentModelRename.createMany({ data: news.map((r) => ({ organizationId, originKey: r.origin_key, kind: r.kind, key: r.key, renamedFrom: r.renamed_from, renames: r.renames, createdAt: new Date(r.created_at) })), skipDuplicates: true });
  await recordModel(tx, organizationId, { source: 'sync', renames: renamed, rekeyed });
  return out;
}
