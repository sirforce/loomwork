import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RepeaterField } from '../../../src/components/content/fields/repeater-field';
import { dropdownOptions } from '../../../src/components/content/fields/dropdown-field';

const field = {
  name: 'Features',
  key: 'features',
  type: 'repeater' as const,
  fields: [{ name: 'Title', key: 'title', type: 'short_text' as const }],
};

describe('RepeaterField', () => {
  it("renders each row's sub-fields from the repeater definition", () => {
    render(<RepeaterField field={field} value={[{ title: 'Fast' }, { title: 'Secure' }]} onChange={vi.fn()} />);
    expect(screen.getByDisplayValue('Fast')).toBeTruthy();
    expect(screen.getByDisplayValue('Secure')).toBeTruthy();
    expect(screen.queryByText('No fields defined for this repeater')).toBeNull();
  });

  it('emits plain objects when a row is edited (no internal ids saved)', () => {
    const onChange = vi.fn();
    render(<RepeaterField field={field} value={[{ title: 'Fast' }, { title: 'Secure' }]} onChange={onChange} />);
    fireEvent.change(screen.getByDisplayValue('Fast'), { target: { value: 'Faster' } });
    expect(onChange).toHaveBeenLastCalledWith([{ title: 'Faster' }, { title: 'Secure' }]);
  });

  it('adds and removes rows as plain objects', () => {
    const onChange = vi.fn();
    render(<RepeaterField field={field} value={[{ title: 'Fast' }, { title: 'Secure' }]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /add item/i }));
    expect(onChange).toHaveBeenLastCalledWith([{ title: 'Fast' }, { title: 'Secure' }, {}]);
    fireEvent.click(screen.getAllByRole('button', { name: /remove item/i })[0]!);
    expect(onChange).toHaveBeenLastCalledWith([{ title: 'Secure' }]);
  });

  it('reads rows saved in the old { id, fields } shape', () => {
    render(<RepeaterField field={field} value={[{ id: 'x1', fields: { title: 'Legacy' } }]} onChange={vi.fn()} />);
    expect(screen.getByDisplayValue('Legacy')).toBeTruthy();
  });
});

describe('dropdownOptions', () => {
  it('accepts plain strings and label/value pairs', () => {
    expect(dropdownOptions(['light', { label: 'Dark roast', value: 'dark' }])).toEqual([
      { label: 'light', value: 'light' },
      { label: 'Dark roast', value: 'dark' },
    ]);
    expect(dropdownOptions(undefined)).toEqual([]);
  });
});
