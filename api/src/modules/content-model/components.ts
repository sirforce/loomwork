/**
 * Reading and changing the component library (spec 079, 4.2).
 *
 * A change to a component is a change to every page type that has the library's definition: each goes through
 * `change()`, so their content follows by the same rules (4.4), all in one transaction. A page type with a
 * definition of its own under the same key is left alone.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { announce, change, Counter, findType, ownersOf, restoreIn, saveType, saveVersion, type NewlyRefused, type Owner, type TypeChanges, type TypeKind, type TypeRow } from './change-type.js';
import { planChange } from './change-plan.js';
import { fieldsAt, isObject, join, mapGroups, stable, type Def, type Json, type Schema } from './groups.js';
import { componentsOf, definitionOf, has, namesIn, renameBlocks, renameInFields, renameInSchema, sameDefinition, usedBy, withComponents, type ComponentDefinition, type Library } from './library.js';
import { differing, LIMITS, loadLibrary, loadPageTypes, lockModel, recordRenames, removals, saveComponent, sharing, unremove, usesComponent, type PageTypeRow } from './library-store.js';
import { assertFreshModel, recordModel, rekeyHistory } from './history-store.js';
import type { Returned } from './history-diff.js';
import { assertReferencesExist } from './schema.js';

type Tx = Prisma.TransactionClient;
const conflict = (code: string, message: string, details?: Record<string, unknown>) => new ApiError({ status: 409, code, message, ...(details && { details }) });
const LISTED = 50;

export interface ComponentView {
  key: string;
  name: string | null;
  description: string | null;
  fields: Def[];
  /** The number of its newest version */
  version: number;
  /** Page types that show it, by slug */
  used_by: string[];
  /** Page types with a definition of their own under this key */
  differs_in: string[];
  created_at: string;
  updated_at: string;
}

export async function listComponents(organizationId: string, only?: string): Promise<ComponentView[]> {
  const rows = await prisma.component.findMany({ where: { organizationId, ...(only !== undefined && { key: only }) }, orderBy: { key: 'asc' }, include: { versions: { select: { number: true }, orderBy: { number: 'desc' }, take: 1 } } });
  const types = await loadPageTypes(prisma, organizationId);
  return rows.map((c) => ({
    key: c.key, name: c.name, description: c.description, fields: c.fields as unknown as Def[], version: c.versions[0]?.number ?? 0,
    used_by: types.filter((t) => usesComponent(t, c.key)).map((t) => t.slug),
    differs_in: differing(types, c.key, definitionOf(c)).map((t) => t.slug),
    created_at: c.createdAt.toISOString(), updated_at: c.updatedAt.toISOString(),
  }));
}
export async function getComponent(organizationId: string, key: string): Promise<ComponentView> {
  const [found] = await listComponents(organizationId, key);
  if (!found) throw ApiError.notFound('Component');
  return found;
}

async function assertFieldsExist(tx: Tx, organizationId: string, key: string, definition: ComponentDefinition, library: Library, stored: ComponentDefinition | null) {
  const components = Object.fromEntries([...library.keys(), key].map((k) => [k, { fields: [] }]));
  try {
    await assertReferencesExist(organizationId, { kind: 'page_type', name: '' }, { fields: definition.fields, components } as never, stored, tx);
  } catch (e) {
    // Its paths begin where a component's body does
    const errors = e instanceof ApiError && isObj(e.details) && isObj(e.details.errors) ? (e.details.errors as Record<string, string[]>) : null;
    if (!errors) throw e;
    throw ApiError.validationError(Object.fromEntries(Object.entries(errors).map(([path, messages]) => [path.replace(/^schema\./, ''), messages])));
  }
}
const isObj = isObject;

export async function createComponent(organizationId: string, key: string, definition: ComponentDefinition): Promise<ComponentView> {
  await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    const library = await loadLibrary(tx, organizationId);
    if (library.has(key)) throw ApiError.alreadyExists('Component', 'key', key);
    await assertFieldsExist(tx, organizationId, key, definition, library, null);
    await saveComponent(tx, organizationId, key, definition);
    await recordModel(tx, organizationId);
  }, LIMITS);
  return getComponent(organizationId, key);
}

export interface ComponentChange { name?: string | null | undefined; description?: string | null | undefined; fields?: Def[] | undefined; renames?: Record<string, string> | undefined; base_version?: number | undefined }
export interface ComponentChanges extends TypeChanges { page_types: Array<{ slug: string; items: number; versions: number }> }
interface Told { type: TypeRow; touched: Owner[] }

