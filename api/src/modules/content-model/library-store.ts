/** The component library in the database (spec 079, 4.2). The rules are in `library.ts`. */
import type { Prisma } from '@prisma/client';
import { ApiError } from '../../shared/errors/api-error.js';
import type { Schema } from './groups.js';
import { commonDefinitions, componentsOf, definitionOf, has, sameDefinition, usedBy, withComponents, type ComponentDefinition, type Library, type RenameRow } from './library.js';

type Tx = Prisma.TransactionClient;
export interface PageTypeRow { id: string; slug: string; name: string; schema: Schema }

/** One change to an environment's content model at a time: a component's change writes several page types. */
export async function lockModel(tx: Tx, organizationId: string): Promise<void> {
  await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${`loomwork-content-model:${organizationId}`}))`;
}
/**
 * For every transaction that calls `lockModel`: a change to a large type takes a while and is made whole or not at
 * all, and a small one may have to wait for it.
 */
export const LIMITS = { timeout: 120_000, maxWait: 10_000 };

export async function loadLibrary(tx: Tx, organizationId: string): Promise<Library> {
  return new Map((await tx.component.findMany({ where: { organizationId }, orderBy: { key: 'asc' } })).map((c) => [c.key, definitionOf(c)]));
}
export const loadPageTypes = async (tx: Tx, organizationId: string): Promise<PageTypeRow[]> =>
  (await tx.pageType.findMany({ where: { organizationId }, select: { id: true, slug: true, name: true, schema: true }, orderBy: { slug: 'asc' } })).map((t) => ({ ...t, schema: (t.schema ?? {}) as unknown as Schema }));

/** Page types whose copy of a component is this definition: they change with it */
export const sharing = (types: PageTypeRow[], key: string, definition: unknown): PageTypeRow[] =>
  types.filter((t) => has(componentsOf(t.schema), key) && sameDefinition(componentsOf(t.schema)[key], definition));
/** Page types with a definition of their own under this key */
export const differing = (types: PageTypeRow[], key: string, definition: unknown): PageTypeRow[] =>
  types.filter((t) => has(componentsOf(t.schema), key) && !sameDefinition(componentsOf(t.schema)[key], definition));

export async function saveComponent(tx: Tx, organizationId: string, key: string, definition: ComponentDefinition): Promise<void> {
  const data = { name: definition.name ?? null, description: definition.description ?? null, fields: definition.fields as unknown as Prisma.InputJsonValue };
  await tx.component.upsert({ where: { organizationId_key: { organizationId, key } }, create: { organizationId, key, ...data }, update: data });
}

/** Definitions that page types carry and the library has none of go into it. Changes no page type. */
export async function adopt(tx: Tx, organizationId: string): Promise<string[]> {
  const library = await loadLibrary(tx, organizationId);
  const missing = [...commonDefinitions(await loadPageTypes(tx, organizationId))].filter(([key]) => !library.has(key));
  for (const [key, definition] of missing) await saveComponent(tx, organizationId, key, definition);
  return missing.map(([key]) => key);
}

export interface Settled { schema: Schema; /** For the library, once the type is saved */ write: Library; /** Of those, the ones the library has already: its definition is replaced */ changes: string[] }
/**
 * What a page type's new schema means for the library. Components it names and does not define come from the
 * library; new ones go into it; one that only this type has is changed there too. One that other types share is
 * not changed from here, because it would change on their pages as well.
 */
export async function settle(tx: Tx, organizationId: string, slug: string, before: Schema | null, sent: Schema): Promise<Settled> {
  const library = await loadLibrary(tx, organizationId);
  const schema = withComponents(sent, library);
  const write: Library = new Map();
  const changes: string[] = [];
  let types: PageTypeRow[] | null = null;
  const refused: Array<{ key: string; used_by: string[]; had: boolean }> = [];
  for (const [key, raw] of Object.entries(componentsOf(schema))) {
    const shared = library.get(key);
    if (shared && sameDefinition(raw, shared)) continue;
    // (own keys only: every object has a `constructor`)
    const mine = has(componentsOf(before), key) ? componentsOf(before)[key] : undefined;
    if (!shared) write.set(key, definitionOf(raw));
    else if (mine && !sameDefinition(mine, shared)) continue;
    else {
      types ??= (await loadPageTypes(tx, organizationId)).filter((t) => t.slug !== slug);
      const others = sharing(types, key, shared).map((t) => t.slug);
      if (mine && !others.length) { write.set(key, definitionOf(raw)); changes.push(key); }
      else refused.push({ key, used_by: others, had: !!mine });
    }
  }
  if (refused.length) {
    const r = refused[0]!;
    throw new ApiError({
      status: 409, code: r.had ? 'COMPONENT_SHARED' : 'COMPONENT_DIFFERS',
      message: r.had
        ? `The component "${r.key}" is also used by ${r.used_by.join(', ')}. To change it for all of them, use PATCH /v2/admin/components/${r.key}/. To change it here only, give it a key of its own first: POST /v2/admin/page-types/:id/components/${r.key}/separate/.`
        : `The component library has another definition of "${r.key}". Leave it out of \`components\` to use the library's, or give yours another key.`,
      details: { components: refused.map(({ key, used_by }) => ({ key, used_by })) },
    });
  }
  return { schema, write, changes };
}

