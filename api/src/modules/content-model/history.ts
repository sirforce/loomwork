/** Reading, comparing and restoring versions of the content model (spec 079, 4.6). */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { savedByView } from '../versions/stale.js';
import { conversion, planChange } from './change-plan.js';
import { announce, change, findType, ownersOf, restoreIn, type FieldCount, type NewlyRefused, type Owner, type TypeChanges, type TypeKind, type TypeRow } from './change-type.js';
import { changeComponent, restoreComponentIn, retiredGroups } from './components.js';
import { join, type Def, type Schema } from './groups.js';
import { ancestry, containerOf, describeChange, fieldAt, fieldPaths, inTheWay, isTop, keyOf, lineage, renamesBack, without, wentAt, type ModelSummary, type Returned, type Step } from './history-diff.js';
import { OWNER, recordModel, type ModelKind } from './history-store.js';
import { componentsOf, definitionOf, has, sameDefinition, withComponents } from './library.js';
import { adopt, LIMITS, loadLibrary, loadPageTypes, lockModel, recordRenames, removals, sharing } from './library-store.js';
import { assertReferencesExist } from './schema.js';
import { problemsOf, type Entry } from './validate.js';

type Tx = Prisma.TransactionClient;
const LISTED = 50;
interface Target { kind: ModelKind; id: string; key: string }

/** Types go by id, components by key */
async function targetOf(tx: Tx, kind: ModelKind, organizationId: string, name: string): Promise<Target> {
  if (kind !== 'component') { const t = await findType(tx, kind, organizationId, name); return { kind, id: t.id, key: t.key }; }
  const c = await tx.component.findUnique({ where: { organizationId_key: { organizationId, key: name } }, select: { id: true, key: true } });
  if (!c) throw ApiError.notFound('Component');
  return { kind, ...c };
}

const light = { number: true, name: true, source: true, restoredFrom: true, summary: true, savedBy: true, createdAt: true } as const;
type Light = Prisma.ModelVersionGetPayload<{ select: typeof light }>;
const view = (v: Light) => ({
  number: v.number, name: v.name, source: v.source, restored_from: v.restoredFrom, summary: v.summary as unknown as ModelSummary | null,
  saved_by: savedByView(v.savedBy), created_at: v.createdAt.toISOString(),
});

export async function listVersions(kind: ModelKind, organizationId: string, name: string, page: number, pageSize: number) {
  const target = await targetOf(prisma, kind, organizationId, name);
  const where = { [OWNER[kind]]: target.id };
  const [count, rows] = await Promise.all([prisma.modelVersion.count({ where }), prisma.modelVersion.findMany({ where, select: light, orderBy: { number: 'desc' }, skip: (page - 1) * pageSize, take: pageSize })]);
  return { data: rows.map(view), meta: { count, previous_page: page > 1 ? page - 1 : null, next_page: page * pageSize < count ? page + 1 : null } };
}

async function versionRow(tx: Tx, target: Target, number: number) {
  const row = await tx.modelVersion.findFirst({ where: { [OWNER[target.kind]]: target.id, number } });
  if (!row) throw ApiError.notFound('Version');
  return row;
}
export async function getVersion(kind: ModelKind, organizationId: string, name: string, number: number) {
  const row = await versionRow(prisma, await targetOf(prisma, kind, organizationId, name), number);
  return { ...view(row), definition: row.definition as unknown as Schema };
}

const steps = async (tx: Tx, target: Target, from: number, to?: number) =>
  (await tx.modelVersion.findMany({ where: { [OWNER[target.kind]]: target.id, number: { gte: from, ...(to !== undefined && { lte: to }) } }, orderBy: { number: 'asc' }, select: { definition: true, renames: true, createdAt: true, summary: true } })).map((v) => ({ returned: (v.summary as unknown as ModelSummary | null)?.returned, createdAt: v.createdAt, definition: v.definition as unknown as Schema, renames: v.renames as Record<string, string> }));