const unprefixed = (key: string, path: string) => (path.startsWith(`components.${key}.`) ? path.slice(`components.${key}.`.length) : path);

/** Changes a component and every page type that shares it, or (`apply` false) tells what that would do. */
export async function changeComponent(tx: Tx, organizationId: string, key: string, input: ComponentChange, apply: boolean, options: { trusted?: boolean; /** Off when a sync repeats what is on record already */ record?: boolean } = {}) {
  const library = await loadLibrary(tx, organizationId);
  const before = library.get(key);
  if (!before) throw ApiError.notFound('Component');
  if (!input.fields && Object.keys(input.renames ?? {}).length) throw ApiError.validationError({ renames: ['Send the whole new list of fields with it, in which the fields have their new keys'] });
  const pick = (sent: string | null | undefined, was: string | undefined) => (sent === undefined ? was : (sent ?? undefined));
  const after = definitionOf({ name: pick(input.name, before.name), description: pick(input.description, before.description), fields: input.fields ?? before.fields });
  if (!options.trusted) await assertFieldsExist(tx, organizationId, key, after, library, before);
  // Checked here too, so that a component no page type has is held to the same rules
  const plan = planChange({ fields: before.fields }, { fields: after.fields }, input.renames);

  const next: Library = new Map(library).set(key, after);
  const at = new Date();
  const told: Told[] = [];
  const all: ComponentChanges = { renamed: [], retired: [], converted: [], added: plan.added, items: 0, versions: 0, page_types: [] };
  const refused: NewlyRefused = { items: 0, by_problem: {}, examples: [] };
  const lists = new Set<string>();
  /** The same field in another page type adds to the first one's counts */
  const add = <C extends { path: string; items: number; versions: number }>(into: C[], from: C[]) => {
    for (const c of from) {
      const path = unprefixed(key, c.path);
      const known = into.find((x) => x.path === path);
      if (known) { known.items += c.items; known.versions += c.versions; } else into.push({ ...c, path });
    }
  };
  for (const t of sharing(await loadPageTypes(tx, organizationId), key, before)) {
    const schema = withComponents({ ...t.schema, components: { ...componentsOf(t.schema), [key]: structuredClone(after) } }, next);
    const renames = Object.fromEntries(Object.entries(input.renames ?? {}).map(([path, to]) => [`components.${key}.${path}`, to]));
    const done = await change(tx, 'page_type', organizationId, t.id, { schema, renames }, apply, { trusted: true, at });
    const c = done.changes!;
    add(all.renamed, c.renamed.map((r) => ({ ...r, to: unprefixed(key, r.to) })));
    add(all.retired, c.retired);
    add(all.converted, c.converted);
    all.items += c.items;
    all.versions += c.versions;
    all.page_types.push({ slug: t.slug, items: c.items, versions: c.versions });
    done.lists.forEach((path) => lists.add(unprefixed(key, path)));
    refused.items += done.refused!.items;
    for (const [code, n] of Object.entries(done.refused!.by_problem)) refused.by_problem[code] = (refused.by_problem[code] ?? 0) + n;
    refused.examples.push(...done.refused!.examples.slice(0, LISTED - refused.examples.length));
    told.push({ type: done.type, touched: done.touched });
  }
  if (!told.length) all.renamed = Object.entries(input.renames ?? {}).map(([path, to]) => ({ path, name: null, to: join(path.split('.').slice(0, -1).join('.'), to), items: 0, versions: 0 }));
  if (apply) {
    await saveComponent(tx, organizationId, key, after);
    if (options.record !== false) await recordRenames(tx, organizationId, 'component', key, { ...removals(plan.retire.map((r) => ({ path: join(r.container, r.key) }))), ...input.renames });
  }
  const quoted = (paths: string[]) => paths.map((p) => `"${p}"`).join(', ');
  const warnings: string[] = [];
  if (all.renamed.length) warnings.push(`Sites and integrations that read ${quoted(all.renamed.map((r) => r.path))} in this component have to read the new key from then on.`);
  const gone = all.retired.filter((r) => r.items);
  if (gone.length) warnings.push(`${quoted(gone.map((r) => r.path))} will no longer be in the API's answers. The values are kept and can be restored.`);
  if (lists.size) warnings.push(`${quoted([...lists])} will be a list in the API's answers.`);
  const own = differing(await loadPageTypes(tx, organizationId), key, apply ? after : before).map((t) => t.slug);
  if (own.length) warnings.push(`${own.join(', ')} ${own.length === 1 ? 'has a definition of its own' : 'have definitions of their own'} under this key and ${own.length === 1 ? 'does' : 'do'} not change.`);
  return { changes: all, refused, warnings, told };
}