/** A type's schema with the library's definitions in place of the copies that were in step with `from` */
export function localised(schema: Schema, from: Library, library: Library): Schema {
  if (!has(schema, 'components')) return withComponents(schema, library);
  return withComponents({
    ...schema,
    components: Object.fromEntries(Object.entries(componentsOf(schema)).map(([key, c]) => [key, from.has(key) && library.has(key) && sameDefinition(c, from.get(key)) ? structuredClone(library.get(key)!) : c])),
  }, library);
}

/** A rename to nothing: the field left the model. Without it a sync would give its old values to a later field of that name */
export const REMOVED = '';
export const removals = (paths: Array<{ path: string }>): Record<string, string> => Object.fromEntries(paths.map((r) => [r.path, REMOVED]));
/** A field that was put back was not removed after all: its removal goes, or becomes a rename when it has another key now */
export async function unremove(tx: Tx, organizationId: string, kind: string, key: string, path: string, newKey: string, retiredAt: Date): Promise<void> {
  // Another field of this key may have been removed too: the record made when this one went is the nearest in time
  const rows = (await tx.contentModelRename.findMany({ where: { organizationId, kind, key } })).filter((r) => (r.renames as Record<string, string>)[path] === REMOVED);
  const away = (r: { createdAt: Date }) => Math.abs(r.createdAt.getTime() - retiredAt.getTime());
  for (const row of rows.sort((a, b) => away(a) - away(b)).slice(0, 1)) {
    const { [path]: to, ...rest } = row.renames as Record<string, string>;
    if (to !== REMOVED) continue;
    const renames = path.slice(path.lastIndexOf('.') + 1) === newKey ? rest : { ...rest, [path]: newKey };
    if (Object.keys(renames).length || row.renamedFrom) await tx.contentModelRename.update({ where: { id: row.id }, data: { renames } });
    else await tx.contentModelRename.delete({ where: { id: row.id } });
    return;
  }
}

export async function recordRenames(tx: Tx, organizationId: string, kind: string, key: string, renames: Record<string, string>, renamedFrom?: string): Promise<void> {
  if (Object.keys(renames).length || renamedFrom) await tx.contentModelRename.create({ data: { organizationId, kind, key, renames, ...(renamedFrom && { renamedFrom }) } });
}
export const loadRenames = async (tx: Tx, organizationId: string): Promise<Array<RenameRow & { kind: string }>> =>
  (await tx.contentModelRename.findMany({ where: { organizationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map((r) => ({ origin_key: r.originKey, kind: r.kind, key: r.key, renamed_from: r.renamedFrom, renames: r.renames as Record<string, string> }));

export const usesComponent = (type: PageTypeRow, key: string): boolean => usedBy(type.schema).has(key);
