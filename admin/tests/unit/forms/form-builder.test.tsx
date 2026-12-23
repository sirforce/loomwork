import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import { FormBuilder, actionForDrop } from '@/components/forms/builder/form-builder';
import { bodyOf, contactDef, makeForm, mockFetch, renderInWorkspace } from './helpers';

const cardOrder = () => Array.from(document.querySelectorAll('[data-field]')).map((el) => el.getAttribute('data-field'));

describe('FormBuilder', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('adds a field from the palette after the selected one, edits it, and undoes', () => {
    mockFetch({});
    renderInWorkspace(<FormBuilder />);
    expect(cardOrder()).toEqual(['name', 'email', 'topic', 'guests', 'total']);

    fireEvent.click(screen.getByRole('button', { name: /^your name/i, pressed: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Phone field' }));
    expect(cardOrder()).toEqual(['name', 'phone', 'email', 'topic', 'guests', 'total']);

    // The inspector edits the new field
    const props = screen.getByRole('complementary', { name: 'Properties' });
    fireEvent.change(within(props).getByLabelText('Question'), { target: { value: 'Mobile number' } });
    expect(screen.getByRole('button', { name: /^mobile number/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^undo/i }));
    expect(screen.queryByRole('button', { name: /^mobile number/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^undo/i }));
    expect(cardOrder()).not.toContain('phone');
    fireEvent.click(screen.getByRole('button', { name: /^redo/i }));
    expect(cardOrder()).toContain('phone');
  });

  it('removes an ending from its chip, says which ending is the fallback, and undoes', () => {
    mockFetch({});
    renderInWorkspace(<FormBuilder />);
    const rail = screen.getByRole('list', { name: 'Endings' });
    const names = () => within(rail).getAllByRole('listitem').map((li) => li.textContent);
    expect(names()).toHaveLength(2);
    // The fallback is the first ending without a condition, and the help says so
    expect(screen.getByText(/otherwise the first without a condition/i)).toBeTruthy();
    expect(names()[0]).toMatch(/^if/);
    expect(names()[1]).toMatch(/^else/);

    fireEvent.click(within(rail).getByRole('button', { name: 'Remove ending: Thanks!' }));
    expect(names()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^undo/i }));
    expect(names()).toHaveLength(2);

    // Pages keep their own way of being removed: no such button on their chips
    expect(screen.queryByRole('button', { name: /^Remove ending: Who/i })).toBeNull();
  });

  it('moves, duplicates and deletes with buttons and keyboard shortcuts', () => {
    mockFetch({});
    renderInWorkspace(<FormBuilder />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Your name down' }));
    expect(cardOrder().slice(0, 2)).toEqual(['email', 'name']);

    const emailCard = document.querySelector('[data-field="email"] [data-card-action="select"]') as HTMLElement;
    fireEvent.keyDown(emailCard, { key: 'ArrowDown', altKey: true });
    expect(cardOrder().slice(0, 2)).toEqual(['name', 'email']);

    fireEvent.keyDown(emailCard, { key: 'd', ctrlKey: true });
    expect(cardOrder()).toContain('email_2');
    fireEvent.keyDown(document.querySelector('[data-field="email_2"] [data-card-action="select"]')!, { key: 'Delete' });
    expect(cardOrder()).not.toContain('email_2');
  });

  it('edits options, logic and the key in the inspector', () => {
    mockFetch({});
    renderInWorkspace(<FormBuilder />);
    fireEvent.click(screen.getByRole('button', { name: /^what is it about/i }));
    const props = screen.getByRole('complementary', { name: 'Properties' });
    fireEvent.mouseDown(within(props).getByRole('tab', { name: 'Options' }));
    fireEvent.click(within(props).getByRole('button', { name: /^option$/i }));
    expect(within(props).getAllByLabelText(/label$/)).toHaveLength(3);

    fireEvent.mouseDown(within(props).getByRole('tab', { name: 'Advanced' }));
    const key = within(props).getByLabelText('Key');
    fireEvent.change(key, { target: { value: 'subject' } });
    fireEvent.blur(key);
    expect(cardOrder()).toContain('subject');
    // the guests condition followed the rename
    fireEvent.click(screen.getByRole('button', { name: /^how many guests/i }));
    fireEvent.mouseDown(within(props).getByRole('tab', { name: /logic/i }));
    expect((within(props).getByLabelText('Field') as HTMLSelectElement).value).toBe('subject');
  });

  it('autosaves the draft', async () => {
    const fetch = mockFetch({ 'PATCH /api/forms/f1': (_u: URL, init: RequestInit) => ({ data: { id: 'f1', key: 'contact', name: 'Contact', status: 'published', definition: JSON.parse(String(init.body)).definition } }) });
    renderInWorkspace(<FormBuilder />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Website field' }));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    await waitFor(() => expect(fetch).toHaveBeenCalled(), { timeout: 3000 });
    const call = fetch.mock.calls.find((c) => (c[1] as RequestInit).method === 'PATCH')!;
    expect(bodyOf(call).definition.fields.map((f: { key: string }) => f.key)).toContain('website');
    await waitFor(() => expect(screen.getByText('Draft saved')).toBeTruthy());
  });

  it('shows definition errors inline and does not publish', () => {
    const fetch = mockFetch({});
    const broken = { ...contactDef, fields: contactDef.fields.map((f) => (f.key === 'topic' ? { ...f, options: [] } : f)) };
    renderInWorkspace(<FormBuilder />, makeForm({ definition: broken }));
    fireEvent.click(screen.getByRole('button', { name: /publish changes/i }));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getAllByText(/choices need options/).length).toBeGreaterThan(0);
    expect(fetch.mock.calls.some((c) => String(c[0]).includes('/publish'))).toBe(false);
  });

  it('publishes a valid form after saving', async () => {
    const fetch = mockFetch({ 'POST /api/forms/f1/publish': { data: { version: 3 } } });
    const { workspace } = renderInWorkspace(<FormBuilder />);
    fireEvent.click(screen.getByRole('button', { name: /publish changes/i }));
    await waitFor(() => expect(workspace.reload).toHaveBeenCalled());
    expect(fetch.mock.calls.some((c) => String(c[0]) === '/api/forms/f1/publish')).toBe(true);
  });

  it('opens the live preview', () => {
    mockFetch({});
    renderInWorkspace(<FormBuilder />);
    fireEvent.click(screen.getByRole('button', { name: /preview/i }));
    expect(screen.getByRole('form', { name: 'Contact preview' })).toBeTruthy();
  });
});

describe('actionForDrop', () => {
  it('adds palette fields where they are dropped', () => {
    expect(actionForDrop(contactDef, { kind: 'palette', type: 'phone' }, { kind: 'field', key: 'email', page: 'who' })).toEqual({ type: 'addField', fieldType: 'phone', page: 'who', index: 1 });
    expect(actionForDrop(contactDef, { kind: 'palette', type: 'phone' }, { kind: 'page', page: 'what' })).toEqual({ type: 'addField', fieldType: 'phone', page: 'what' });
  });

  it('moves fields onto fields, pages and page chips', () => {
    expect(actionForDrop(contactDef, { kind: 'field', key: 'name', page: 'who' }, { kind: 'field', key: 'guests', page: 'what' })).toEqual({ type: 'moveField', key: 'name', page: 'what', index: 1 });
    expect(actionForDrop(contactDef, { kind: 'field', key: 'name', page: 'who' }, { kind: 'step', id: 'what' })).toMatchObject({ type: 'moveField', key: 'name', page: 'what' });
    expect(actionForDrop(contactDef, { kind: 'field', key: 'name', page: 'who' }, { kind: 'field', key: 'name', page: 'who' })).toBeNull();
  });

  it('reorders pages and endings', () => {
    expect(actionForDrop(contactDef, { kind: 'step', id: 'what' }, { kind: 'step', id: 'who' })).toEqual({ type: 'moveStep', id: 'what', index: 0 });
    expect(actionForDrop(contactDef, { kind: 'ending', id: 'end-general' }, { kind: 'ending', id: 'end-catering' })).toEqual({ type: 'moveEnding', id: 'end-general', index: 0 });
    expect(actionForDrop(contactDef, { kind: 'ending', id: 'end-general' }, { kind: 'field', key: 'name', page: 'who' })).toBeNull();
  });
});