export async function previewComponentChange(organizationId: string, key: string, input: ComponentChange) {
  const { changes, refused, warnings } = await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    return changeComponent(tx, organizationId, key, input, false);
  }, LIMITS);
  return { changes, refused_when_next_published: refused, warnings };
}
const tell = async (organizationId: string, told: Told[]) => { for (const { type, touched } of told) await announce('page_type', organizationId, type, touched); };

export async function updateComponent(organizationId: string, key: string, input: ComponentChange): Promise<ComponentChanges> {
  const { changes, told } = await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    const row = await tx.component.findUnique({ where: { organizationId_key: { organizationId, key } }, select: { id: true } });
    if (row) await assertFreshModel(tx, 'component', row.id, input.base_version);
    const done = await changeComponent(tx, organizationId, key, input, true);
    await recordModel(tx, organizationId, { renames: new Map([[`component:${key}`, input.renames ?? {}]]) });
    return done;
  }, LIMITS);
  await tell(organizationId, told);
  return changes;
}

// ---------------------------------------------------------------- the key of a component

/** Content with every block `from` named `to`, at any depth */
function blocksRenamed(fields: Json, schema: Schema, from: string, to: string): Json {
  return mapGroups(fields, schema, (g) => {
    for (const d of fieldsAt(schema, g.container) ?? []) if (d.type === 'component_picker' && Array.isArray(g.values[d.key])) g.values = { ...g.values, [d.key]: renameBlocks(g.values[d.key], from, to) };
  });
}

/** One page type's schema, content and retired fields, with component `from` as `to` */
async function renameInType(tx: Tx, organizationId: string, t: PageTypeRow, from: string, to: string): Promise<Told & { items: number; versions: number }> {
  const type = await findType(tx, 'page_type', organizationId, t.id);
  const before = structuredClone(type.schema);
  const all = new Counter();
  const touched: Owner[] = [];
  for await (const owners of ownersOf(tx, 'page_type', t.id)) {
    for (const owner of owners) {
      let changed = false;
      for (const v of owner.versions) {
        const fields = blocksRenamed(v.fields, before, from, to);
        if (JSON.stringify(fields) === JSON.stringify(v.fields)) continue;
        await saveVersion(tx, 'page_type', v.id, fields);
        all.add(owner.id);
        changed = true;
      }
      if (changed) touched.push({ ...owner, versions: [] });
    }
  }
  for (const f of await tx.retiredField.findMany({ where: { pageTypeId: t.id }, include: { values: true } })) {
    const definition = f.definition as unknown as Def;
    const [renamed] = renameInFields([definition], from, to);
    const inside = f.container === `components.${from}` || f.container.startsWith(`components.${from}.`);
    if (!inside && stable(renamed) === stable(definition)) continue;
    await tx.retiredField.update({ where: { id: f.id }, data: { definition: renamed as unknown as Prisma.InputJsonValue, ...(inside && { container: `components.${to}${f.container.slice(`components.${from}`.length)}` }) } });
    for (const v of f.values) {
      const value = blocksRenamed({ [definition.key]: v.value }, { fields: [definition], components: componentsOf(before) }, from, to)[definition.key];
      if (stable(value) !== stable(v.value)) await tx.retiredValue.update({ where: { id: v.id }, data: { value: value as Prisma.InputJsonValue } });
    }
  }
  await saveType(tx, 'page_type', t.id, { schema: (has(before, 'components') ? renameInSchema(before, from, to) : { ...before, fields: renameInFields(before.fields, from, to) }) as Prisma.InputJsonValue });
  await rekeyHistory(tx, { pageTypeId: t.id }, from, to);
  return { type, touched, ...all.told };
}

