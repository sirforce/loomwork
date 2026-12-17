import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RepeaterField } from '../../../src/components/content/fields/repeater-field';
import { dropdownOptions } from '../../../src/components/content/fields/dropdown-field';
import { ComponentPickerField } from '../../../src/components/content/fields/component-picker-field';
import { ComponentField } from '../../../src/components/content/fields/component-field';
import { MediaField } from '../../../src/components/content/fields/media-field';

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
    fireEvent.click(screen.getByRole('button', { name: /add feature/i }));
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

// Schemas as the API returns them: page type components keyed by name (samples/*/content/schema.json)
const componentSchema = {
  components: {
    rich_text: { name: 'Rich text', fields: [{ name: 'Heading', key: 'heading', type: 'short_text' as const }] },
    stats: {
      name: 'Stats',
      fields: [
        { name: 'Heading', key: 'heading', type: 'short_text' as const },
        { name: 'Items', key: 'items', type: 'repeater' as const, fields: [{ name: 'Value', key: 'value', type: 'short_text' as const }] },
      ],
    },
  },
};
const sections = { name: 'Sections', key: 'sections', type: 'component_picker' as const, components: ['rich_text', 'stats'] };

describe('ComponentPickerField', () => {
  it("renders each section's fields from the page type's components", () => {
    render(
      <ComponentPickerField
        field={sections}
        schema={componentSchema}
        value={[
          { type: 'rich_text', fields: { heading: 'Why we started' } },
          { type: 'stats', fields: { heading: 'Relay today', items: [{ value: '2,300+' }] } },
        ]}
        onChange={vi.fn()}
      />
    );
    expect(screen.getByDisplayValue('Why we started')).toBeTruthy();
    expect(screen.getByDisplayValue('Relay today')).toBeTruthy();
    expect(screen.getByDisplayValue('2,300+')).toBeTruthy();
    expect(screen.getByText('Rich text')).toBeTruthy();
    expect(screen.queryByText('No fields defined for this component')).toBeNull();
  });

  it('saves sections as { type, fields } without internal ids', () => {
    const onChange = vi.fn();
    render(
      <ComponentPickerField
        field={sections}
        schema={componentSchema}
        value={[{ type: 'rich_text', fields: { heading: 'Old' } }]}
        onChange={onChange}
      />
    );
    fireEvent.change(screen.getByDisplayValue('Old'), { target: { value: 'New' } });
    expect(onChange).toHaveBeenLastCalledWith([{ type: 'rich_text', fields: { heading: 'New' } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Rich text' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('reads sections written in the single-key shape', () => {
    render(<ComponentPickerField field={sections} schema={componentSchema} value={[{ rich_text: { heading: 'Keyed' } }]} onChange={vi.fn()} />);
    expect(screen.getByDisplayValue('Keyed')).toBeTruthy();
  });
});

describe('ComponentField', () => {
  it('finds its fields by the component name in the schema', () => {
    render(
      <ComponentField
        field={{ name: 'Hero', key: 'hero', type: 'component', component: 'rich_text' }}
        schema={componentSchema}
        value={{ heading: 'Hello' }}
        onChange={vi.fn()}
      />
    );
    expect(screen.getByDisplayValue('Hello')).toBeTruthy();
  });
});

describe('MediaField', () => {
  const gallery = { name: 'Gallery', key: 'gallery', type: 'media' as const, multiple: true };

  it('shows a gallery (a list of URLs) as thumbnails', () => {
    render(<MediaField field={gallery} value={['https://m.test/a.jpg', 'https://m.test/b.jpg']} onChange={vi.fn()} />);
    const imgs = screen.getAllByRole('img') as HTMLImageElement[];
    expect(imgs.map((i) => i.getAttribute('src'))).toEqual(['https://m.test/a.jpg', 'https://m.test/b.jpg']);
  });

  it('adds and removes gallery images, keeping a list', () => {
    const onChange = vi.fn();
    render(<MediaField field={gallery} value={['https://m.test/a.jpg', 'https://m.test/b.jpg']} onChange={onChange} />);
    fireEvent.click(screen.getAllByRole('button', { name: /remove image/i })[0]!);
    expect(onChange).toHaveBeenLastCalledWith(['https://m.test/b.jpg']);
  });

  it('never puts an array or a media: reference into an image src', () => {
    const { container } = render(<MediaField field={{ name: 'Image', key: 'image', type: 'media' }} value={['https://m.test/a.jpg']} onChange={vi.fn()} />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://m.test/a.jpg');
    const ref = render(<MediaField field={gallery} value={['media:cafe.jpg']} onChange={vi.fn()} />);
    expect(ref.container.querySelector('img')).toBeNull();
    expect(ref.getByText('cafe.jpg')).toBeTruthy();
  });

  it('replaces a broken thumbnail with a placeholder', () => {
    render(<MediaField field={gallery} value={['https://m.test/missing.jpg']} onChange={vi.fn()} />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('missing.jpg')).toBeTruthy();
  });
});

describe('ShortTextField with multiple values (e.g. gallery alt texts)', () => {
  const alts = { name: 'Gallery alt text', key: 'images_alt', type: 'short_text' as const, multiple: true };

  it('edits each value on its own and keeps a list', async () => {
    const { ShortTextField } = await import('../../../src/components/content/fields/short-text-field');
    const onChange = vi.fn();
    render(<ShortTextField field={alts} value={['A cup', 'A bag']} onChange={onChange} />);
    fireEvent.change(screen.getByDisplayValue('A bag'), { target: { value: 'A bag of beans' } });
    expect(onChange).toHaveBeenLastCalledWith(['A cup', 'A bag of beans']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Gallery alt text 1' }));
    expect(onChange).toHaveBeenLastCalledWith(['A bag']);
    fireEvent.click(screen.getByRole('button', { name: /add/i }));
    expect(onChange).toHaveBeenLastCalledWith(['A cup', 'A bag', '']);
  });
});
