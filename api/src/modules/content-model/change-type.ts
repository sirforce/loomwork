/**
 * Changing a page type or collection together with the content that has it (spec 079, 4.4).
 *
 * - A renamed field's values move to the new key, in every version and language, drafts and trash included.
 * - A field that is removed, or becomes a type that cannot hold its values, is retired: its values leave the
 *   content for `RetiredValue`, from where they can be put back or purged. No read of content can show them and
 *   no save of content can lose them.
 * - All of it in one transaction, with the type locked against other changes. Versions are changed in place: a
 *   draft stays a draft, and restoring an old version gives content that fits the type as it is now. No hooks run.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { emitContentEvent } from '../webhooks/content-events.js';
import { requestShareCards } from '../share-cards/request.js';
import { changedTemplateProblems, fieldKeysOf } from '../seo/seo.schemas.js';
import { savedByNow } from '../versions/stale.js';
import { converted, planChange, renameInSeo, type Plan } from './change-plan.js';
import { componentsIn, fieldsAt, groupOf, join, mapGroups, stable, type Def, type Json, type Schema } from './groups.js';
import { componentsOf, has, namesIn, usedBy, withComponents, type ComponentDefinition, type Library } from './library.js';
import { LIMITS, loadLibrary, lockModel, recordRenames, removals, saveComponent, settle, unremove, type Settled } from './library-store.js';
import { assertFreshComponents, assertFreshModel, recordModel } from './history-store.js';
import { assertReferencesExist } from './schema.js';
import { BUILT_IN, problemsOf, type Entry } from './validate.js';

type Tx = Prisma.TransactionClient;
export type TypeKind = 'page_type' | 'collection';
const NAME = { page_type: 'Page type', collection: 'Collection' } as const;
const OWNERS = 100;
const LISTED = 50;

export interface FieldCount { path: string; name: string | null; items: number; versions: number }
export interface TypeChanges {
  renamed: Array<FieldCount & { to: string }>;
  retired: Array<FieldCount & { reason: 'removed' | 'type_changed' }>;
  converted: Array<FieldCount & { from: string; to: string }>;
  added: string[];
  /** Items this touches, over all of the above */
  items: number;
  versions: number;
}

export interface TypeRow { id: string; name: string; key: string; schema: Schema }
async function lockType(tx: Tx, kind: TypeKind, organizationId: string, id: string): Promise<TypeRow> {
  if (kind === 'page_type') await tx.$queryRaw`SELECT 1 FROM "PageType" WHERE "id" = ${id} AND "organizationId" = ${organizationId} FOR UPDATE`;
  else await tx.$queryRaw`SELECT 1 FROM "Collection" WHERE "id" = ${id} AND "organizationId" = ${organizationId} FOR UPDATE`;
  return findType(tx, kind, organizationId, id);
}
export async function findType(tx: Tx, kind: TypeKind, organizationId: string, id: string): Promise<TypeRow> {
  const where = { id, organizationId };
  const row = kind === 'page_type' ? await tx.pageType.findFirst({ where }) : await tx.collection.findFirst({ where });
  if (!row) throw ApiError.notFound(NAME[kind]);
  return { id: row.id, name: row.name, key: 'slug' in row ? row.slug : row.key, schema: (row.schema ?? {}) as unknown as Schema };
}
export const saveType = async (tx: Tx, kind: TypeKind, id: string, data: { name?: string; schema?: Prisma.InputJsonValue }): Promise<void> => {
  if (kind === 'page_type') await tx.pageType.update({ where: { id }, data });
  else await tx.collection.update({ where: { id }, data });
};

interface Version { id: string; locale: string; versionNumber: number; createdAt: Date; fields: Json; seo: unknown }
export interface Owner { id: string; status: string; trashed: boolean; slug?: string; numericId?: number; /** Oldest first */ versions: Version[] }

