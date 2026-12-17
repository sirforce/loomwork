import type { FieldDefinition } from '@/lib/cms-api';

const CATALOG_PRICE_KEYS = new Set(['price', 'compare_at_price']);

/**
 * Whether a number field holds money in minor units (spec 057), so the editor
 * shows a currency input ("18.00") and stores an integer (1800):
 * - any field with the hint `format: "money"`;
 * - `price` and `compare_at_price` inside a `variants` repeater that also has a
 *   `currency` field (the Commerce catalog's products collection, and catalogs
 *   shaped like it, even when the schema carries no hint).
 */
export function isMoneyField(field: FieldDefinition, parent?: FieldDefinition): boolean {
  if (field.format === 'money') return true;
  if (field.type !== 'number' || !CATALOG_PRICE_KEYS.has(field.key)) return false;
  return parent?.type === 'repeater' && parent.key === 'variants' && Boolean(parent.fields?.some((f) => f.key === 'currency'));
}

/** The currency for a money field: the row's own `currency`, then the field's default, then USD. */
export function moneyCurrency(field: FieldDefinition, row?: Record<string, unknown>): string {
  const own = row?.currency;
  if (typeof own === 'string' && /^[A-Za-z]{3}$/.test(own.trim())) return own.trim().toUpperCase();
  return (field.currency || 'USD').toUpperCase();
}