export async function compareVersions(kind: ModelKind, organizationId: string, name: string, from: number, to: number) {
  const target = await targetOf(prisma, kind, organizationId, name);
  const [a, b] = [await versionRow(prisma, target, from), await versionRow(prisma, target, to)];
  const places = lineage(await steps(prisma, target, Math.min(from, to), Math.max(from, to)));
  const last = (path: string) => path.slice(path.lastIndexOf('.') + 1);
  const renames = from <= to ? Object.fromEntries([...places].filter(([then, now]) => last(then) !== last(now)).map(([then, now]) => [then, last(now)])) : renamesBack(places);
  const [was, now] = [a, b].map((v) => ({ name: v.name, definition: v.definition as unknown as Schema }));
  return { from: { ...view(a), definition: was!.definition }, to: { ...view(b), definition: now!.definition }, changes: describeChange(was!, now!, renames) };
}

// ---------------------------------------------------------------- restoring

export interface Restored {
  renamed: Array<FieldCount & { to: string }>;
  retired: Array<FieldCount & { reason: string }>;
  converted: Array<FieldCount & { from: string; to: string }>;
  /** Fields that come back with the values they had */
  restored: Array<{ path: string; items: number; versions: number }>;
  /** Fields that come back empty: nothing was kept for them */
  added: string[];
  items: number;
}

interface RetiredRow { id: string; container: string; key: string; definition: Def; retiredAt: Date }
interface Ways {
  now: Schema;
  target: Schema;
  /** From the version to go back to until now */
  history: Step[];
  /** Off for places that are not this one's to change */
  mine?: (path: string) => boolean;
  change: (schema: Schema, renames: Record<string, string>, last: boolean) => Promise<TypeChanges>;
  current: () => Promise<Schema>;
  /** Retired fields there are, newest first, with places as they are at that moment */
  retired: () => Promise<RetiredRow[]>;
  putBack: (id: string, key: string) => Promise<{ returned: Returned; items: number; versions: number }>;
}

/**
 * Takes a definition, with its content, back to an earlier one. A field is known by its history, not by its key:
 * another may have the key now, or the values may have been retired under a later one. What stands in the way of a
 * key goes first, then fields get their old keys and newer ones are retired, then the ones that were retired since
 * come back with their values; what is inside those goes the same way, so this repeats until nothing more comes
 * back. At last everything else becomes as it was (order, labels, SEO).
 */