/** Every item of a type with all its versions, a batch at a time. */
export async function* ownersOf(tx: Tx, kind: TypeKind, typeId: string): AsyncGenerator<Owner[]> {
  const versions = { select: { id: true, locale: true, versionNumber: true, createdAt: true, fields: true, seo: true }, orderBy: { versionNumber: 'asc' as const } };
  const shared = { id: true, status: true, deletedAt: true, versions };
  for (let after = ''; ; ) {
    const rows =
      kind === 'page_type'
        ? await tx.page.findMany({ where: { pageTypeId: typeId, id: { gt: after } }, select: { ...shared, slug: true }, orderBy: { id: 'asc' }, take: OWNERS })
        : await tx.collectionItem.findMany({ where: { collectionId: typeId, id: { gt: after } }, select: { ...shared, numericId: true }, orderBy: { id: 'asc' }, take: OWNERS });
    if (rows.length) yield rows.map(({ deletedAt, versions: held, ...r }) => ({ ...r, trashed: deletedAt !== null, versions: held.map((v) => ({ ...v, fields: (v.fields ?? {}) as Json })) }));
    if (rows.length < OWNERS) return;
    after = rows.at(-1)!.id;
  }
}

export async function saveVersion(tx: Tx, kind: TypeKind, id: string, fields: Json, seo?: unknown): Promise<void> {
  const data = { fields: fields as Prisma.InputJsonValue, ...(seo !== undefined && { seo: seo as Prisma.InputJsonValue }) };
  if (kind === 'page_type') await tx.pageVersion.update({ where: { id }, data });
  else await tx.collectionItemVersion.update({ where: { id }, data });
}

const holds = (v: unknown) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
export class Counter {
  private items = new Set<string>();
  versions = 0;
  add(owner: string) { this.items.add(owner); this.versions += 1; }
  get told() { return { items: this.items.size, versions: this.versions }; }
}

interface Taken { field: number; at: string; value: unknown }
/** One version's fields as the changed type has them, and what was taken out of them. */
function transform(fields: Json, before: Schema, plan: Plan, builtIn: readonly string[] = []) {
  const taken: Taken[] = [];
  const renamed = new Set<string>();
  const convertedPaths = new Set<string>();
  /** Where each group is now, by where it was */
  const places = new Map<string, string>();
  const next = mapGroups(fields, before, (g) => {
    places.set(g.was, g.at);
    const names = plan.renames.get(g.container);
    const out: Json = {};
    const moved: Json = {};
    for (const [key, value] of Object.entries(g.values)) {
      // What every item has whatever its type lists (a page's title) is not the field's to take away
      const kept = g.container === '' && builtIn.includes(key);
      const gone = plan.retire.findIndex((r) => r.container === g.container && r.key === key);
      if (gone >= 0) {
        if (kept) out[key] = value;
        else if (holds(value)) taken.push({ field: gone, at: g.at, value });
        continue;
      }
      const change = plan.convert.find((c) => c.container === g.container && c.key === key);
      if (change && holds(value)) convertedPaths.add(join(g.container, key));
      const now = change ? converted(value, change.how) : value;
      const to = names?.get(key);
      if (to === undefined) out[key] = now;
      else {
        if (kept) out[key] = value;
        moved[to] = now;
        if (holds(value)) renamed.add(join(g.container, key));
      }
    }
    // What was moved here wins from a value left behind under that key by some field long gone
    g.values = { ...out, ...moved };
  }, (container, key) => plan.renames.get(container)?.get(key) ?? key);
  return { fields: next, taken, renamed, converted: convertedPaths, places };
}

export interface ChangeInput {
  name?: string | undefined;
  schema?: Schema | undefined;
  renames?: Record<string, string> | undefined;
  /** The version the change was made to: refused when there is a newer one */
  base_version?: number | undefined;
  /** The versions of the library's components that the copies in `schema.components` were read at */
  component_versions?: Record<string, number> | undefined;
}

/** Items that fit their type now and would not after the change: refused when they are next published. */
export interface NewlyRefused {
  items: number;
  by_problem: Record<string, number>;
  examples: Array<{ id: string; slug?: string; item?: number; locale: string; problems: Array<{ path: string; code: string; message: string }> }>;
}

/**
 * A page type that stops offering a component keeps its definition for as long as its content, or a field taken out
 * of it, has blocks of it. Otherwise nothing would describe them, and a change to the component would pass them by.
 */
