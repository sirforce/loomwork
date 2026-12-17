import { describe, it, expect } from 'vitest';
import { formatMoney, fractionDigits, minorToInput, parseMoneyInput } from '@/lib/commerce/money';

describe('money (minor units)', () => {
  it('knows how many minor digits a currency has', () => {
    expect(fractionDigits('USD')).toBe(2);
    expect(fractionDigits('eur')).toBe(2);
    expect(fractionDigits('JPY')).toBe(0);
    expect(fractionDigits('KWD')).toBe(3);
    expect(fractionDigits('not-a-currency')).toBe(2);
  });

  it('formats minor units with Intl.NumberFormat', () => {
    expect(formatMoney(1800, 'USD', 'en-US')).toBe('$18.00');
    expect(formatMoney(123456, 'EUR', 'en-US')).toBe('€1,234.56');
    expect(formatMoney(500, 'JPY', 'en-US')).toBe('¥500');
    expect(formatMoney(null, 'USD')).toBe('—');
  });

  it('turns minor units into an editable major-unit string', () => {
    expect(minorToInput(1800, 'USD')).toBe('18.00');
    expect(minorToInput(5, 'USD')).toBe('0.05');
    expect(minorToInput(500, 'JPY')).toBe('500');
    expect(minorToInput(null, 'USD')).toBe('');
  });

  it('parses typed major units into integer minor units without float drift', () => {
    expect(parseMoneyInput('18.00', 'USD')).toBe(1800);
    expect(parseMoneyInput('18', 'USD')).toBe(1800);
    expect(parseMoneyInput('19.99', 'USD')).toBe(1999);
    expect(parseMoneyInput('0.1', 'USD')).toBe(10);
    expect(parseMoneyInput('1,234.5', 'USD')).toBe(123450);
    expect(parseMoneyInput('$ 4.20', 'USD')).toBe(420);
    expect(parseMoneyInput('500', 'JPY')).toBe(500);
    expect(parseMoneyInput('1.2345', 'USD')).toBe(123);
  });

  it('returns null for blank input and undefined for invalid input', () => {
    expect(parseMoneyInput('', 'USD')).toBeNull();
    expect(parseMoneyInput('   ', 'USD')).toBeNull();
    expect(parseMoneyInput('abc', 'USD')).toBeUndefined();
    expect(parseMoneyInput('-3', 'USD')).toBeUndefined();
    expect(parseMoneyInput('1.2.3', 'USD')).toBeUndefined();
  });
});