async function goBack({ now, target, history, mine = () => true, change: apply, current, retired, putBack }: Ways): Promise<{ done: Omit<Restored, 'items'>; renames: Record<string, string>; removed: Record<string, string>; returned: Returned[] }> {
  const { places: found, lost } = ancestry(history);
  const places = new Map([...found].filter(([, at]) => mine(at)));
  const known = new Set((await retired()).map((r) => r.id));
  const done: Omit<Restored, 'items'> = { renamed: [], retired: [], converted: [], restored: [], added: [] };
  const seo = (s: Schema): Schema => { const { seo: _seo, ...rest } = s; return has(now, 'seo') ? { ...rest, seo: now.seo } : rest; };
  const wantedPaths = [...fieldPaths(target.fields), ...Object.entries(componentsOf(target)).flatMap(([key, c]) => [...fieldPaths(c.fields, `components.${key}`)])];
  /** The values a field had when it went, if any were kept: `container` is where its list is at the moment */
  const keptFor = (rows: RetiredRow[], path: string, container: string) => {
    const gone = lost.get(path);
    const wanted = fieldAt(target, path);
    if (!gone || !wanted || !mine(gone.at)) return undefined;
    return rows.find((r) => known.has(r.id) && r.container === container && r.key === keyOf(gone.at) && wentAt(history, gone, r.retiredAt) && conversion(r.definition, wanted));
  };
  /** Nothing was kept for these: they come back empty, at the end */
  const empty = new Set<string>();
  const returned: Returned[] = [];
  let first: { renames: Record<string, string>; removed: Record<string, string> } | undefined;

  for (let at = now; ; at = await current()) {
    const kept = new Map([...places].filter(([then, is]) => fieldAt(target, then) && fieldAt(at, is)));
    const renames = renamesBack(kept);
    const held = new Set(kept.values());
    const rows = await retired();
    const taken = wantedPaths.filter((path) => !kept.has(path)).flatMap((path) => {
      const list = containerOf(path);
      const container = isTop(list) ? list : kept.get(list);
      const place = container === undefined ? undefined : join(container, keyOf(path));
      const there = place === undefined ? undefined : fieldAt(at, place);
      return there && !held.has(place!) && conversion(there, fieldAt(target, path)!) && keptFor(rows, path, container!) ? [place!] : [];
    });
    const blocked = [...new Set([...inTheWay(at, renames), ...taken])];
    const gone: FieldCount[] = [];
    let from = at;
    if (blocked.length) {
      from = without(at, blocked);
      const { retired: out } = await apply(from, {}, false);
      done.retired.push(...out);
      gone.push(...out);
    }
    const plan = planChange(from, target, renames);
    const later = [...plan.added, ...plan.retire.filter((r) => r.reason === 'type_changed').map((r) => join(r.into, r.key))];
    const main = await apply(seo(without(target, later)), renames, false);
    done.retired.push(...main.retired);
    done.converted.push(...main.converted);
    // Inside a field that came back, nobody has read the later keys
    if (!first) { done.renamed.push(...main.renamed); first = { renames, removed: removals([...gone, ...main.retired]) }; }
    for (const then of kept.keys()) places.set(then, then);
    let more = false;
    for (const path of later.filter((p) => !empty.has(p))) {
      const row = keptFor(await retired(), path, containerOf(path));
      if (!row) { empty.add(path); done.added.push(path); continue; }
      const { returned: back, ...counts } = await putBack(row.id, keyOf(path));
      done.restored.push({ path, ...counts });
      returned.push(back);
      more = true;
      // It is as it was when it went: what it holds may have other keys than the version to go back to
      const went = lost.get(path)!;
      places.set(path, path);
      for (const [inner, l] of lost) if (inner.startsWith(`${path}.`) && l.step === went.step && l.at.startsWith(`${went.at}.`)) places.set(inner, `${path}${l.at.slice(went.at.length)}`);
    }
    if (!more) break;
  }
  done.converted.push(...(await apply(target, {}, true)).converted);
  // What is a field of the version gone back to was not removed, whatever went out of its way
  return { done, renames: first.renames, removed: Object.fromEntries(Object.entries(first.removed).filter(([path]) => !fieldAt(target, path))), returned };
}

/** What stops each item that is not in the trash from being published, by item and language */
async function problemsIn(tx: Tx, organizationId: string, types: Array<{ kind: TypeKind; id: string }>) {
  const out = new Map<string, NewlyRefused['examples'][number]>();
  for (const { kind, id } of types) {
    const { schema } = await findType(tx, kind, organizationId, id);
    for await (const owners of ownersOf(tx, kind, id)) {
      const entries: Entry[] = [];
      const told: Array<{ owner: Owner; locale: string }> = [];
      for (const owner of owners.filter((o) => !o.trashed)) {
        for (const v of new Map(owner.versions.map((x) => [x.locale, x])).values()) {
          entries.push({ kind: kind === 'page_type' ? 'page' : 'collection_item', schema, fields: v.fields, stored: v.fields });
          told.push({ owner, locale: v.locale });
        }
      }
      if (!entries.length) continue;
      (await problemsOf(organizationId, entries, tx)).forEach((problems, i) => {
        const { owner, locale } = told[i]!;
        out.set(`${owner.id}|${locale}`, { id: owner.id, ...(owner.slug !== undefined ? { slug: owner.slug } : { item: owner.numericId! }), locale, problems });
      });
    }
  }
  return out;
}