async function withHeld(tx: Tx, id: string, before: Schema, after: Schema): Promise<Schema> {
  const dropped = Object.keys(componentsOf(before)).filter((key) => !has(componentsOf(after), key));
  if (!dropped.length) return after;
  const held = new Set<string>();
  for (const f of await tx.retiredField.findMany({ where: { pageTypeId: id }, select: { container: true, definition: true } })) {
    for (const name of namesIn([f.definition])) held.add(name);
    const inside = /^components\.([^.]+)/.exec(f.container)?.[1];
    if (inside) held.add(inside);
  }
  if (!dropped.every((key) => held.has(key))) for await (const owners of ownersOf(tx, 'page_type', id)) for (const o of owners) for (const v of o.versions) for (const key of componentsIn(v.fields, before)) held.add(key);
  // With what those hold in turn
  const keep = new Map(Object.entries(componentsOf(before)).map(([key, c]) => [key, c as ComponentDefinition]));
  const kept = Object.fromEntries(dropped.filter((key) => held.has(key)).map((key) => [key, structuredClone(componentsOf(before)[key]!)]));
  return Object.keys(kept).length ? withComponents({ ...after, components: { ...componentsOf(after), ...kept } }, keep) : after;
}

/** `trusted`: a schema that was checked already, or comes from another environment, where what it refers to may still be on its way */
export async function change(tx: Tx, kind: TypeKind, organizationId: string, id: string, input: ChangeInput, apply: boolean, options: { trusted?: boolean; at?: Date } = {}) {
  const type = await lockType(tx, kind, organizationId, id);
  if (!input.schema) {
    if (Object.keys(input.renames ?? {}).length) throw ApiError.validationError({ renames: ['Send the whole new schema with it, in which the fields have their new keys'] });
    if (apply && input.name !== undefined) await saveType(tx, kind, id, { name: input.name });
    return { changes: null, refused: null, warnings: [] as string[], touched: [] as Owner[], type, lists: [] as string[] };
  }
  const before = type.schema;
  const after = kind === 'page_type' ? await withHeld(tx, id, before, structuredClone(input.schema)) : structuredClone(input.schema);
  if (!options.trusted) await assertReferencesExist(organizationId, { kind, name: type.key }, after as never, before, tx);
  const plan = planChange(before, after, input.renames);
  const builtIn = BUILT_IN[kind === 'page_type' ? 'page' : 'collection_item'];
  const top = plan.renames.get('');
  // Its values would land on what every item has there already
  for (const [from, to] of top ?? []) if (builtIn.includes(to)) throw ApiError.validationError({ [`renames.${from}`]: [`Every ${kind === 'page_type' ? 'page' : 'item'} has a "${to}" already: values of "${from}" cannot be moved over it`] });
  // SEO settings sent back as they are name the fields by their old keys
  if (top && before.seo) after.seo = renameInSeo(after.seo, top, before.seo);
  // Spec 072: a template this save sets or changes names only variables that exist, and only fields of the type
  const templateErrors = options.trusted ? {} : changedTemplateProblems(after.seo as never, (before.seo ?? null), { fields: fieldKeysOf(after.fields), oldTitleNames: true });
  if (Object.keys(templateErrors).length) throw ApiError.validationError(Object.fromEntries(Object.entries(templateErrors).map(([k, v]) => [`schema.seo.${k}`, v])));

  const labels = new Map<string, string | null>();
  const label = (container: string, key: string) => labels.get(join(container, key)) ?? null;
  const learn = (container: string, defs: Def[]) => {
    for (const d of defs) {
      labels.set(join(container, d.key), d.name ?? null);
      const held = groupOf(d, container, before);
      if (held && !held.shared) learn(held.container, held.defs);
    }
  };
  learn('', before.fields ?? []);
  for (const [name, c] of Object.entries(before.components ?? {})) learn(`components.${name}`, c.fields ?? []);

  const existing = await tx.retiredField.findMany({ where: kind === 'page_type' ? { pageTypeId: id } : { collectionId: id }, select: { id: true, container: true, key: true } });
  // Its rows would go away with it, and with them the places its own retired values belong to
  for (const r of plan.retire) {
    const held = groupOf(r.definition, r.container, before);
    const inside = held && !held.shared ? existing.filter((f) => f.container === held.container || f.container.startsWith(`${held.container}.`)) : [];
    if (inside.length) throw new ApiError({ status: 409, code: 'RETIRED_FIELDS_INSIDE', message: `"${join(r.container, r.key)}" has retired fields inside it (${inside.map((f) => join(f.container, f.key)).join(', ')}). Restore or purge them first.` });
  }

  // Blocks are where the values of a component's retired fields belong. With the field that holds the blocks retired
  // too, neither could be put back whole: one of the two has to be settled first
  if (kind === 'page_type') {
    const shows = (defs: unknown): Set<string> => {
      const all = new Set<string>();
      const queue = [...namesIn(defs)];
      while (queue.length) { const c = queue.pop()!; if (all.has(c)) continue; all.add(c); queue.push(...namesIn(componentsOf(before)[c]?.fields)); }
      return all;
    };
    const partOf = (container: string) => /^components\.([^.]+)/.exec(container)?.[1];
    const held = await tx.retiredField.findMany({ where: { pageTypeId: id }, select: { container: true, key: true, definition: true } });
    for (const r of plan.retire) {
      const offered = shows([r.definition]);
      const inside = held.filter((f) => offered.has(partOf(f.container) ?? ''));
      if (inside.length) throw new ApiError({ status: 409, code: 'RETIRED_FIELDS_INSIDE', message: `"${join(r.container, r.key)}" shows components that have retired fields (${inside.map((f) => join(f.container, f.key)).join(', ')}). Restore or purge them first.` });
      const part = partOf(r.container);
      const around = part ? held.filter((f) => !partOf(f.container) && shows([f.definition]).has(part)) : [];
      if (around.length) throw new ApiError({ status: 409, code: 'RETIRED_FIELDS_INSIDE', message: `Blocks of "${part}" are kept in the retired ${around.length === 1 ? 'field' : 'fields'} ${around.map((f) => `"${join(f.container, f.key)}"`).join(', ')}. Restore or purge ${around.length === 1 ? 'it' : 'them'} before removing "${join(r.container, r.key)}".` });
    }
  }

  const counts = { renamed: new Map<string, Counter>(), retired: plan.retire.map(() => new Counter()), converted: new Map<string, Counter>(), all: new Counter() };
  const count = (map: Map<string, Counter>, path: string, owner: string) => { if (!map.has(path)) map.set(path, new Counter()); map.get(path)!.add(owner); };
  const work = plan.renames.size > 0 || plan.retire.length > 0 || plan.convert.length > 0;
  const touched: Owner[] = [];
  const now = new Date();
  const retiredIds = new Map<number, string>();
  const refused: NewlyRefused = { items: 0, by_problem: {}, examples: [] };

  if (work || !apply) {
    for await (const owners of ownersOf(tx, kind, id)) {
      const old: Entry[] = [];
      const next: Entry[] = [];
      const told: Array<{ owner: Owner; locale: string }> = [];
      const values = apply && existing.length && plan.moved.size
        ? await tx.retiredValue.findMany({ where: { retiredFieldId: { in: existing.map((f) => f.id) }, ...(kind === 'page_type' ? { pageVersionId: { in: owners.flatMap((o) => o.versions.map((v) => v.id)) } } : { itemVersionId: { in: owners.flatMap((o) => o.versions.map((v) => v.id)) } }) }, select: { id: true, at: true, pageVersionId: true, itemVersionId: true } })
        : [];
      const taken: Prisma.RetiredValueCreateManyInput[] = [];
      for (const owner of owners) {
        const newest = new Map(owner.versions.map((v) => [v.locale, v.id]));
        let changed = false;
        for (const v of owner.versions) {
          const done = work ? transform(v.fields, before, plan, builtIn) : { fields: v.fields, taken: [], renamed: new Set<string>(), converted: new Set<string>(), places: new Map<string, string>() };
          for (const path of done.renamed) count(counts.renamed, path, owner.id);
          for (const path of done.converted) count(counts.converted, path, owner.id);
          for (const field of new Set(done.taken.map((t) => t.field))) counts.retired[field]!.add(owner.id);
          const seo = top ? renameInSeo(v.seo, top) : v.seo;
          const own = JSON.stringify([done.fields, seo]) !== JSON.stringify([v.fields, v.seo]);
          if (own) { counts.all.add(owner.id); changed = true; }
          if (apply && own) {
            for (const t of done.taken) {
              if (!retiredIds.has(t.field)) {
                const r = plan.retire[t.field]!;
                retiredIds.set(t.field, (await tx.retiredField.create({
                  data: {
                    organizationId, ...(kind === 'page_type' ? { pageTypeId: id } : { collectionId: id }), container: r.into, key: r.key, reason: r.reason, definition: r.definition as unknown as Prisma.InputJsonValue, retiredAt: options.at ?? now,
                    ...('savedBy' in savedByNow() && { retiredBy: savedByNow().savedBy }),
                  },
                })).id);
              }
              taken.push({ retiredFieldId: retiredIds.get(t.field)!, ...(kind === 'page_type' ? { pageVersionId: v.id } : { itemVersionId: v.id }), at: t.at, value: t.value as Prisma.InputJsonValue });
            }
            await saveVersion(tx, kind, v.id, done.fields, seo ?? undefined);
          }
          // Values retired earlier stay with their row when what holds the row is renamed
          for (const row of values) if ((row.pageVersionId ?? row.itemVersionId) === v.id && (done.places.get(row.at) ?? row.at) !== row.at) await tx.retiredValue.update({ where: { id: row.id }, data: { at: done.places.get(row.at)! } });
          if (!apply && !owner.trashed && newest.get(v.locale) === v.id) {
            const entry = kind === 'page_type' ? 'page' as const : 'collection_item' as const;
            old.push({ kind: entry, schema: before, fields: v.fields, stored: v.fields });
            next.push({ kind: entry, schema: after, fields: done.fields, stored: done.fields });
            told.push({ owner, locale: v.locale });
          }
        }
        if (changed) touched.push({ ...owner, versions: [] });
      }
      if (taken.length) await tx.retiredValue.createMany({ data: taken });
      if (apply && top) {
        // A review note about a field stays with it. Through a name of its own first, so that two can swap
        const about = { organizationId, contentType: kind === 'page_type' ? 'PAGE' as const : 'COLLECTION_ITEM' as const, contentId: { in: owners.map((o) => o.id) } };
        for (const [key] of top) await tx.contentNote.updateMany({ where: { ...about, anchorField: `fields.${key}` }, data: { anchorField: `~fields.${key}` } });
        for (const [key, to] of top) await tx.contentNote.updateMany({ where: { ...about, anchorField: `~fields.${key}` }, data: { anchorField: `fields.${to}` } });
      }
      if (!apply && next.length) {
        const [was, will] = [await problemsOf(organizationId, old, tx), await problemsOf(organizationId, next, tx)];
        const items = new Set<string>();
        will.forEach((problems, i) => {
          if (!problems.length || was[i]!.length) return;
          const { owner, locale } = told[i]!;
          items.add(owner.id);
          for (const p of problems) refused.by_problem[p.code] = (refused.by_problem[p.code] ?? 0) + 1;
          if (refused.examples.length < LISTED) refused.examples.push({ id: owner.id, ...(owner.slug !== undefined ? { slug: owner.slug } : { item: owner.numericId! }), locale, problems: problems.slice(0, 10) });
        });
        refused.items += items.size;
      }
    }
    // Blocks kept in a retired field follow a change to their component (renames, conversions), as live ones do
    const parts = new Set([...plan.renames.keys(), ...plan.convert.map((c) => c.container)].map((c) => /^components\.([^.]+)/.exec(c)?.[1]).filter((c): c is string => !!c));
    if (apply && parts.size) {
      for (const f of await tx.retiredField.findMany({ where: kind === 'page_type' ? { pageTypeId: id } : { collectionId: id }, select: { id: true, definition: true } })) {
        const definition = f.definition as unknown as Def;
        const wrapped: Schema = { fields: [definition], components: before.components ?? {} };
        if (![...usedBy(wrapped)].some((c) => parts.has(c))) continue;
        for (const v of await tx.retiredValue.findMany({ where: { retiredFieldId: f.id }, select: { id: true, value: true } })) {
          const value = transform({ [definition.key]: v.value }, wrapped, { ...plan, retire: [] }).fields[definition.key];
          if (stable(value) !== stable(v.value)) await tx.retiredValue.update({ where: { id: v.id }, data: { value: value as Prisma.InputJsonValue } });
        }
      }
    }
    if (apply) {
      for (const f of existing) {
        const to = plan.moved.get(f.container);
        if (to !== undefined) await tx.retiredField.update({ where: { id: f.id }, data: { container: to } });
      }
    }
  }
  if (apply) await saveType(tx, kind, id, { ...(input.name !== undefined && { name: input.name }), schema: after as Prisma.InputJsonValue });

  const nothing = { items: 0, versions: 0 };
  const changes: TypeChanges = {
    renamed: [...plan.renames].flatMap(([container, keys]) => [...keys].map(([key, to]) => ({ path: join(container, key), name: label(container, key), to: join(plan.moved.get(container) ?? container, to), ...(counts.renamed.get(join(container, key))?.told ?? nothing) }))),
    retired: plan.retire.map((r, i) => ({ path: join(r.container, r.key), name: label(r.container, r.key), reason: r.reason, ...counts.retired[i]!.told })),
    converted: plan.convert.map((c) => ({ path: join(c.container, c.key), name: label(c.container, c.key), from: c.from, to: c.to, ...(counts.converted.get(join(c.container, c.key))?.told ?? nothing) })),
    added: plan.added,
    ...counts.all.told,
  };
  const warnings: string[] = [];
  const list = (paths: string[]) => paths.map((p) => `"${p}"`).join(', ');
  const renamed = changes.renamed.map((r) => r.path);
  if (renamed.length) warnings.push(`Sites and integrations that read ${list(renamed)} have to read the new key from then on.`);
  const gone = changes.retired.filter((r) => r.items).map((r) => r.path);
  if (gone.length) warnings.push(`${list(gone)} will no longer be in the API's answers. The values are kept and can be restored.`);
  const lists = changes.converted.filter((c) => plan.convert.some((p) => p.how === 'to_list' && join(p.container, p.key) === c.path)).map((c) => c.path);
  if (lists.length) warnings.push(`${list(lists)} will be a list in the API's answers.`);
  if (kind === 'collection' && ['products', 'product-categories'].includes(type.key) && [...changes.renamed, ...changes.retired].length) warnings.push('The shop reads this collection by its field keys: a renamed or removed field may take products out of the shop.');
  return { changes, refused, warnings, touched, type, lists };
}

