/** How many items have something in each field (spec 079, 4.3): what the editor shows beside a field. Counts only. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { findType, type TypeKind } from './change-type.js';
import { sharedBy } from './components.js';
import { fieldsAt, join, mapGroups, type Def, type Json, type Schema } from './groups.js';

const BATCH = 200;
export interface Usage { items: number; fields: Record<string, number> }

const filled = (v: unknown): boolean => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

/** The newest version of each language of each item that is not in the trash, an item batch at a time */
async function* newestOf(kind: TypeKind, typeId: string): AsyncGenerator<Array<{ owner: string; fields: Json }>> {
  for (let after = ''; ; ) {
    const page = { select: { id: true }, orderBy: { id: 'asc' as const }, take: BATCH };
    const ids = (kind === 'page_type'
      ? await prisma.page.findMany({ where: { pageTypeId: typeId, deletedAt: null, id: { gt: after } }, ...page })
      : await prisma.collectionItem.findMany({ where: { collectionId: typeId, deletedAt: null, id: { gt: after } }, ...page })).map((r) => r.id);
    if (ids.length) {
      const held = Prisma.join(ids);
      yield kind === 'page_type'
        ? await prisma.$queryRaw`SELECT DISTINCT ON ("pageId", "locale") "pageId" AS owner, "fields" FROM "PageVersion" WHERE "pageId" IN (${held}) ORDER BY "pageId", "locale", "versionNumber" DESC`
        : await prisma.$queryRaw`SELECT DISTINCT ON ("collectionItemId", "locale") "collectionItemId" AS owner, "fields" FROM "CollectionItemVersion" WHERE "collectionItemId" IN (${held}) ORDER BY "collectionItemId", "locale", "versionNumber" DESC`;
    }
    if (ids.length < BATCH) return;
    after = ids.at(-1)!;
  }
}

/** Every place a definition has, with its path: `price`, `days.spot` */
function pathsIn(defs: Def[], container = ''): string[] {
  return defs.flatMap((d) => [join(container, d.key), ...(d.fields ? pathsIn(d.fields, join(container, d.key)) : [])]);
}

async function count(kind: TypeKind, types: Array<{ id: string; schema: Schema }>, place: string, defs: Def[]): Promise<Usage> {
  const owners = new Map<string, Set<string>>(pathsIn(defs, place).map((path) => [path, new Set()]));
  const items = new Set<string>();
  for (const type of types) {
    for await (const versions of newestOf(kind, type.id)) {
      for (const v of versions) {
        if (!place) items.add(v.owner);
        mapGroups(v.fields ?? {}, type.schema, ({ values, container }) => {
          if (place && container === place) items.add(v.owner);
          for (const [key, value] of Object.entries(values)) if (filled(value)) owners.get(join(container, key))?.add(v.owner);
        });
      }
    }
  }
  return { items: items.size, fields: Object.fromEntries([...owners].map(([path, held]) => [place ? path.slice(place.length + 1) : path, held.size])) };
}

export async function typeUsage(kind: TypeKind, organizationId: string, id: string): Promise<Usage> {
  const type = await findType(prisma, kind, organizationId, id);
  return count(kind, [type], '', fieldsAt(type.schema, '') ?? []);
}

/** Over every page type that shares the component; `items` are those that hold a block of it */
export async function componentUsage(organizationId: string, key: string): Promise<Usage> {
  const { types, definition } = await sharedBy(organizationId, key);
  return count('page_type', types, `components.${key}`, definition.fields ?? []);
}
