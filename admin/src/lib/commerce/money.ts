/**
 * Money in minor units (spec 057): prices are integers (1800 = $18.00), so there
 * is no floating-point rounding. These helpers format them for display and turn
 * what an editor types ("18.00") back into minor units (1800).
 */

/** How many minor digits a currency has (USD 2, JPY 0, KWD 3); 2 when unknown. */
export function fractionDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: currency.toUpperCase() }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Format minor units for display, e.g. formatMoney(1800, 'USD') → "$18.00". */
export function formatMoney(minor: number | null | undefined, currency: string, locale?: string): string {
  if (minor === null || minor === undefined || !Number.isFinite(minor)) return '—';
  const code = (currency || 'USD').toUpperCase();
  const digits = fractionDigits(code);
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(minor / 10 ** digits);
  } catch {
    return `${(minor / 10 ** digits).toFixed(digits)} ${code}`;
  }
}

/** Minor units as the plain major-unit string shown in an input ("18.00"). */
export function minorToInput(minor: number | null | undefined, currency: string): string {
  if (minor === null || minor === undefined || !Number.isFinite(minor)) return '';
  const digits = fractionDigits(currency);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.round(minor));
  if (digits === 0) return `${sign}${abs}`;
  const s = String(abs).padStart(digits + 1, '0');
  return `${sign}${s.slice(0, -digits)}.${s.slice(-digits)}`;
}

/**
 * Parse typed major units into integer minor units, using string arithmetic so
 * "19.99" is exactly 1999. Blank → null (no price); invalid or negative → undefined.
 * Extra decimals beyond the currency's precision are dropped.
 */
export function parseMoneyInput(text: string, currency: string): number | null | undefined {
  const cleaned = text.replace(/[\s,]/g, '').replace(/^[^\d.-]+/, '');
  if (!text.trim()) return null;
  if (!/^\d*(\.\d*)?$/.test(cleaned) || cleaned === '' || cleaned === '.') return undefined;
  const digits = fractionDigits(currency);
  const [whole = '', frac = ''] = cleaned.split('.');
  const minor = Number(`${whole || '0'}${frac.padEnd(digits, '0').slice(0, digits)}`);
  return Number.isSafeInteger(minor) ? minor : undefined;
}
