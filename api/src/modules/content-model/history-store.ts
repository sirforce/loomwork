/**
 * The history of the content model (spec 079, 4.6): every page type, collection and component as it was after each
 * change.
 *
 * Nothing tells this module what changed. At the end of a write it compares the model with the newest version of
 * each thing and keeps what differs, so a way to write the model that forgets a detail cannot leave a gap. Whoever
 * writes calls `recordModel` in the same transaction, after `lockModel`.
 */
import type { Prisma } from '@prisma/client';
import { ApiError } from '../../shared/errors/api-error.js';
import { savedByNow, savedByView } from '../versions/stale.js';
import { describeChange, renamesWith, type ModelSummary, type Returned } from './history-diff.js';
import { stable, type Schema } from './groups.js';
import { componentsOf, definitionOf, has, renameInFields, renameInSchema, sameDefinition } from './library.js';
import { loadLibrary } from './library-store.js';

type Tx = Prisma.TransactionClient;
export type ModelKind = 'page_type' | 'collection' | 'component';
export type ModelSource = 'change' | 'restore' | 'import' | 'sync' | 'install';
export const OWNER = { page_type: 'pageTypeId', collection: 'collectionId', component: 'componentId' } as const;

export interface Recording {
  source?: ModelSource;
  /** Renamed fields, by `kind:key` of what they are in */
  renames?: Map<string, Record<string, string>>;
  /** A component that has another key now: in `component:<key>`, or in one `page_type:<slug>` */
  rekeyed?: Map<string, { from: string; to: string }>;
  /** Fields that were put back, by `kind:key` */
  returned?: Map<string, Returned[]>;
  /** Restored from this version of `kind:key` */
  restored?: { of: string; number: number };
}

/** A type without the copies that are the library's: those have a history of their own */
const ownOnly = (schema: Schema, own: readonly string[]): Schema => {
  const { components, ...rest } = schema;
  const mine = Object.entries(components ?? {}).filter(([key]) => own.includes(key));
  return { ...rest, ...(mine.length && { components: Object.fromEntries(mine) }) };
};

export async function recordModel(tx: Tx, organizationId: string, about: Recording = {}): Promise<void> {
  const library = await loadLibrary(tx, organizationId);
  const [types, collections, parts, latest] = [
    await tx.pageType.findMany({ where: { organizationId }, select: { id: true, slug: true, name: true, schema: true } }),
    await tx.collection.findMany({ where: { organizationId }, select: { id: true, key: true, name: true, schema: true } }),
    await tx.component.findMany({ where: { organizationId } }),
    await tx.$queryRaw<Array<{ target: string; number: number; name: string | null; definition: Schema; own: string[] }>>`
      SELECT DISTINCT ON (1) COALESCE("pageTypeId", "collectionId", "componentId") AS target, "number", "name", "definition", "own"
      FROM "ModelVersion" WHERE "organizationId" = ${organizationId} ORDER BY 1, "number" DESC`,
  ];
  const newest = new Map(latest.map((v) => [v.target, v]));
  const now = [
    ...types.map((t) => {
      const definition = (t.schema ?? {}) as unknown as Schema;
      return { kind: 'page_type' as const, id: t.id, key: t.slug, name: t.name, definition, own: Object.entries(componentsOf(definition)).filter(([key, c]) => !library.has(key) || !sameDefinition(c, library.get(key))).map(([key]) => key) };
    }),
    ...collections.map((c) => ({ kind: 'collection' as const, id: c.id, key: c.key, name: c.name, definition: (c.schema ?? {}) as unknown as Schema, own: [] as string[] })),
    ...parts.map((c) => {
      const { name: _name, ...definition } = definitionOf(c);
      return { kind: 'component' as const, id: c.id, key: c.key, name: c.name, definition: definition, own: [] as string[] };
    }),
  ];
  const rows: Prisma.ModelVersionCreateManyInput[] = [];
  for (const t of now) {
    const was = newest.get(t.id);
    const of = `${t.kind}:${t.key}`;
    const rekeyed = about.rekeyed?.get(of);
    const definition = ownOnly(t.definition, t.own);
    const before = was && ownOnly(was.definition, was.own);
    if (was && !rekeyed && was.name === t.name && stable(before) === stable(definition)) continue;
    const renames = about.renames?.get(of) ?? {};
    const summary: ModelSummary | null = was ? { ...describeChange({ name: was.name, definition: before! }, { name: t.name, definition }, renames), ...(about.returned?.get(of)?.length && { returned: about.returned.get(of)! }), ...(rekeyed && { component: rekeyed }) } : null;
    rows.push({
      organizationId, [OWNER[t.kind]]: t.id, number: (was?.number ?? 0) + 1, name: t.name, definition: t.definition as Prisma.InputJsonValue, own: t.own,
      renames, ...(summary && { summary: summary as unknown as Prisma.InputJsonValue }), source: about.source ?? 'change',
      ...(about.restored?.of === of && { restoredFrom: about.restored.number }), ...savedByNow(),
    });
  }
  if (!rows.length) return;
  await tx.modelVersion.createMany({ data: rows });
  savedListener?.(now.flatMap((t) => {
    const row = rows.find((r) => r[OWNER[t.kind]] === t.id);
    return row ? [{ organizationId, kind: t.kind, id: t.id, version: row.number, saved_by: savedByView(row.savedBy) }] : [];
  }));
}