/** Gives a component another key, in the library, in every page type and in the blocks of their content. */
export async function renameComponent(tx: Tx, organizationId: string, from: string, to: string, options: { record?: boolean } = {}): Promise<{ told: Told[]; items: number; versions: number; page_types: string[] }> {
  const library = await loadLibrary(tx, organizationId);
  const definition = library.get(from);
  if (!definition) throw ApiError.notFound('Component');
  const types = await loadPageTypes(tx, organizationId);
  if (library.has(to) || types.some((t) => has(componentsOf(t.schema), to))) throw conflict('COMPONENT_KEY_TAKEN', `There is a component "${to}" already.`);
  const own = differing(types, from, definition).map((t) => t.slug);
  if (own.length) throw conflict('COMPONENT_DIFFERS', `${own.join(', ')} ${own.length === 1 ? 'has a definition of its own' : 'have definitions of their own'} under "${from}". Give ${own.length === 1 ? 'it' : 'those'} another key first, or save the page type with the library's definition.`, { page_types: own });
  const done: Array<Told & { items: number; versions: number }> = [];
  for (const t of types) {
    // Also a type that only names it inside a component it carries
    const shows = has(componentsOf(t.schema), from) || stable(renameInSchema(t.schema, from, to)) !== stable({ ...t.schema, components: componentsOf(t.schema) });
    // The others may have blocks of it from before, in content or in a field that was taken out, and versions with it
    const one = await renameInType(tx, organizationId, t, from, to);
    if (shows || one.items) done.push(one);
  }
  for (const [key, c] of library) {
    if (key === from) continue;
    const fields = renameInFields(c.fields, from, to);
    if (stable(fields) !== stable(c.fields)) await saveComponent(tx, organizationId, key, { ...c, fields });
  }
  await tx.component.update({ where: { organizationId_key: { organizationId, key: from } }, data: { key: to } });
  await saveComponent(tx, organizationId, to, { ...definition, fields: renameInFields(definition.fields, from, to) });
  await rekeyHistory(tx, { organizationId, componentId: { not: null } }, from, to);
  await tx.contentModelRename.updateMany({ where: { organizationId, kind: 'component', key: from }, data: { key: to } });
  if (options.record !== false) await recordRenames(tx, organizationId, 'component', to, {}, from);
  return { told: done, items: done.reduce((n, d) => n + d.items, 0), versions: done.reduce((n, d) => n + d.versions, 0), page_types: done.map((d) => d.type.key) };
}

export async function rekeyComponent(organizationId: string, from: string, to: string) {
  const { told, ...counts } = await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    const done = await renameComponent(tx, organizationId, from, to);
    await recordModel(tx, organizationId, { rekeyed: new Map([[`component:${to}`, { from, to }]]) });
    return done;
  }, LIMITS);
  await tell(organizationId, told);
  return { from, key: to, ...counts };
}

/**
 * Gives one page type a component of its own: its definition gets key `to`, in the type, its blocks and the
 * library. Settles a definition that differs from the library's, and lets a shared one be changed for one type.
 */
export async function separateInType(tx: Tx, organizationId: string, typeId: string, from: string, to: string, options: { record?: boolean } = {}) {
  const library = await loadLibrary(tx, organizationId);
  const types = await loadPageTypes(tx, organizationId);
  const t = types.find((x) => x.id === typeId);
  if (!t) throw ApiError.notFound('Page type');
  const mine = componentsOf(t.schema);
  if (!has(mine, from)) throw ApiError.notFound('Component');
  const definition = { ...definitionOf(mine[from]), fields: renameInFields(definitionOf(mine[from]).fields, from, to) };
  if (types.some((x) => has(componentsOf(x.schema), to)) || (library.has(to) && !sameDefinition(library.get(to), definition))) throw conflict('COMPONENT_KEY_TAKEN', `There is a component "${to}" already.`);
  // Renamed inside another shared component, that one would no longer be the library's
  const holding = Object.entries(mine).filter(([key, c]) => key !== from && library.has(key) && sameDefinition(c, library.get(key)) && namesIn(c.fields).has(from)).map(([key]) => key);
  if (holding.length) throw conflict('COMPONENT_SHARED', `The shared component "${holding[0]}" shows "${from}" too. Give "${holding[0]}" a key of its own in this page type first.`, { components: holding });
  const done = await renameInType(tx, organizationId, t, from, to);
  await saveComponent(tx, organizationId, to, definition);
  if (options.record !== false) await recordRenames(tx, organizationId, 'page_type', t.slug, { [`components.${from}`]: to });
  return done;
}
export async function separateComponent(organizationId: string, typeId: string, from: string, to: string) {
  const { type, touched, items, versions } = await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    const done = await separateInType(tx, organizationId, typeId, from, to);
    await recordModel(tx, organizationId, { rekeyed: new Map([[`page_type:${done.type.key}`, { from, to }]]) });
    return done;
  }, LIMITS);
  await tell(organizationId, [{ type, touched }]);
  return { page_type: type.key, from, key: to, items, versions };
}

// ---------------------------------------------------------------- deleting

