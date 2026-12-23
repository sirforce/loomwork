import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { Condition } from '@loomwork-cms/forms';
import { ConditionBuilder, describeCondition } from '@/components/forms/condition-builder';
import { contactDef } from './helpers';

function Harness({ onChange, initial, allowMeta }: { onChange: (c: Condition | undefined) => void; initial?: Condition; allowMeta?: boolean }) {
  const [value, setValue] = useState<Condition | undefined>(initial);
  return (
    <ConditionBuilder
      value={value}
      onChange={(c) => {
        setValue(c);
        onChange(c);
      }}
      definition={contactDef}
      exclude="guests"
      idPrefix="t"
      allowMeta={allowMeta ?? false}
    />
  );
}

const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls[fn.mock.calls.length - 1]![0];

describe('ConditionBuilder', () => {
  it('starts with an "add" button and creates an all-group with one row', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /add a condition/i }));
    expect(last(onChange)).toEqual({ all: [{ field: 'name', op: 'eq', value: '' }] });
  });

  it('gives the field its own full row, so its name can be read in a narrow side panel', () => {
    render(<Harness onChange={vi.fn()} initial={{ all: [{ field: 'name', op: 'eq', value: 'x' }] }} />);
    const field = screen.getByLabelText('Field');
    const row = field.parentElement!;
    // The field shares its row with the remove button only, and takes what is left of it
    expect(row.contains(screen.getByRole('button', { name: 'Remove condition' }))).toBe(true);
    expect(row.contains(screen.getByLabelText('Operator'))).toBe(false);
    expect(field.className).toMatch(/\bflex-1\b/);
    expect(field.className).toMatch(/\bmin-w-0\b/);
    // Operator and value sit together below it, and wrap when there is no room for both
    const below = screen.getByLabelText('Operator').parentElement!;
    expect(below.className).toMatch(/\bflex-wrap\b/);
    expect(below.contains(screen.getByLabelText('Value'))).toBe(true);
    // One condition reads as one thing
    expect(row.parentElement!.getAttribute('data-condition')).toBe('');
  });

  it('leaves no empty box where an operator needs no value', () => {
    render(<Harness onChange={vi.fn()} initial={{ all: [{ field: 'name', op: 'not_empty' }] }} />);
    const below = screen.getByLabelText('Operator').parentElement!;
    expect(below.children).toHaveLength(1);
  });

  it('does not offer the field being edited', () => {
    render(<Harness onChange={vi.fn()} initial={{ all: [{ field: 'name', op: 'eq', value: 'x' }] }} />);
    const options = Array.from((screen.getByLabelText('Field') as HTMLSelectElement).options).map((o) => o.value);
    expect(options).toContain('topic');
    expect(options).toContain('$score');
    expect(options).not.toContain('guests');
  });

  it('switches operators and value controls to fit the field type', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} initial={{ all: [{ field: 'name', op: 'eq', value: '' }] }} />);
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: 'topic' } });
    expect(last(onChange)).toEqual({ all: [{ field: 'topic', op: 'eq', value: 'catering' }] });
    // choice values come from the options
    const value = screen.getByLabelText('Value') as HTMLSelectElement;
    expect(Array.from(value.options).map((o) => o.textContent)).toEqual(['Catering', 'Something else']);
    fireEvent.change(value, { target: { value: 'other' } });
    expect(last(onChange)).toEqual({ all: [{ field: 'topic', op: 'eq', value: 'other' }] });
    // "is any of" gives checkboxes and a list value
    fireEvent.change(screen.getByLabelText('Operator'), { target: { value: 'in' } });
    expect(last(onChange)).toEqual({ all: [{ field: 'topic', op: 'in', value: [] }] });
    fireEvent.click(screen.getByLabelText('Catering'));
    expect(last(onChange)).toEqual({ all: [{ field: 'topic', op: 'in', value: ['catering'] }] });
    // score compares numbers
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: '$score' } });
    fireEvent.change(screen.getByLabelText('Operator'), { target: { value: 'gte' } });
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: '5' } });
    expect(last(onChange)).toEqual({ all: [{ field: '$score', op: 'gte', value: 5 }] });
  });

  it('hides the value for empty checks', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} initial={{ all: [{ field: 'email', op: 'eq', value: 'a' }] }} />);
    fireEvent.change(screen.getByLabelText('Operator'), { target: { value: 'not_empty' } });
    expect(last(onChange)).toEqual({ all: [{ field: 'email', op: 'not_empty' }] });
    expect(screen.queryByLabelText('Value')).toBeNull();
  });

  it('switches all/any, nests groups and removes rows', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} initial={{ all: [{ field: 'name', op: 'not_empty' }] }} />);
    fireEvent.change(screen.getByLabelText('Match all or any'), { target: { value: 'any' } });
    expect(last(onChange)).toEqual({ any: [{ field: 'name', op: 'not_empty' }] });
    fireEvent.click(screen.getByRole('button', { name: /^group$/i }));
    expect(last(onChange)).toEqual({ any: [{ field: 'name', op: 'not_empty' }, { all: [{ field: 'name', op: 'eq', value: '' }] }] });
    expect(screen.getByRole('group', { name: /level 2/ })).toBeTruthy();
    const removes = screen.getAllByRole('button', { name: 'Remove condition' });
    fireEvent.click(removes[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Remove this group' }));
    expect(last(onChange)).toBeUndefined();
  });

  it('offers submission metadata for pipeline conditions', () => {
    render(<Harness onChange={vi.fn()} initial={{ all: [{ field: 'name', op: 'eq', value: '' }] }} allowMeta />);
    const options = Array.from((screen.getByLabelText('Field') as HTMLSelectElement).options).map((o) => o.value);
    expect(options).toContain('$meta.utm_source');
  });

  it('describes conditions in words', () => {
    expect(
      describeCondition({ all: [{ field: 'topic', op: 'eq', value: 'catering' }, { any: [{ field: 'guests', op: 'gt', value: 10 }, { field: 'email', op: 'empty' }] }] }, contactDef)
    ).toBe('What is it about? is Catering and (How many guests? is greater than 10 or Email is empty)');
  });
});
