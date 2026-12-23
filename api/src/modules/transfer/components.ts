/** The component library in packages (spec 079, 4.2). */
import type { Prisma } from '@prisma/client';
import { isObject } from '../content-model/groups.js';
import { commonDefinitions, componentsOf, definitionOf, has, sameDefinition, type Library } from '../content-model/library.js';
import { loadLibrary, loadPageTypes, saveComponent, sharing } from '../content-model/library-store.js';
import type { ImportMode, ImportReport, LoomworkPackage, PackageComponent, PackagePageType } from './package.types.js';

const KEY = /^[a-z][a-z0-9_-]{0,99}$/;

export const packed = (key: string, c: { name?: string | null; description?: string | null; fields: unknown }): PackageComponent => ({ key, name: c.name ?? null, description: c.description ?? null, fields: c.fields });

/** The components of a list that these page types carry */
export const componentsFor = (components: PackageComponent[] | undefined, types: PackagePageType[]): PackageComponent[] =>
  (components ?? []).filter((c) => types.some((t) => has(componentsOf(t.schema), c.key)));

/** What a package says the library is: its own section first, then what its page types carry (all an older one has) */
export function libraryOf(pkg: Pick<LoomworkPackage, 'components' | 'page_types'>, warnings: string[] = []): Library {
  const library = commonDefinitions(pkg.page_types.map((t) => ({ slug: t.slug, schema: t.schema })));
  for (const c of pkg.components ?? []) {
    if (!isObject(c) || typeof c.key !== 'string' || !KEY.test(c.key) || !Array.isArray(c.fields)) warnings.push('Skipped a component of this package: it is not one.');
    else library.set(c.key, definitionOf(c));
  }
  return library;
}

/**
 * Brings a package's components in, before its page types are written. A component that page types outside the
 * package share is not changed: an import never changes a type it does not hold. The arriving types then keep the
 * definition they came with.
 */
export async function importComponents(tx: Prisma.TransactionClient, organizationId: string, pkg: LoomworkPackage, mode: ImportMode, replacesAll: boolean, report: ImportReport): Promise<void> {
  const library = libraryOf(pkg, report.warnings);
  const types = await loadPageTypes(tx, organizationId);
  if (replacesAll) await tx.component.deleteMany({ where: { organizationId, key: { notIn: types.flatMap((t) => Object.keys(componentsOf(t.schema))) } } });
  const here = await loadLibrary(tx, organizationId);
  const counts = { created: 0, updated: 0, skipped: 0 };
  const arriving = new Set(pkg.page_types.map((t) => t.slug));
  for (const [key, definition] of library) {
    const mine = here.get(key);
    if (mine && (mode === 'skip_existing' || sameDefinition(mine, definition))) { counts.skipped++; continue; }
    const outside = mine ? sharing(types, key, mine).filter((t) => !arriving.has(t.slug)).map((t) => t.slug) : [];
    if (outside.length) {
      counts.skipped++;
      report.warnings.push(`The component "${key}" is another one here, and ${outside.join(', ')} ${outside.length === 1 ? 'uses' : 'use'} it: it was not changed. Page types of this package keep the definition they came with.`);
      continue;
    }
    await saveComponent(tx, organizationId, key, definition);
    counts[mine ? 'updated' : 'created']++;
  }
  if (library.size) report.components = counts;
}