/** Items whose stored content has a block of this name, whatever their type offers now */
async function itemsWithBlock(tx: Tx, types: PageTypeRow[], key: string) {
  const found: Array<{ id: string; page_type: string; slug: string }> = [];
  for (const t of types) {
    for await (const owners of ownersOf(tx, 'page_type', t.id)) {
      for (const o of owners) if (o.versions.some((v) => stable(blocksRenamed(v.fields, t.schema, key, `${key}#`)) !== stable(v.fields))) found.push({ id: o.id, page_type: t.slug, slug: o.slug ?? '' });
    }
  }
  return found;
}

export async function deleteComponent(organizationId: string, key: string, confirm: string): Promise<{ key: string; items: number }> {
  return prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    const library = await loadLibrary(tx, organizationId);
    if (!library.has(key)) throw ApiError.notFound('Component');
    const types = await loadPageTypes(tx, organizationId);
    const page_types = types.filter((t) => usedBy(t.schema).has(key)).map((t) => t.slug);
    const components = [...library].filter(([k, c]) => k !== key && namesIn(c.fields).has(key)).map(([k]) => k);
    if (page_types.length || components.length) throw conflict('COMPONENT_IN_USE', `"${key}" is offered by ${[...page_types.map((s) => `page type ${s}`), ...components.map((c) => `component ${c}`)].join(', ')}. Take it out there first.`, { page_types, components });
    const holding = await itemsWithBlock(tx, types, key);
    if (holding.length && confirm !== key) throw conflict('COMPONENT_HAS_CONTENT', `${holding.length} ${holding.length === 1 ? 'page still has' : 'pages still have'} blocks of "${key}". They stay in the content, and nothing describes them any more. Send \`confirm\` with the component's key to delete it all the same.`, { items: holding.length, examples: holding.slice(0, LISTED) });
    for (const t of types.filter((x) => has(componentsOf(x.schema), key))) {
      const { [key]: _gone, ...rest } = componentsOf(t.schema);
      await saveType(tx, 'page_type', t.id, { schema: { ...t.schema, components: rest } as Prisma.InputJsonValue });
    }
    await tx.component.delete({ where: { organizationId_key: { organizationId, key } } });
    await tx.contentModelRename.deleteMany({ where: { organizationId, kind: 'component', key } });
    await recordModel(tx, organizationId);
    return { key, items: holding.length };
  }, LIMITS);
}

// ---------------------------------------------------------------- retired fields

/** The page types that show a component as the library has it */
export async function sharedBy(organizationId: string, key: string) {
  const definition = (await loadLibrary(prisma, organizationId)).get(key);
  if (!definition) throw ApiError.notFound('Component');
  return { definition, types: sharing(await loadPageTypes(prisma, organizationId), key, definition) };
}

/** A field retired from a component left a row with every page type that had values in it: they are one field here. */
export async function retiredGroups(tx: Tx, organizationId: string, key: string) {
  const library = await loadLibrary(tx, organizationId);
  const definition = library.get(key);
  if (!definition) throw ApiError.notFound('Component');
  const types = sharing(await loadPageTypes(tx, organizationId), key, definition);
  const place = `components.${key}`;
  const rows = await tx.retiredField.findMany({ where: { organizationId, pageTypeId: { in: types.map((t) => t.id) }, OR: [{ container: place }, { container: { startsWith: `${place}.` } }] }, orderBy: [{ retiredAt: 'desc' }, { id: 'asc' }] });
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const same = stable([r.container, r.key, r.definition, r.reason, r.retiredAt.toISOString()]);
    groups.set(same, [...(groups.get(same) ?? []), r]);
  }
  return { library, definition, types, groups: [...groups.values()] };
}

export async function listComponentRetired(organizationId: string, key: string) {
  const { groups } = await retiredGroups(prisma, organizationId, key);
  const ids = groups.flat().map((r) => r.id);
  const values = ids.length ? await prisma.retiredValue.findMany({ where: { retiredFieldId: { in: ids } }, select: { retiredFieldId: true, pageVersionId: true, pageVersion: { select: { pageId: true } } } }) : [];
  return groups.map((rows) => {
    const r = rows[0]!;
    const held = values.filter((v) => rows.some((x) => x.id === v.retiredFieldId));
    return {
      id: r.id, path: unprefixed(key, join(r.container, r.key)), key: r.key, definition: r.definition as unknown as Def, reason: r.reason, retired_at: r.retiredAt.toISOString(),
      items: new Set(held.map((v) => v.pageVersion?.pageId)).size, versions: new Set(held.map((v) => v.pageVersionId)).size,
    };
  });
}

