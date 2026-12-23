/**
 * Install the "Commerce catalog" template into an environment (idempotent): creates the `products` and
 * `product-categories` collections, or adds the template's missing fields to existing ones.
 */
import { recordModel } from '../content-model/history-store.js';
import { LIMITS, lockModel } from '../content-model/library-store.js';
import type { Prisma } from '@prisma/client';
import { requestShareCards } from '../share-cards/request.js';
import { prisma } from '../../shared/database/client.js';
import { CATALOG_COLLECTIONS, FIELD_ALIASES, mergeTemplateSchema, type TemplateField } from './catalog-template.js';

const hasField = (fields: TemplateField[], key: string) => fields.some((f) => f?.key === key) || (FIELD_ALIASES[key] ?? []).some((a) => fields.some((f) => f?.key === a));

/** What the environment lacks: collection keys, `collection.field` and `products.variants.field`. */
export async function catalogStatus(organizationId: string): Promise<{ installed: boolean; missing: string[] }> {
  const rows = await prisma.collection.findMany({ where: { organizationId, key: { in: CATALOG_COLLECTIONS.map((c) => c.key) } } });
  const missing: string[] = [];
  for (const t of CATALOG_COLLECTIONS) {
    const row = rows.find((r) => r.key === t.key);
    if (!row) {
      missing.push(t.key);
      continue;
    }
    const fields = (((row.schema ?? {}) as { fields?: TemplateField[] }).fields ?? []);
    for (const f of t.schema.fields) {
      if (!hasField(fields, f.key)) missing.push(`${t.key}.${f.key}`);
      else if (f.type === 'repeater') {
        const sub = fields.find((x) => x.key === f.key)?.fields ?? [];
        for (const sf of f.fields ?? []) if (!sub.some((x) => x?.key === sf.key)) missing.push(`${t.key}.${f.key}.${sf.key}`);
      }
    }
  }
  return { installed: missing.length === 0, missing };
}

export async function installCatalog(organizationId: string) {
  const created: string[] = [];
  const updated: string[] = [];
  await prisma.$transaction(async (tx) => {
    await lockModel(tx, organizationId);
    for (const t of CATALOG_COLLECTIONS) {
      const existing = await tx.collection.findUnique({ where: { key_organizationId: { key: t.key, organizationId } } });
      if (!existing) {
        await tx.collection.create({ data: { organizationId, key: t.key, name: t.name, schema: t.schema as unknown as Prisma.InputJsonValue } });
        created.push(t.key);
        continue;
      }
      const merged = mergeTemplateSchema(existing.schema, t.schema);
      if (merged) {
        await tx.collection.update({ where: { id: existing.id }, data: { schema: merged as Prisma.InputJsonValue } });
        updated.push(t.key);
      }
    }
    await recordModel(tx, organizationId, { source: 'install' });
  }, LIMITS);
  // Spec 070: a collection's SEO settings decide which items get a share card
  if (created.length || updated.length) void requestShareCards(organizationId);
  return { created, updated, ...(await catalogStatus(organizationId)) };
}
