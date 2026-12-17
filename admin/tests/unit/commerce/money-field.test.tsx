import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MoneyField } from '@/components/content/fields/money-field';
import { RepeaterField } from '@/components/content/fields/repeater-field';
import { renderField } from '@/components/content/fields';
import { isMoneyField } from '@/lib/commerce/money-fields';
import type { FieldDefinition } from '@/lib/cms-api';

const price: FieldDefinition = { name: 'Price', key: 'price', type: 'number' };

describe('MoneyField', () => {
  it('shows minor units as a major-unit amount and stores minor units', () => {
    const onChange = vi.fn();
    render(<MoneyField field={price} value={1800} onChange={onChange} currency="USD" />);
    const input = screen.getByLabelText(/price/i) as HTMLInputElement;
    expect(input.value).toBe('18.00');
    expect(input.getAttribute('inputmode')).toBe('decimal');
    fireEvent.change(input, { target: { value: '19.99' } });
    expect(onChange).toHaveBeenLastCalledWith(1999);
    expect(screen.getByText(/stored as 1999/i)).toBeTruthy();
  });

  it('stores null when cleared and shows an error for invalid amounts', () => {
    const onChange = vi.fn();
    render(<MoneyField field={price} value={1800} onChange={onChange} currency="USD" />);
    const input = screen.getByLabelText(/price/i);
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
    onChange.mockClear();
    fireEvent.change(input, { target: { value: '12abc' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/enter an amount/i)).toBeTruthy();
  });

  it('tidies the amount on blur and respects zero-decimal currencies', () => {
    const onChange = vi.fn();
    const { rerender } = render(<MoneyField field={price} value={null} onChange={onChange} currency="USD" />);
    const input = screen.getByLabelText(/price/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '18' } });
    fireEvent.blur(input);
    expect(input.value).toBe('18.00');
    rerender(<MoneyField field={price} value={500} onChange={onChange} currency="JPY" />);
    expect((screen.getByLabelText(/price/i) as HTMLInputElement).value).toBe('500');
    expect(screen.getByText('JPY')).toBeTruthy();
  });
});

describe('money field detection', () => {
  const variants: FieldDefinition = {
    name: 'Variants',
    key: 'variants',
    type: 'repeater',
    fields: [
      { name: 'SKU', key: 'sku', type: 'short_text' },
      price,
      { name: 'Compare-at price', key: 'compare_at_price', type: 'number' },
      { name: 'Currency', key: 'currency', type: 'short_text' },
      { name: 'Stock', key: 'stock', type: 'number' },
    ],
  };

  it('treats format: "money" fields and catalog variant prices as money', () => {
    expect(isMoneyField({ ...price, key: 'amount', format: 'money' })).toBe(true);
    expect(isMoneyField(price, variants)).toBe(true);
    expect(isMoneyField(variants.fields![2]!, variants)).toBe(true);
    expect(isMoneyField(variants.fields![4]!, variants)).toBe(false);
    // A "price" outside a variants repeater with a currency is left alone
    expect(isMoneyField(price)).toBe(false);
    expect(isMoneyField(price, { ...variants, key: 'tiers' })).toBe(false);
  });

  it('renders variant prices in the repeater as currency inputs using the row currency', () => {
    const onChange = vi.fn();
    render(<RepeaterField field={variants} value={[{ sku: 'EO-1', price: 1800, compare_at_price: 2200, currency: 'EUR', stock: 4 }]} onChange={onChange} />);
    expect(screen.getByDisplayValue('18.00')).toBeTruthy();
    expect(screen.getByDisplayValue('22.00')).toBeTruthy();
    expect(screen.getAllByText('EUR').length).toBeGreaterThan(0);
    // Stock stays a plain number
    expect(screen.getByDisplayValue('4')).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue('18.00'), { target: { value: '18.50' } });
    expect(onChange).toHaveBeenLastCalledWith([{ sku: 'EO-1', price: 1850, compare_at_price: 2200, currency: 'EUR', stock: 4 }]);
  });

  it('renders top-level format: "money" fields with renderField', () => {
    render(<>{renderField({ name: 'Gift amount', key: 'amount', type: 'number', format: 'money', currency: 'GBP' }, 2500, vi.fn())}</>);
    expect(screen.getByDisplayValue('25.00')).toBeTruthy();
    expect(screen.getByText('GBP')).toBeTruthy();
  });
});