/** Visitors see the changed fields at once: tell webhooks and share cards, as for any other change to live content. */
export async function announce(kind: TypeKind, organizationId: string, type: TypeRow, touched: Owner[]): Promise<void> {
  if (!touched.length) return;
  for (const o of touched) {
    if (o.trashed || o.status !== 'PUBLISHED') continue;
    if (kind === 'page_type') await emitContentEvent(organizationId, 'page', { action: 'updated', status: 'published' }, { slug: o.slug, page_type: type.key });
    else await emitContentEvent(organizationId, 'collection_item', { action: 'updated', status: 'published' }, { collection: type.key, id: o.numericId });
  }
  void requestShareCards(organizationId);
}

/** The change with the component library taken into account: see `settle` */
async function prepared(tx: Tx, kind: TypeKind, organizationId: string, id: string, input: ChangeInput): Promise<{ next: ChangeInput; settled: Settled | null }> {
  await lockModel(tx, organizationId);
  if (kind !== 'page_type' || !input.schema) return { next: input, settled: null };
  const type = await findType(tx, kind, organizationId, id);
  const settled = await settle(tx, organizationId, type.key, type.schema, input.schema);
  await assertFreshComponents(tx, organizationId, settled.changes, input.component_versions);
  return { next: { ...input, schema: settled.schema }, settled };
}

