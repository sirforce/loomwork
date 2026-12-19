import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ReferenceField } from '@/components/content/fields/reference-field';
import type { FieldDefinition } from '@/lib/cms-api';

const guides: FieldDefinition = { name: 'Related guides', key: 'related_guides', type: 'reference', reference_type: 'page', page_type: 'brew-guide', multiple: true };
const coffees: FieldDefinition = { name: 'Recommended coffees', key: 'recommended_coffees', type: 'reference', reference_type: 'collection', collection_key: 'products', multiple: true };
const one: FieldDefinition = { name: 'Featured guide', key: 'featured', type: 'reference', reference_type: 'page', page_type: 'brew-guide' };

function api() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://x');
      calls.push(`${decodeURIComponent(url.pathname)}?${url.searchParams.toString()}`);
      if (url.pathname.endsWith('/pages/brew-guide/')) {
        return Response.json({
          meta: { count: 3, previous_page: null, next_page: null },
          data: [
            { slug: 'pour-over', name: 'pour-over', page_type: 'brew-guide', fields: { title: 'Pour over' } },
            { slug: 'cold-brew', name: 'cold-brew', page_type: 'brew-guide', fields: { title: 'Cold brew' } },
            { slug: 'batch-brewer', name: 'batch-brewer', page_type: 'brew-guide', fields: { title: 'Batch brewer' } },
          ],
        });
      }
      if (url.pathname.endsWith('/content/products/')) {
        return Response.json({ meta: { count: 2, previous_page: null, next_page: null }, data: { products: [{ meta: { id: 3 }, name: 'Daybreak blend' }, { meta: { id: 7 }, name: 'Winter hearth blend' }] } });
      }
      return Response.json({ data: [] });
    })
  );
  return calls;
}

describe('ReferenceField', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows each page of a list by its title, as stored', async () => {
    const calls = api();
    render(<ReferenceField field={guides} value={['/v2/pages/brew-guide/pour-over/', '/v2/pages/brew-guide/cold-brew/']} onChange={vi.fn()} />);
    const list = screen.getByRole('list', { name: 'Related guides: selected' });
    await waitFor(() => expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Pour overbrew-guide / pour-over', 'Cold brewbrew-guide / cold-brew']));
    // Read as an editor, from the field's own page type
    expect(calls[0]).toContain('/api/cms/pages/brew-guide/?');
    expect(calls[0]).toContain('preview=1');
    expect(screen.queryByText(/^pages \//)).toBeNull();
  });

  it('removing one of a list removes that one, and saves the list', async () => {
    api();
    const onChange = vi.fn();
    render(<ReferenceField field={guides} value={['/v2/pages/brew-guide/pour-over/', '/v2/pages/brew-guide/cold-brew/']} onChange={onChange} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Pour over' }));
    expect(onChange).toHaveBeenCalledWith(['/v2/pages/brew-guide/cold-brew/']);
  });

  it('the picker lists what can be picked without typing, leaves out what is selected, and adds to the list', async () => {
    api();
    const onChange = vi.fn();
    render(<ReferenceField field={guides} value={['/v2/pages/brew-guide/pour-over/']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a brew-guide page' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getAllByRole('button').filter((b) => /brew-guide \//.test(b.textContent ?? '')).map((b) => b.textContent)).toEqual(['Cold brewbrew-guide / cold-brew', 'Batch brewerbrew-guide / batch-brewer']));
    fireEvent.change(within(dialog).getByLabelText('Search'), { target: { value: 'batch' } });
    expect(within(dialog).queryByText('Cold brew')).toBeNull();
    fireEvent.click(within(dialog).getByText('Batch brewer'));
    expect(onChange).toHaveBeenCalledWith(['/v2/pages/brew-guide/pour-over/', '/v2/pages/brew-guide/batch-brewer/']);
  });

  it('collection items are picked by name and saved by their number', async () => {
    const calls = api();
    const onChange = vi.fn();
    render(<ReferenceField field={coffees} value={[3]} onChange={onChange} />);
    expect(await screen.findByText('Daybreak blend')).toBeTruthy();
    expect(calls.some((c) => c.startsWith('/api/cms/content/products/?'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Add from products' }));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByText('Winter hearth blend'));
    expect(onChange).toHaveBeenCalledWith([3, 7]);
  });

  it('a field that holds one: one value, and null when it is removed', async () => {
    api();
    const onChange = vi.fn();
    const { rerender } = render(<ReferenceField field={one} value={null} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select a brew-guide page' }));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByText('Cold brew'));
    expect(onChange).toHaveBeenLastCalledWith('/v2/pages/brew-guide/cold-brew/');
    rerender(<ReferenceField field={one} value="/v2/pages/brew-guide/cold-brew/" onChange={onChange} />);
    // With one selected there is nothing more to pick
    expect(screen.queryByRole('button', { name: 'Select a brew-guide page' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Cold brew' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('something that no longer exists is shown as that, not as a blank, and can be removed', async () => {
    api();
    const onChange = vi.fn();
    render(<ReferenceField field={guides} value={['/v2/pages/brew-guide/gone/', '/v2/pages/brew-guide/pour-over/']} onChange={onChange} />);
    expect(await screen.findByText('brew-guide (not found)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove gone' }));
    expect(onChange).toHaveBeenCalledWith(['/v2/pages/brew-guide/pour-over/']);
  });

  it('an empty list offers the picker; a failed load says so and can be tried again', async () => {
    let fail = true;
    vi.stubGlobal('fetch', vi.fn(async () => (fail ? Response.json({ message: 'no' }, { status: 500 }) : Response.json({ meta: { count: 1, previous_page: null, next_page: null }, data: [{ slug: 'pour-over', name: 'pour-over', page_type: 'brew-guide', fields: { title: 'Pour over' } }] }))));
    render(<ReferenceField field={guides} value={[]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a brew-guide page' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('The list could not be loaded.')).toBeTruthy();
    fail = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await within(dialog).findByText('Pour over')).toBeTruthy();
  });
});
