/**
 * Quotes (spec 057 §2): every cart line re-priced from the published catalog. The server never trusts client
 * prices. Lines with problems are reported; unknown and archived SKUs and other-currency lines are left out of
 * the subtotal.
 */
import { z } from 'zod';
import { ApiError } from '../../shared/errors/api-error.js';
import { variantIndex, type Catalog } from './catalog.js';

export const MAX_LINES = 100;
export const MAX_QUANTITY = 999;

export type ProblemCode = 'UNKNOWN_SKU' | 'ARCHIVED' | 'OUT_OF_STOCK' | 'QUANTITY' | 'MIXED_CURRENCY';

export interface QuoteProblem {
  sku: string;
  code: ProblemCode;
  message: string;
  available?: number;
}

export interface QuoteLine {
  sku: string;
  quantity: number;
  unit_price: number;
  total: number;
  title: string;
  variant_title: string;
  image: string | null;
  product_slug: string;
}

/** A line plus what the checkout needs but the public quote does not show. */
export interface PricedLine extends QuoteLine {
  currency: string;
  shopify_variant_id: string | null;
  tracked: boolean;
}

export interface Quote {
  currency: string | null;
  subtotal: number;
  lines: PricedLine[];
  problems: QuoteProblem[];
}

const linesSchema = z.object({
  lines: z
    .array(z.object({ sku: z.string().trim().min(1).max(100), quantity: z.number() }))
    .max(MAX_LINES, `At most ${MAX_LINES} lines`),
});

export type QuoteInput = z.infer<typeof linesSchema>;

/** Validate the `{ lines }` shape (422 VALIDATION_ERROR); quantities are checked by the quote itself. */
export function parseLines(body: unknown): QuoteInput['lines'] {
  const r = linesSchema.safeParse(body ?? {});
  if (!r.success) {
    const errors: Record<string, string[]> = {};
    for (const i of r.error.issues) (errors[i.path.join('.') || 'body'] ??= []).push(i.message);
    throw ApiError.validationError(errors);
  }
  return r.data.lines;
}

export function quoteLines(catalog: Catalog, input: QuoteInput['lines']): Quote {
  const index = variantIndex(catalog);
  // The same SKU twice is one line
  const merged = new Map<string, number>();
  for (const l of input) merged.set(l.sku, (merged.get(l.sku) ?? 0) + l.quantity);

  const problems: QuoteProblem[] = [];
  const lines: PricedLine[] = [];
  let currency: string | null = null;

  for (const [sku, quantity] of merged) {
    const found = index.get(sku);
    if (!found) {
      problems.push({ sku, code: 'UNKNOWN_SKU', message: 'This item is no longer available.' });
      continue;
    }
    const { product, variant } = found;
    if (product.status === 'archived') {
      problems.push({ sku, code: 'ARCHIVED', message: `${product.title} is no longer sold.` });
      continue;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      problems.push({ sku, code: 'QUANTITY', message: `Choose a quantity from 1 to ${MAX_QUANTITY}.` });
      continue;
    }
    currency ??= variant.currency;
    if (variant.currency !== currency) {
      problems.push({ sku, code: 'MIXED_CURRENCY', message: `Items priced in ${variant.currency} can't be bought together with items in ${currency}.` });
      continue;
    }
    if (variant.stock !== null && variant.stock < quantity) {
      problems.push({
        sku,
        code: 'OUT_OF_STOCK',
        message: variant.stock === 0 ? `${product.title} (${variant.title}) is out of stock.` : `Only ${variant.stock} of ${product.title} (${variant.title}) left.`,
        available: variant.stock,
      });
    }
    lines.push({
      sku,
      quantity,
      unit_price: variant.price,
      total: variant.price * quantity,
      title: product.title,
      variant_title: variant.title,
      image: variant.image ?? product.images[0]?.url ?? null,
      product_slug: product.slug,
      currency: variant.currency,
      shopify_variant_id: variant.shopify_variant_id,
      tracked: variant.stock !== null,
    });
  }
  return { currency, subtotal: lines.reduce((n, l) => n + l.total, 0), lines, problems };
}

/** The public quote line (contract shape). */
export const publicLine = (l: PricedLine): QuoteLine => ({
  sku: l.sku,
  quantity: l.quantity,
  unit_price: l.unit_price,
  total: l.total,
  title: l.title,
  variant_title: l.variant_title,
  image: l.image,
  product_slug: l.product_slug,
});