type ModelSavedListener = (versions: Array<{ organizationId: string; kind: ModelKind; id: string; version: number; saved_by: ReturnType<typeof savedByView> }>) => void;
let savedListener: ModelSavedListener | null = null;
/**
 * Presence (spec 079 §6) tells the open editors of a page type, a collection or a component that it has a new
 * version. The listener is called **inside the transaction**: the versions are not committed yet, and may never be.
 */
export function onModelSaved(listener: ModelSavedListener | null): void {
  savedListener = listener;
}

/** Earlier versions name a component by the key it has now, so that restoring one does not bring the old key back. */
export async function rekeyHistory(tx: Tx, where: Prisma.ModelVersionWhereInput, from: string, to: string): Promise<void> {
  for (const v of await tx.modelVersion.findMany({ where, select: { id: true, componentId: true, definition: true, own: true, renames: true } })) {
    const was = v.definition as unknown as Schema;
    const definition = v.componentId ? { ...was, fields: renameInFields(was.fields, from, to) } : has(was, 'components') ? renameInSchema(was, from, to) : { ...was, fields: renameInFields(was.fields, from, to) };
    if (stable(definition) === stable(was)) continue;
    await tx.modelVersion.update({ where: { id: v.id }, data: { definition: definition as Prisma.InputJsonValue, own: v.own.map((k) => (k === from ? to : k)), renames: renamesWith(v.renames, from, to) } });
  }
}

/** The newest version of each of these components of the library */
export async function componentVersions(tx: Pick<Tx, 'modelVersion'>, organizationId: string, keys: string[]): Promise<Record<string, number>> {
  if (!keys.length) return {};
  const rows = await tx.modelVersion.groupBy({ by: ['componentId'], where: { organizationId, component: { key: { in: keys } } }, _max: { number: true } });
  const names = new Map((await (tx as Tx).component.findMany({ where: { organizationId, key: { in: keys } }, select: { id: true, key: true } })).map((c) => [c.id, c.key]));
  return Object.fromEntries(rows.flatMap((r) => (r.componentId && names.has(r.componentId) ? [[names.get(r.componentId)!, r._max.number ?? 0]] : [])).sort());
}

/**
 * A page type is sent with copies of its components, and a component can be changed without the page type getting a
 * new version. So a copy that would replace the library's definition has to say which version of the component it
 * was made from (`component_versions`, as read with the page type): no look at the copy can tell an old one from a
 * change that was meant.
 */
export async function assertFreshComponents(tx: Tx, organizationId: string, changed: string[], read: Record<string, number> | undefined): Promise<void> {
  if (!changed.length) return;
  const now = await componentVersions(tx, organizationId, changed);
  for (const key of changed) {
    const sent = read && Object.hasOwn(read, key) ? read[key] : undefined;
    if (sent !== undefined && sent === now[key]) continue;
    throw new ApiError({
      status: 409, code: 'STALE_MODEL',
      message: sent === undefined
        ? `This would change the component "${key}" of the library. Send \`component_versions\` as read with the page type to say which version your copy is, leave "${key}" out of \`components\` to keep it as it is, or change it with PATCH /v2/admin/components/${key}/.`
        : `The component "${key}" was changed since this page type was read. Nothing was saved. Read it again, or leave "${key}" out of \`components\` to keep it as it is now.`,
      details: { component: key, current_version: now[key] ?? 0, ...(sent !== undefined && { base_version: sent }) },
    });
  }
}

/** Refuses a change that was made to an older version. No base: no check (the caller overwrites). */
export async function assertFreshModel(tx: Tx, kind: ModelKind, id: string, base: number | undefined): Promise<void> {
  if (base === undefined) return;
  const latest = await tx.modelVersion.findFirst({ where: { [OWNER[kind]]: id }, orderBy: { number: 'desc' }, select: { number: true, savedBy: true, createdAt: true } });
  if ((latest?.number ?? 0) === base) return;
  const who = savedByView(latest?.savedBy);
  throw new ApiError({
    status: 409, code: 'STALE_MODEL', message: `${who ? who.name : 'Someone'} saved a newer version while you were editing. Nothing was saved. Load it, and make your change again.`,
    details: { base_version: base, current_version: latest?.number ?? 0, saved_at: latest?.createdAt.toISOString() ?? null, saved_by: who },
  });
}