/** Puts a field back into the component, and its values into every page type that kept some. */
export async function restoreComponentIn(tx: Tx, organizationId: string, key: string, retiredId: string, newKey?: string): Promise<{ told: Told[]; returned: Returned; restored: { path: string; items: number; versions: number } }> {
  const { library, definition, types, groups } = await retiredGroups(tx, organizationId, key);
  const group = groups.find((g) => g.some((r) => r.id === retiredId));
  if (!group) throw ApiError.notFound('Retired field');
  const field = group[0]!;
  const after = structuredClone(definition);
  const done: Told[] = [];
  const counts = { path: '', items: 0, versions: 0 };
  const put: Def = { ...(field.definition as unknown as Def), key: newKey ?? field.key };
  // The types with values first: what refuses one of them refuses the whole
  for (const t of [...types].sort((a, b) => Number(group.some((r) => r.pageTypeId === b.id)) - Number(group.some((r) => r.pageTypeId === a.id)))) {
    const row = group.find((r) => r.pageTypeId === t.id);
    if (row) {
      const one = await restoreIn(tx, 'page_type', organizationId, t.id, row.id, newKey);
      done.push(one);
      counts.path = unprefixed(key, one.restored.path);
      counts.items += one.restored.items;
      counts.versions += one.restored.versions;
    } else {
      const schema = structuredClone(t.schema);
      fieldsAt(schema, field.container)!.push(structuredClone(put));
      await saveType(tx, 'page_type', t.id, { schema: withComponents(schema, library) as Prisma.InputJsonValue });
    }
  }
  fieldsAt({ components: { [key]: after } }, field.container)!.push(put);
  await saveComponent(tx, organizationId, key, after);
  await unremove(tx, organizationId, 'component', key, unprefixed(key, join(field.container, field.key)), put.key, field.retiredAt);
  return { told: done, returned: { path: unprefixed(key, join(field.container, put.key)), key: field.key, retired_at: field.retiredAt.toISOString() }, restored: counts };
}
export async function restoreComponentRetired(organizationId: string, key: string, retiredId: string, newKey?: string) {
  const { told, restored } = await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    const done = await restoreComponentIn(tx, organizationId, key, retiredId, newKey);
    await recordModel(tx, organizationId, { returned: new Map([[`component:${key}`, [done.returned]]]) });
    return done;
  }, LIMITS);
  await tell(organizationId, told);
  return restored;
}

export async function purgeComponentRetired(organizationId: string, key: string, retiredId: string, confirm: string) {
  const found = (await listComponentRetired(organizationId, key)).find((f) => f.id === retiredId);
  if (!found) throw ApiError.notFound('Retired field');
  if (confirm !== found.key) throw ApiError.validationError({ confirm: [`Send the field's key, "${found.key}", to delete its values for good`] });
  const { groups } = await retiredGroups(prisma, organizationId, key);
  const ids = groups.find((g) => g.some((r) => r.id === retiredId))!.map((r) => r.id);
  await prisma.$transaction(async (tx) => { await lockModel(tx, organizationId); await tx.retiredField.deleteMany({ where: { id: { in: ids } } }); }, LIMITS);
  return { path: found.path, items: found.items, versions: found.versions };
}

/** A retired field of a page type or collection. One of a component that the type shares goes back for all of them. */
export async function restoreRetired(kind: TypeKind, organizationId: string, id: string, retiredId: string, newKey?: string) {
  if (kind === 'page_type') {
    const row = await prisma.retiredField.findFirst({ where: { id: retiredId, organizationId, pageTypeId: id }, select: { container: true } });
    const component = row && /^components\.([^.]+)/.exec(row.container)?.[1];
    if (component) {
      const library = await loadLibrary(prisma, organizationId);
      const t = (await loadPageTypes(prisma, organizationId)).find((x) => x.id === id);
      if (t && library.has(component) && has(componentsOf(t.schema), component) && sameDefinition(componentsOf(t.schema)[component], library.get(component))) {
        const restored = await restoreComponentRetired(organizationId, component, retiredId, newKey);
        return { ...restored, path: `components.${component}.${restored.path}` };
      }
    }
  }
  const { type, touched, restored } = await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    const done = await restoreIn(tx, kind, organizationId, id, retiredId, newKey);
    await recordModel(tx, organizationId, { returned: new Map([[`${kind}:${done.type.key}`, [done.returned]]]) });
    return done;
  }, LIMITS);
  await announce(kind, organizationId, type, touched);
  return restored;
}