export async function createPageType(organizationId: string, input: { name: string; slug: string; schema: Schema }) {
  return prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    const { schema, write } = await settle(tx, organizationId, input.slug, null, input.schema);
    await assertReferencesExist(organizationId, { kind: 'page_type', name: input.slug }, schema as never, null, tx);
    for (const [key, definition] of write) await saveComponent(tx, organizationId, key, definition);
    const created = await tx.pageType.create({ data: { name: input.name, slug: input.slug, schema: schema as Prisma.InputJsonValue, organizationId } });
    await recordModel(tx, organizationId);
    return created;
  }, LIMITS);
}

/** What `updateType` with the same input would do. Changes nothing. */
export async function previewTypeChange(kind: TypeKind, organizationId: string, id: string, input: ChangeInput) {
  const { changes, refused, warnings } = await prisma.$transaction(async (tx) => {
    const { next } = await prepared(tx, kind, organizationId, id, input);
    return change(tx, kind, organizationId, id, next, false);
  }, LIMITS);
  return { changes, refused_when_next_published: refused, warnings };
}

export async function updateType(kind: TypeKind, organizationId: string, id: string, input: ChangeInput): Promise<TypeChanges | null> {
  const { changes, touched, type } = await prisma.$transaction(async (tx) => {
    const { next, settled } = await prepared(tx, kind, organizationId, id, input);
    await assertFreshModel(tx, kind, id, input.base_version);
    const done = await change(tx, kind, organizationId, id, next, true);
    for (const [key, definition] of settled?.write ?? []) await saveComponent(tx, organizationId, key, definition);
    // Kept for Copy and sync. A rename inside a component that went to the library is the component's
    const own: Record<string, string> = {};
    const shared = new Map<string, Record<string, string>>();
    const split = (moves: Record<string, string>, mine: Record<string, string>, theirs: Map<string, Record<string, string>>) => {
      for (const [path, to] of Object.entries(moves)) {
        const [first, key, ...rest] = path.split('.');
        if (kind === 'page_type' && first === 'components' && key && rest.length && settled?.write.has(key)) theirs.set(key, { ...theirs.get(key), [rest.join('.')]: to });
        else mine[path] = to;
      }
    };
    split(input.renames ?? {}, own, shared);
    const [mine, theirs] = [{} as Record<string, string>, new Map<string, Record<string, string>>()];
    split({ ...removals(done.changes?.retired ?? []), ...input.renames }, mine, theirs);
    await recordRenames(tx, organizationId, kind, done.type.key, mine);
    for (const [key, moves] of theirs) await recordRenames(tx, organizationId, 'component', key, moves);
    await recordModel(tx, organizationId, { renames: new Map([[`${kind}:${done.type.key}`, own], ...[...shared].map(([key, r]): [string, Record<string, string>] => [`component:${key}`, r])]) });
    return done;
  }, LIMITS);
  await announce(kind, organizationId, type, touched);
  return changes;
}