async function restoreIt(tx: Tx, organizationId: string, target: Target, number: number) {
  const row = await versionRow(tx, target, number);
  const then = row.definition as unknown as Schema;
  const history = await steps(tx, target, number);
  const touched = new Map<string, { type: TypeRow; owner: Owner }>();
  const note = (type: TypeRow, owners: Owner[]) => owners.forEach((owner) => touched.set(owner.id, { type, owner }));
  let result: Awaited<ReturnType<typeof goBack>>;

  if (target.kind === 'component') {
    const now = (await loadLibrary(tx, organizationId)).get(target.key)!;
    const inside = (container: string) => container.slice(`components.${target.key}`.length + 1);
    const schema: Schema = { fields: now.fields };
    result = await goBack({
      now: schema, target: { fields: then.fields ?? [] }, history: [...history, { definition: schema, renames: {}, createdAt: new Date() }],
      current: async () => ({ fields: (await loadLibrary(tx, organizationId)).get(target.key)!.fields }),
      change: async (next, renames, last) => {
        const { changes, told } = await changeComponent(tx, organizationId, target.key, { fields: next.fields ?? [], renames, ...(last && { name: row.name, description: definitionOf(then).description ?? null }) }, true);
        told.forEach((t) => note(t.type, t.touched));
        return changes;
      },
      retired: async () => (await retiredGroups(tx, organizationId, target.key)).groups.map(([r]) => ({ id: r!.id, container: inside(r!.container), key: r!.key, definition: r!.definition as unknown as Def, retiredAt: r!.retiredAt })),
      putBack: async (id, key) => {
        const { told, restored, returned } = await restoreComponentIn(tx, organizationId, target.key, id, key);
        told.forEach((t) => note(t.type, t.touched));
        return { returned, items: restored.items, versions: restored.versions };
      },
    });
  } else {
    const kind = target.kind;
    const now = (await findType(tx, kind, organizationId, target.id)).schema;
    const library = kind === 'page_type' ? await loadLibrary(tx, organizationId) : new Map<string, never>();
    // Components of the library have a history of their own: a type goes back to its own fields, not to theirs
    const own = new Set(Object.entries(componentsOf(now)).filter(([key, c]) => !library.has(key) || !sameDefinition(c, library.get(key))).map(([key]) => key));
    const components = Object.fromEntries(Object.entries(componentsOf(then)).map(([key, c]) => [key, library.has(key) && !(own.has(key) && row.own.includes(key)) ? structuredClone(library.get(key)!) : c]));
    const schema: Schema = withComponents({ ...then, ...(has(then, 'components') && { components }) }, library);
    await assertReferencesExist(organizationId, { kind, name: target.key }, schema as never, now, tx);
    const mine = (path: string) => { const c = /^components\.([^.]+)/.exec(path)?.[1]; return !c || own.has(c); };
    const by = { [OWNER[kind]]: target.id };
    result = await goBack({
      now, target: schema, mine, history: [...history, { definition: now, renames: {}, createdAt: new Date() }],
      current: async () => (await findType(tx, kind, organizationId, target.id)).schema,
      change: async (next, renames, last) => {
        const done = await change(tx, kind, organizationId, target.id, { schema: next, renames, ...(last && row.name !== null && { name: row.name }) }, true, { trusted: !last });
        note(done.type, done.touched);
        return done.changes!;
      },
      retired: async () => (await tx.retiredField.findMany({ where: by, orderBy: [{ retiredAt: 'desc' }, { id: 'asc' }] })).map((r) => ({ id: r.id, container: r.container, key: r.key, definition: r.definition as unknown as Def, retiredAt: r.retiredAt })),
      putBack: async (id, key) => {
        const done = await restoreIn(tx, kind, organizationId, target.id, id, key);
        note(done.type, done.touched);
        return { returned: done.returned, items: done.restored.items, versions: done.restored.versions };
      },
    });
    if (kind === 'page_type') await adopt(tx, organizationId);
    await recordRenames(tx, organizationId, kind, target.key, { ...result.removed, ...result.renames });
  }
  const of = `${target.kind}:${target.key}`;
  await recordModel(tx, organizationId, { source: 'restore', renames: new Map([[of, result.renames]]), returned: new Map([[of, result.returned]]), restored: { of, number } });
  return { changes: { ...result.done, items: touched.size }, touched: [...touched.values()] };
}

