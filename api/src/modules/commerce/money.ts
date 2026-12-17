/**
 * Money (spec 057): always integer minor units in Loomwork. Providers that take decimal strings get them from here.
 */
export const CURRENCY_RE = /^[A-Z]{3}$/;

const exponents = new Map<string, number>();

/** Digits after the decimal point for an ISO 4217 currency (USD 2, JPY 0, BHD 3). */
export function currencyExponent(currency: string): number {
  const code = currency.toUpperCase();
  const known = exponents.get(code);
  if (known !== undefined) return known;
  let digits = 2;
  try {
    digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    digits = 2;
  }
  exponents.set(code, digits);
  return digits;
}

/** 1800 USD -> "18.00"; 500 JPY -> "500". */
export function toDecimalString(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const negative = minor < 0;
  const digits = String(Math.abs(Math.trunc(minor))).padStart(exp + 1, '0');
  const whole = exp ? digits.slice(0, -exp) : digits;
  const frac = exp ? `.${digits.slice(-exp)}` : '';
  return `${negative ? '-' : ''}${whole}${frac}`;
}

/** "18.00" USD -> 1800. Returns null for anything that is not a plain decimal amount. */
export function fromDecimalString(value: unknown, currency: string): number | null {
  const s = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  const m = s.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  const exp = currencyExponent(currency);
  const frac = (m[3] ?? '').padEnd(exp, '0');
  if (frac.length > exp && /[1-9]/.test(frac.slice(exp))) return null;
  const n = Number(`${m[2]}${frac.slice(0, exp)}`);
  return m[1] ? -n : n;
}
