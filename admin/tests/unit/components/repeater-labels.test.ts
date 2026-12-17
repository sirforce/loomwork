import { describe, it, expect } from 'vitest';
import { repeaterRowLabel, repeaterItemNoun } from '@/components/content/fields/repeater-labels';

const optionFields = [
  { key: 'name', name: 'Option', type: 'short_text' },
  { key: 'value', name: 'Value', type: 'short_text' },
] as never;
const variantFields = [
  { key: 'sku', name: 'SKU', type: 'short_text' },
  { key: 'title', name: 'Title', type: 'short_text' },
  { key: 'price', name: 'Price', type: 'number' },
] as never;

describe('repeater row labels', () => {
  it('shows "name: value" for option rows', () => {
    expect(repeaterRowLabel({ name: 'Size', value: '250 g' }, optionFields, 0, 'Options')).toBe('Size: 250 g');
  });

  it('prefers a title, then a name or label, then the first text field', () => {
    expect(repeaterRowLabel({ sku: 'EO-1', title: 'Whole bean, 250 g' }, variantFields, 0, 'Variants')).toBe('Whole bean, 250 g');
    expect(repeaterRowLabel({ sku: 'EO-1' }, variantFields, 0, 'Variants')).toBe('EO-1');
  });

  it('falls back to the singular field name and a number for empty rows', () => {
    expect(repeaterRowLabel({}, variantFields, 1, 'Variants')).toBe('Variant 2');
    expect(repeaterRowLabel({}, optionFields, 0, 'Options')).toBe('Option 1');
    expect(repeaterRowLabel({}, optionFields, 2, 'Gallery')).toBe('Gallery 3');
  });

  it('strips markup and trims long text', () => {
    const long = '<p>' + 'a'.repeat(120) + '</p>';
    const label = repeaterRowLabel({ title: long }, [{ key: 'title', name: 'Title', type: 'short_text' }] as never, 0, 'Steps');
    expect(label.startsWith('aaa')).toBe(true);
    expect(label.length).toBeLessThanOrEqual(61);
  });

  it('names the add button after the item', () => {
    expect(repeaterItemNoun('Variants')).toBe('variant');
    expect(repeaterItemNoun('Opening hours')).toBe('opening hour');
    expect(repeaterItemNoun('FAQ entries')).toBe('FAQ entry');
    expect(repeaterItemNoun('Gallery')).toBe('gallery item');
  });
});