const sayPaths = (paths: string[]) => paths.map((p) => `"${p}"`).join(', ');
function warningsOf(c: Restored): string[] {
  const out: string[] = [];
  if (c.renamed.length) out.push(`Sites and integrations that read ${sayPaths(c.renamed.map((r) => r.path))} have to read the old key again from then on.`);
  const gone = c.retired.filter((r) => r.items).map((r) => r.path);
  if (gone.length) out.push(`${sayPaths(gone)} will no longer be in the API's answers. The values are kept and can be restored.`);
  if (c.added.length) out.push(`${sayPaths(c.added)} ${c.added.length === 1 ? 'comes' : 'come'} back empty: no values were kept.`);
  return out;
}

const UNDONE = Symbol('undone');
/** Goes through with it and takes it all back, so that what it tells is what a restore does. */
export async function previewRestore(kind: ModelKind, organizationId: string, name: string, number: number) {
  let out: { changes: Restored; refused_when_next_published: NewlyRefused; warnings: string[] } | undefined;
  try {
    await prisma.$transaction(async (tx) => {
      await lockModel(tx, organizationId);
      const target = await targetOf(tx, kind, organizationId, name);
      const types = kind !== 'component' ? [{ kind, id: target.id }]
        : sharing(await loadPageTypes(tx, organizationId), target.key, (await loadLibrary(tx, organizationId)).get(target.key)).map((t) => ({ kind: 'page_type' as const, id: t.id }));
      const before = await problemsIn(tx, organizationId, types);
      const { changes } = await restoreIt(tx, organizationId, target, number);
      const refused = [...(await problemsIn(tx, organizationId, types))].filter(([at, e]) => e.problems.length && !before.get(at)?.problems.length).map(([, e]) => e);
      const by_problem: Record<string, number> = {};
      for (const e of refused) for (const p of e.problems) by_problem[p.code] = (by_problem[p.code] ?? 0) + 1;
      out = {
        changes, warnings: warningsOf(changes),
        refused_when_next_published: { items: new Set(refused.map((e) => e.id)).size, by_problem, examples: refused.slice(0, LISTED).map((e) => ({ ...e, problems: e.problems.slice(0, 10) })) },
      };
      throw UNDONE; // eslint-disable-line @typescript-eslint/only-throw-error
    }, LIMITS);
  } catch (e) {
    if (e !== UNDONE) throw e;
  }
  return out!;
}

export async function restoreVersion(kind: ModelKind, organizationId: string, name: string, number: number): Promise<Restored> {
  const { changes, touched } = await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    return restoreIt(tx, organizationId, await targetOf(tx, kind, organizationId, name), number);
  }, LIMITS);
  const byType = new Map<string, { type: TypeRow; owners: Owner[] }>();
  for (const { type, owner } of touched) byType.set(type.id, { type, owners: [...(byType.get(type.id)?.owners ?? []), owner] });
  for (const { type, owners } of byType.values()) await announce(kind === 'collection' ? 'collection' : 'page_type', organizationId, type, owners);
  return changes;
}

/** For the audit log: names of fields only */
export const restoredMeta = (number: number, c: Restored) => ({
  version: number, renamed: c.renamed.map((r) => `${r.path} -> ${r.to}`), retired: c.retired.map((r) => r.path), restored: c.restored.map((r) => r.path), added: c.added, items: c.items,
});