const ofType = (kind: TypeKind, id: string) => (kind === 'page_type' ? { pageTypeId: id } : { collectionId: id });

export async function listRetired(kind: TypeKind, organizationId: string, id: string) {
  await findType(prisma, kind, organizationId, id);
  const rows = await prisma.retiredField.findMany({ where: { organizationId, ...ofType(kind, id) }, orderBy: [{ retiredAt: 'desc' }, { id: 'asc' }] });
  const counts = rows.length
    ? await prisma.$queryRaw<Array<{ id: string; items: bigint; versions: bigint }>>`
        SELECT v."retiredFieldId" AS id, COUNT(DISTINCT COALESCE(p."pageId", i."collectionItemId")) AS items, COUNT(DISTINCT COALESCE(p."id", i."id")) AS versions
        FROM "RetiredValue" v LEFT JOIN "PageVersion" p ON p."id" = v."pageVersionId" LEFT JOIN "CollectionItemVersion" i ON i."id" = v."itemVersionId"
        WHERE v."retiredFieldId" IN (${Prisma.join(rows.map((r) => r.id))}) GROUP BY 1`
    : [];
  return rows.map((r) => {
    const c = counts.find((x) => x.id === r.id);
    return { id: r.id, path: join(r.container, r.key), key: r.key, definition: r.definition as unknown as Def, reason: r.reason, retired_at: r.retiredAt.toISOString(), items: Number(c?.items ?? 0), versions: Number(c?.versions ?? 0) };
  });
}

