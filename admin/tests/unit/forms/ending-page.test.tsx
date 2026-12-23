/** Spec 080, step 2: "After sending" in the ending editor, and the page picker. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Ending, FormDefinition } from '@loomwork-cms/forms';

const listPages = vi.fn();
vi.mock('@/lib/cms-api', async (orig) => {
  const actual = await orig<typeof import('@/lib/cms-api')>();
  return { ...actual, cmsApi: { listPages: (...a: unknown[]) => listPages(...a) } };
});

import { EndingInspector } from '@/components/forms/builder/inspector';
import { EndingView } from '@/components/forms/builder/ending-view';
import { builderReducer, initialState, type BuilderAction } from '@/lib/forms/builder-state';
import { contactDef } from './helpers';

const page = (slug: string, over: Record<string, unknown> = {}) => ({ slug, name: slug, page_type: 'landing-page', updated: '2026-12-01T00:00:00Z', published: '2026-12-01T00:00:00Z', status: 'published', fields: {}, ...over });
const PAGES = [
  page('thank-you', { fields: { title: 'Thank you' } }),
  page('pricing', { name: 'Pricing' }),
  page('coming-soon', { name: 'Coming soon', status: 'draft', published: null }),
  page('about', { name: 'About us', page_type: null }),
  page('docs-intro', { name: 'Docs intro', doc: { workspace: 'docs', version: 'v1', slug: 'intro', path: '/docs/intro' } }),
];
const REF = '/v2/pages/landing-page/thank-you/';
const rich: Ending = { id: 'e', title: 'Thanks, {name}', body: '<p>Hello {name}</p>', button: { label: 'Go', url: '/work' } };

function inspector(ending: Ending) {
  const definition: FormDefinition = { ...contactDef, endings: [ending] };
  const actions: BuilderAction[] = [];
  const view = render(<EndingInspector id={ending.id} definition={definition} dispatch={(a) => actions.push(a)} />);
  return { actions, definition, ...view };
}
const choice = (name: string) => screen.getByRole('radio', { name: new RegExp(`^${name}`) });

describe('After sending', () => {
  beforeEach(() => {
    listPages.mockReset();
    listPages.mockResolvedValue({ data: PAGES, meta: { count: PAGES.length, previous_page: null, next_page: null } });
  });

  it('leads the ending editor with three choices, each at least 44px high', () => {
    inspector(rich);
    const group = screen.getByRole('radiogroup', { name: 'After sending' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual([expect.stringContaining('Show this ending here'), expect.stringContaining('Go to a page of this site'), expect.stringContaining('Go to another address')]);
    for (const r of radios) expect(r.className).toContain('min-h-[44px]');
    expect(choice('Show this ending here').getAttribute('aria-checked')).toBe('true');
    // It comes before the title
    expect(group.compareDocumentPosition(screen.getByLabelText('Title')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Neither the picker nor the address input until asked for
    expect(screen.queryByLabelText('Redirect to')).toBeNull();
    expect(screen.queryByRole('button', { name: /choose a page/i })).toBeNull();
    expect(listPages).not.toHaveBeenCalled();
  });

  it('shows what is stored: a page, or an address', async () => {
    const first = inspector({ ...rich, page: REF });
    expect(choice('Go to a page of this site').getAttribute('aria-checked')).toBe('true');
    await waitFor(() => expect(screen.getAllByText('Thank you').length).toBeGreaterThan(0));
    expect(screen.getByText('landing-page / thank-you')).toBeTruthy();
    expect(screen.getAllByText('Shown at the top of that page, once.').length).toBeGreaterThanOrEqual(3);
    first.unmount();

    inspector({ ...rich, redirect_url: 'https://site.example/thanks' });
    expect(choice('Go to another address').getAttribute('aria-checked')).toBe('true');
    expect((screen.getByLabelText('Redirect to') as HTMLInputElement).value).toBe('https://site.example/thanks');
  });

  it('picks a page: search by title or slug, the type beside each, a mark on what is not published', async () => {
    const { actions } = inspector(rich);
    fireEvent.click(choice('Go to a page of this site'));
    const open = screen.getByRole('button', { name: /choose a page/i });
    expect(open.className).toContain('min-h-11');
    fireEvent.click(open);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('Thank you')).toBeTruthy());
    // Read as an editor, so drafts can be picked; doc pages have no address as a page
    expect(listPages).toHaveBeenCalledWith(undefined, expect.objectContaining({ preview: 1 }));
    expect(within(dialog).queryByText('Docs intro')).toBeNull();
    expect(within(dialog).getByText('landing-page / thank-you')).toBeTruthy();
    expect(within(dialog).getByText('single page / about')).toBeTruthy();
    const draft = within(dialog).getByRole('button', { name: /Coming soon/ });
    expect(within(draft).getByText('Not published')).toBeTruthy();
    expect(within(within(dialog).getByRole('button', { name: /Thank you/ })).queryByText('Not published')).toBeNull();

    const search = within(dialog).getByLabelText('Search pages');
    expect(search.className).toContain('h-11');
    fireEvent.change(search, { target: { value: 'pric' } });
    expect(within(dialog).queryByText('Thank you')).toBeNull();
    fireEvent.change(search, { target: { value: 'THANK-YOU' } });
    expect(within(dialog).queryByText('Pricing')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: /Thank you/ }));
    expect(actions.at(-1)).toEqual({ type: 'updateEnding', id: 'e', patch: { page: REF, redirect_url: undefined }, coalesce: false });

    // A single page is stored with the type "*"
    fireEvent.click(screen.getByRole('button', { name: /choose a page/i }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /About us/ }));
    expect(actions.at(-1)).toMatchObject({ patch: { page: '/v2/pages/*/about/' } });
  });

  it('says so when the chosen page is not published, or is not there', async () => {
    const first = inspector({ ...rich, page: '/v2/pages/landing-page/coming-soon/' });
    await waitFor(() => expect(screen.getAllByText('Coming soon').length).toBeGreaterThan(0));
    expect(screen.getByText(/This page is not published\. Until it is, the ending is shown in place of the form\./)).toBeTruthy();
    first.unmount();
    inspector({ ...rich, page: '/v2/pages/landing-page/gone/' });
    await waitFor(() => expect(screen.getByText(/This page was not found\. Until it is there and published, the ending is shown in place of the form\./)).toBeTruthy());
    expect(screen.getAllByText('landing-page / gone').length).toBeGreaterThan(0);
  });

  it('says so when the list cannot be loaded, and tries again', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    listPages.mockRejectedValueOnce(new Error('down'));
    inspector({ ...rich, page: REF });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText('The pages could not be loaded.')).toBeTruthy();
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getAllByText('Thank you').length).toBeGreaterThan(0));
    err.mockRestore();
  });

  it('clears what belonged to the other choice when it is switched, in one step', () => {
    const page = inspector({ ...rich, page: REF });
    fireEvent.click(choice('Go to another address'));
    expect(page.actions.at(-1)).toEqual({ type: 'updateEnding', id: 'e', patch: { page: undefined, redirect_url: undefined }, coalesce: false });
    page.unmount();

    const url = inspector({ ...rich, redirect_url: 'https://site.example/thanks' });
    fireEvent.click(choice('Show this ending here'));
    expect(url.actions.at(-1)).toEqual({ type: 'updateEnding', id: 'e', patch: { page: undefined, redirect_url: undefined }, coalesce: false });
    url.unmount();

    // Nothing to clear: nothing is dispatched
    const here = inspector(rich);
    fireEvent.click(choice('Go to another address'));
    expect(here.actions).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Redirect to'), { target: { value: 'https://site.example/x' } });
    expect(here.actions.at(-1)).toMatchObject({ patch: { redirect_url: 'https://site.example/x', page: undefined } });
  });

  it('undo brings back what a switch cleared', () => {
    const definition: FormDefinition = { ...contactDef, endings: [{ ...rich, page: REF }] };
    let state = initialState(definition);
    const view = render(<EndingInspector id="e" definition={state.definition} dispatch={(a) => (state = builderReducer(state, a))} />);
    fireEvent.click(choice('Show this ending here'));
    expect(state.definition.endings![0]!.page).toBeUndefined();
    state = builderReducer(state, { type: 'undo' });
    expect(state.definition.endings![0]!.page).toBe(REF);
    view.rerender(<EndingInspector id="e" definition={state.definition} dispatch={(a) => (state = builderReducer(state, a))} />);
    expect(choice('Go to a page of this site').getAttribute('aria-checked')).toBe('true');
  });

  it('removes the page', async () => {
    const { actions } = inspector({ ...rich, page: REF });
    const remove = await screen.findByRole('button', { name: 'Remove the page' });
    expect(remove.className).toContain('h-11');
    fireEvent.click(remove);
    expect(actions.at(-1)).toMatchObject({ type: 'updateEnding', patch: { page: undefined } });
  });

  it('shows a stored value that is not a reference as it is, without following it', async () => {
    inspector({ ...rich, page: 'https://evil.example/x' });
    expect(screen.getByText('This is not a page of this site. Choose a page.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /evil/ })).toBeNull();
  });

  it('the preview says where the respondent lands', async () => {
    const here = inspector(rich);
    const preview = () => screen.getByRole('region', { name: 'Preview of this ending' });
    expect(within(preview()).getByText('Shown in place of the form.')).toBeTruthy();
    here.unmount();

    const onPage = inspector({ ...rich, page: REF });
    await waitFor(() => expect(within(preview()).getByText(/The respondent goes to the page/)).toBeTruthy());
    expect(within(preview()).getByText('Thank you')).toBeTruthy();
    expect(within(preview()).getByText(/and sees this at the top of it, once\./)).toBeTruthy();
    expect(within(preview()).getByRole('heading', { name: 'Thanks, Ada Lovelace' })).toBeTruthy();
    onPage.unmount();

    inspector({ ...rich, redirect_url: 'https://site.example/thanks' });
    expect(within(preview()).getByText(/The respondent is sent to/)).toBeTruthy();
  });
});

describe('EndingView with a page', () => {
  it('says that the ending is shown on that page', () => {
    render(<EndingView ending={{ ...rich, page: REF }} definition={contactDef} data={{ answers: { name: 'Ada' }, hidden: {}, score: 0, formName: 'Contact' }} />);
    expect(screen.getByRole('heading', { name: 'Thanks, Ada' })).toBeTruthy();
    expect(screen.getByText(/Shown at the top of the page/)).toBeTruthy();
    expect(screen.getByText('landing-page / thank-you')).toBeTruthy();
  });
});