/**
 * Puts a retired field back at the end of its list, with its values where they were. A version saved since has
 * none of its own: it gets those of the version before it, and inside a repeater or block, those of the entry
 * that is otherwise the same.
 */
export async function restoreIn(tx: Tx, kind: TypeKind, organizationId: string, id: string, retiredId: string, newKey?: string) {
  const type = await lockType(tx, kind, organizationId, id);
  const field = await tx.retiredField.findFirst({ where: { id: retiredId, organizationId, ...ofType(kind, id) } });
  if (!field) throw ApiError.notFound('Retired field');
  const key = newKey ?? field.key;
  const schema = structuredClone(type.schema);
  const defs = fieldsAt(schema, field.container);
  if (!defs) throw new ApiError({ status: 409, code: 'NO_PLACE_FOR_FIELD', message: `"${field.container}", which this field was in, is not in the type any more. Put that back first.` });
  if (defs.some((d) => d.key === key)) throw new ApiError({ status: 409, code: 'FIELD_KEY_TAKEN', message: `There is a field "${key}" there now. Send another \`key\` to restore this one under.` });
  const library = kind === 'page_type' ? await loadLibrary(tx, organizationId) : (new Map() as Library);
  const definition: Def = { ...(field.definition as unknown as Def), key };
  const missing = [definition.component, ...((definition.components as string[] | undefined) ?? [])].filter((c): c is string => typeof c === 'string' && !has(schema.components, c) && !library.has(c));
  if (missing.length) throw new ApiError({ status: 409, code: 'COMPONENT_MISSING', message: `This field uses components the type no longer has: ${missing.join(', ')}. Put them back first.` });

  const all = new Counter();
  const touched: Owner[] = [];
  for await (const owners of ownersOf(tx, kind, id)) {
    const ids = owners.flatMap((o) => o.versions.map((v) => v.id));
    const values = await tx.retiredValue.findMany({ where: { retiredFieldId: retiredId, ...(kind === 'page_type' ? { pageVersionId: { in: ids } } : { itemVersionId: { in: ids } }) } });
    const byVersion = new Map<string, Map<string, unknown>>();
    for (const v of values) {
      const version = (v.pageVersionId ?? v.itemVersionId)!;
      byVersion.set(version, (byVersion.get(version) ?? new Map<string, unknown>()).set(v.at, v.value));
    }
    for (const owner of owners) {
      /** Per language: what the version before had, by what the group around it looked like */
      const previous = new Map<string, Map<string, unknown>>();
      let changed = false;
      for (const v of owner.versions) {
        const own = byVersion.get(v.id);
        const since = v.createdAt > field.retiredAt;
        const before = previous.get(v.locale);
        const now = new Map<string, unknown>();
        /** Rows that look the same without the field are told apart by their order */
        const seen = new Map<string, number>();
        let filled = false;
        const fields = mapGroups(v.fields, type.schema, (g) => {
          if (g.container !== field.container) return;
          const same = g.container ? stable(g.values) : '';
          seen.set(same, (seen.get(same) ?? 0) + 1);
          const looks = `${seen.get(same)}:${same}`;
          const value = own?.has(g.at) ? own.get(g.at) : since ? before?.get(looks) : undefined;
          if (value === undefined) return;
          now.set(looks, value);
          g.values = { ...g.values, [key]: value };
          filled = true;
        });
        previous.set(v.locale, now);
        if (!filled) continue;
        await saveVersion(tx, kind, v.id, fields);
        all.add(owner.id);
        changed = true;
      }
      if (changed) touched.push({ ...owner, versions: [] });
    }
  }
  defs.push(definition);
  await saveType(tx, kind, id, { schema: withComponents(schema, library) as Prisma.InputJsonValue });
  await tx.retiredField.delete({ where: { id: retiredId } });
  await unremove(tx, organizationId, kind, type.key, join(field.container, field.key), key, field.retiredAt);
  return { type, touched, definition, returned: { path: join(field.container, key), key: field.key, retired_at: field.retiredAt.toISOString() }, restored: { path: join(field.container, key), ...all.told } };
}

/** Deletes a retired field's values for good. `confirm` is its key, typed by whoever decides it. */
export async function purgeRetired(kind: TypeKind, organizationId: string, id: string, retiredId: string, confirm: string) {
  const field = (await listRetired(kind, organizationId, id)).find((f) => f.id === retiredId);
  if (!field) throw ApiError.notFound('Retired field');
  if (confirm !== field.key) throw ApiError.validationError({ confirm: [`Send the field's key, "${field.key}", to delete its values for good`] });
  // Not while a restore is counting on it
  await prisma.$transaction(async (tx) => { await lockModel(tx, organizationId); await tx.retiredField.deleteMany({ where: { id: retiredId } }); }, LIMITS);
  return { path: field.path, items: field.items, versions: field.versions };
}
