/** Settings → Content model (spec 079, 4.3): the screen, with the server answered by hand. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const at = vi.hoisted(() => ({ params: { kind: 'page-types', name: 'tour' }, push: vi.fn(), replace: vi.fn(), type: 'DEVELOPMENT', known: true, user: {} as object }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: at.push, replace: at.replace }), useParams: () => at.params, useSearchParams: () => new URLSearchParams(), usePathname: () => '/' }));
vi.mock('@/lib/tenant-context', () => { const useTenant = () => ({ currentEnvironment: at.known ? { id: 'e', name: 'Here', type: at.type } : null, environments: [] }); return { useTenant, useOptionalTenant: useTenant }; });
vi.mock('@/lib/auth-client', () => { const session = { data: { user: at.user } }; return { useSession: () => session }; });

import ListPage from '../../../src/app/(dashboard)/settings/content-model/page';
import EditorPage from '../../../src/app/(dashboard)/settings/content-model/[kind]/[name]/page';

const text = (key: string, name: string) => ({ key, name, type: 'short_text' });
const nothing = { renamed: [], retired: [], converted: [], added: [], items: 0 };
let role: string;
let sent: Array<{ method: string; path: string; body: Record<string, unknown> }>;
/** Every GET, in order */
let reads: string[];
let confirmed: boolean;
let asked: string[];
type Answer = { status?: number; body: object };
let answers: Record<string, () => Answer | Promise<Answer>>;

beforeEach(() => {
  role = 'ADMIN';
  sent = [];
  reads = [];
  asked = [];
  confirmed = true;
  at.known = true;
  at.replace.mockReset();
  // A ticked box inside a form measures itself
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('confirm', (message: string) => { asked.push(message); return confirmed; });
  at.params = { kind: 'page-types', name: 'tour' };
  at.type = 'DEVELOPMENT';
  at.push.mockReset();
  answers = {
    'GET /api/session/context': () => ({ body: { role } }),
    'GET admin/page-types/': () => ({ body: { data: [{ id: 't1', name: 'Tour', slug: 'tour', page_count: 2, version: 4, schema: { fields: [text('price', 'Price'), text('place', 'Place'), { key: 'blocks', name: 'Blocks', type: 'component_picker', components: ['hero'] }], components: { hero: { fields: [text('big', 'Big')] } }, seo: { url_pattern: '/tours/{slug}', og_type: 'article' } } }, { id: 't2', name: 'Guide', slug: 'guide', page_count: 0, version: 1, schema: { fields: [] } }] } }),
    'GET admin/collections/': () => ({ body: { data: [{ id: 'c1', name: 'Questions', key: 'faq', item_count: 1, version: 1, schema: { fields: [text('q', 'Question')] } }] } }),
    'GET admin/components/': () => ({ body: { data: [{ key: 'hero', name: 'Hero', description: null, fields: [text('big', 'Big')], used_by: ['tour', 'guide'], differs_in: [], version: 2 }] } }),
    'GET admin/page-types/t1/usage/': () => ({ body: { data: { items: 2, fields: { price: 2, place: 0 } } } }),
    'GET admin/components/hero/usage/': () => ({ body: { data: { items: 0, fields: {} } } }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = String(url).replace('/api/cms/', '');
    if (method === 'GET') reads.push(path);
    if (method !== 'GET') sent.push({ method, path, body: init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {} });
    const answer = await answers[`${method} ${path}`]?.();
    return new Response(JSON.stringify(answer?.body ?? { message: `not answered: ${method} ${path}` }), { status: answer ? (answer.status ?? 200) : 404 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const click = (name: string | RegExp, within_: HTMLElement = document.body) => fireEvent.click(within(within_).getByRole('button', { name }));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const openEditor = async () => { render(<EditorPage />); await screen.findByRole('heading', { level: 1 }); };

describe('the lists', () => {
  it('show each kind with its use, and make a new one', async () => {
    answers['POST admin/collections/'] = () => ({ status: 201, body: { data: { id: 'c2' } } });
    render(<ListPage />);
    expect((await screen.findByRole('link', { name: /Tour/ })).textContent).toContain('3 fields · 2 pages');
    click(/Components/);
    expect(screen.getByRole('link', { name: /Hero/ }).textContent).toContain('used by 2 page types');
    click(/Collections/);
    click('New collection');
    type('Name', 'Team Members');
    expect((screen.getByLabelText('Key') as HTMLInputElement).value).toBe('team-members');
    click('Create');
    await waitFor(() => expect(at.push).toHaveBeenCalledWith('/settings/content-model/collections/team-members'));
    expect(sent[0]).toMatchObject({ path: 'admin/collections/', body: { name: 'Team Members', key: 'team-members', schema: { fields: [] } } });
  });

  it('are for looking at when you are not an Admin', async () => {
    role = 'EDITOR';
    render(<ListPage />);
    await screen.findByText(/Admins can change them/);
    expect(screen.queryByRole('button', { name: /^New/ })).toBeNull();
  });
});

describe('the editor', () => {
  it('saves a renamed, a new and a moved field after a preview, on the version it was loaded from', async () => {
    answers['POST admin/page-types/t1/preview/'] = () => ({ body: { data: { changes: { ...nothing, renamed: [{ path: 'price', name: 'Price', to: 'cost', items: 2, versions: 2 }], added: ['open'] }, refused_when_next_published: { items: 1, by_problem: {}, examples: [{ id: 'p', slug: 'rome', locale: 'en', problems: [{ path: 'open', message: 'Open is required' }] }] }, warnings: ['Sites read the new key'] } } });
    answers['PATCH admin/page-types/t1'] = () => ({ body: { data: {} } });
    await openEditor();
    await screen.findByText(/filled in on 2/);
    fireEvent.click(screen.getByRole('button', { name: /^Price/ }));
    type('Key', 'cost');
    expect(screen.getByText(/Was “price”/)).toBeTruthy();
    click('Move down: Price');
    click('Add a field');
    fireEvent.click(await screen.findByRole('button', { name: /Yes or no/ }));
    await waitFor(() => expect(screen.getAllByLabelText('Label')).toHaveLength(2));
    fireEvent.change(screen.getAllByLabelText('Label')[1]!, { target: { value: 'Open' } });
    click('Review and save');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Price (price) becomes “cost”. Its value moves in 2 items.');
    expect(within(dialog).getByText(/rome \(en\): Open is required/)).toBeTruthy();
    expect(within(dialog).getByText('Sites read the new key')).toBeTruthy();
    click('Save', dialog);
    await waitFor(() => expect(sent.filter((s) => s.method === 'PATCH')).toHaveLength(1));
    const { body } = sent.find((s) => s.method === 'PATCH')!;
    expect(body).toMatchObject({ name: 'Tour', base_version: 4, renames: { price: 'cost' } });
    const schema = body.schema as { fields: Array<{ key: string }>; seo: object; components?: object };
    expect(schema.fields.map((f) => f.key)).toEqual(['place', 'cost', 'blocks', 'open']);
    expect(schema.seo).toEqual({ url_pattern: '/tours/{slug}', og_type: 'article' });
    expect(schema.components).toBeUndefined();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('You have changes that are not saved.')).toBeNull();
  });

  it('asks to be sure outside Development', async () => {
    at.type = 'PRODUCTION';
    answers['POST admin/page-types/t1/preview/'] = () => ({ body: { data: { changes: nothing, refused_when_next_published: null, warnings: [] } } });
    await openEditor();
    click('Remove: Place');
    click('Review and save');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/Usually you make changes in Development/);
    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox'));
    expect(save.disabled).toBe(false);
  });

  it('keeps your changes when someone else saved first', async () => {
    answers['POST admin/page-types/t1/preview/'] = () => ({ body: { data: { changes: nothing, refused_when_next_published: null, warnings: [] } } });
    answers['PATCH admin/page-types/t1'] = () => ({ status: 409, body: { code: 'STALE_MODEL', message: 'Someone saved a newer version' } });
    await openEditor();
    click('Remove: Place');
    click('Review and save');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Nothing in your content changes.');
    click('Save', dialog);
    await within(dialog).findByText('Someone saved a newer version');
    click('Cancel', dialog);
    // Said where the person is looking, and nothing can be saved over the newer version
    const bar = screen.getByRole('region', { name: 'Unsaved changes' });
    expect(within(bar).getByText(/Someone saved a newer version. Your changes are still here/)).toBeTruthy();
    expect((within(bar).getByRole('button', { name: 'Review and save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Remove: Place' })).toBeNull();
    // What would be lost is listed before it is
    click(/Discard my changes and load the newest version/, bar);
    const lose = await screen.findByRole('dialog');
    expect(within(lose).getByText('Removed “Place”')).toBeTruthy();
    click('Keep editing', lose);
    expect(screen.queryByRole('button', { name: 'Remove: Place' })).toBeNull();
    click(/Discard my changes and load the newest version/, bar);
    click('Discard and load the newest version', await screen.findByRole('dialog'));
    await screen.findByRole('button', { name: 'Remove: Place' });
    expect(screen.getByText('This is the newest version. Your changes were discarded.')).toBeTruthy();
  });

  it('does not save what is not finished, and says where', async () => {
    await openEditor();
    click('Add a field');
    fireEvent.click(await screen.findByRole('button', { name: /Dropdown/ }));
    await screen.findByText('Add at least one choice.');
    expect(screen.getByText('Give it a label or a key.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Review and save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('takes a choice typed letter by letter whole, and leaves the value of a saved one alone', async () => {
    answers['GET admin/collections/'] = () => ({ body: { data: [{ id: 'c1', name: 'Q', key: 'faq', version: 1, schema: { fields: [{ key: 'kind', name: 'Kind', type: 'dropdown', options: ['Blue'] }] } }] } });
    answers['POST admin/collections/c1/preview/'] = () => ({ body: { data: { changes: nothing, refused_when_next_published: null, warnings: [] } } });
    at.params = { kind: 'collections', name: 'faq' };
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: /^Kind/ }));
    click('Add a choice');
    for (const soFar of ['R', 'Re', 'Red']) type('Choice 2: label', soFar);
    type('Choice 1: label', 'Navy');
    expect(screen.getByLabelText('Key').getAttribute('aria-describedby')).toMatch(/-key-hint$/);
    click('Review and save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect((sent[0]!.body.schema as { fields: object[] }).fields[0]).toMatchObject({ options: [{ label: 'Navy', value: 'Blue' }, { label: 'Red', value: 'Red' }] });
  });

  it('shows others the fields without a way to change them', async () => {
    role = 'EDITOR';
    await openEditor();
    expect(screen.getByText(/only Admins can change it/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add a field|Remove|Move/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Price/ }));
    expect(screen.getByLabelText('Key').matches(':disabled')).toBe(true);
  });

  it('shows the form with the changes that are not saved', async () => {
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: /^Price/ }));
    type('Label', 'What it costs');
    fireEvent.click(screen.getByRole('tab', { name: 'Form preview' }));
    expect(await screen.findByText('What it costs')).toBeTruthy();
  });

  it('puts a removed field back under another key when its own is in use, and deletes one for good only by name', async () => {
    let tries = 0;
    answers['GET admin/page-types/t1/retired-fields/'] = () => ({ body: { data: [{ id: 'r1', path: 'old', key: 'old', definition: text('old', 'Old'), reason: 'removed', retired_at: '2026-12-01T00:00:00Z', items: 3, versions: 5 }] } });
    answers['POST admin/page-types/t1/retired-fields/r1/restore/'] = () => (tries++ === 0 ? { status: 409, body: { code: 'FIELD_KEY_TAKEN', message: 'There is a field "old" there now. Send another `key` to restore this one under.' } } : { body: { data: {} } });
    answers['DELETE admin/page-types/t1/retired-fields/r1/?confirm=old'] = () => ({ body: { data: {} } });
    await openEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Removed fields' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete old for good' }));
    const ask = await screen.findByRole('alertdialog');
    const confirm = within(ask).getByRole('button', { name: 'Delete' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(ask).getByRole('textbox'), { target: { value: 'old' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(sent.some((s) => s.method === 'DELETE')).toBe(true));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Put back old' }) as HTMLButtonElement).disabled).toBe(false));
    click('Put back old');
    const other = await screen.findByLabelText('Put it back under another key') as HTMLInputElement;
    expect(other.value).toBe('old_2');
    // In the words of the screen, not of the API
    expect(screen.getByRole('alert').textContent).toBe('There is a field “old” now. Put this one back under another key.');
    await waitFor(() => expect(document.activeElement).toBe(other));
    // A key the API would refuse is not sent
    fireEvent.change(other, { target: { value: 'Bad Key!' } });
    expect(screen.getByText('A key has small letters, digits and _, and starts with a letter.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Put back' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(other, { target: { value: 'old_2' } });
    click('Put back');
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: 'admin/page-types/t1/retired-fields/r1/restore/', body: { key: 'old_2' } }));
  });

  it('lists versions, compares two, and restores one after a preview', async () => {
    const version = (number: number, more: object = {}) => ({ number, name: 'Tour', source: 'change', restored_from: null, summary: null, saved_by: { type: 'person', name: 'ada@example.com' }, created_at: '2026-12-01T00:00:00Z', ...more });
    const changed = { added: [], removed: ['fee'], renamed: [], changed: [], reordered: [], settings: [] };
    answers['GET admin/page-types/t1/versions/?page=1'] = () => ({ body: { data: [version(4, { summary: changed }), version(3)], meta: { count: 2, next_page: null } } });
    answers['GET admin/page-types/t1/versions/compare/?from=3&to=4'] = () => ({ body: { data: { from: { ...version(3), definition: { fields: [text('fee', 'Fee')] } }, to: { ...version(4), definition: { fields: [] } }, changes: changed } } });
    answers['POST admin/page-types/t1/versions/3/preview/'] = () => ({ body: { data: { changes: { ...nothing, restored: [{ path: 'fee', items: 2, versions: 2 }] }, refused_when_next_published: { items: 0, by_problem: {}, examples: [] }, warnings: [] } } });
    answers['POST admin/page-types/t1/versions/3/restore/'] = () => ({ body: { data: {} } });
    await openEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    fireEvent.click(await screen.findByRole('button', { name: /Compare version 3/ }));
    const comparison = screen.getByRole('region', { name: 'Comparison' });
    await within(comparison).findByText('Removed “fee”');
    expect(within(comparison).getByText('fee')).toBeTruthy();
    click('Restore version 3');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('“fee” comes back, with its value in 2 items.');
    click('Restore', dialog);
    await waitFor(() => expect(sent.at(-1)!.path).toBe('admin/page-types/t1/versions/3/restore/'));
  });

  it('says a component is shared, renames it, and gives one page type its own', async () => {
    at.params = { kind: 'components', name: 'hero' };
    answers['PATCH admin/components/hero/'] = () => ({ body: { data: {} } });
    answers['POST admin/page-types/t1/components/hero/separate/'] = () => ({ body: { data: {} } });
    await openEditor();
    expect(screen.getByText(/in 2 page types: Tour \(tour\), Guide \(guide\)/)).toBeTruthy();
    click('Make it separate for Tour');
    let dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Its key') as HTMLInputElement).value).toBe('tour-hero');
    click('Make it separate', dialog);
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: 'admin/page-types/t1/components/hero/separate/', body: { key: 'tour-hero' } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    type('Key', 'banner');
    click('Rename…');
    dialog = await screen.findByRole('dialog');
    click('Rename', dialog);
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'PATCH', path: 'admin/components/hero/', body: { key: 'banner' } }));
    expect(at.replace).toHaveBeenCalledWith('/settings/content-model/components/banner');
  });

  it('reads the model once, when the environment is known: a second read would start the editor over under your hands', async () => {
    at.known = false;
    const { rerender } = render(<EditorPage />);
    await waitFor(() => expect(reads).toContain('/api/session/context'));
    expect(reads.filter((r) => r === 'admin/page-types/')).toHaveLength(0);
    at.known = true;
    rerender(<EditorPage />);
    await screen.findByRole('heading', { level: 1 });
    await screen.findByText(/filled in on 2/);
    expect(reads.filter((r) => r === 'admin/page-types/')).toHaveLength(1);
  });

  it('keeps the dialog until what was saved is on the screen, stays on the tab, and says it is saved', async () => {
    answers['POST admin/page-types/t1/preview/'] = () => ({ body: { data: { changes: nothing, refused_when_next_published: null, warnings: [] } } });
    answers['PATCH admin/page-types/t1'] = () => ({ body: { data: {} } });
    await openEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    type('Name', 'Tours');
    // From here on the model takes its time
    let arrive!: () => void;
    const types = answers['GET admin/page-types/']!;
    answers['GET admin/page-types/'] = () => new Promise((resolve) => { arrive = () => resolve(types() as Answer); });
    click('Review and save');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Its name or settings change too.');
    click('Save', dialog);
    await waitFor(() => expect(sent.some((s) => s.method === 'PATCH')).toBe(true));
    await waitFor(() => expect(arrive).toBeTruthy());
    // Nothing can be typed into the editor that is about to be replaced
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((within(screen.getByRole('dialog')).getByRole('button', { name: /Save/ }) as HTMLButtonElement).disabled).toBe(true);
    arrive();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('tab', { name: 'Settings' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Your changes are saved.').getAttribute('role')).toBe('status');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })));
  });

  it('asks before it discards, and puts a typed key back too', async () => {
    await openEditor();
    click('Remove: Place');
    confirmed = false;
    click('Discard');
    expect(asked).toEqual(['Discard all changes that are not saved?']);
    expect(screen.queryByRole('button', { name: 'Remove: Place' })).toBeNull();
    confirmed = true;
    click('Discard');
    expect(screen.getByRole('button', { name: 'Remove: Place' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull();
  });

  it('says a refusal in the words of the screen, and asks the preview again', async () => {
    let tries = 0;
    answers['POST admin/page-types/t1/preview/'] = () => (tries++ === 0
      ? { status: 409, body: { code: 'RETIRED_FIELDS_INSIDE', message: '"place" has retired fields inside it (place.note). Restore or purge them first.' } }
      : { body: { data: { changes: nothing, refused_when_next_published: null, warnings: ['Sites that read "place" stop'] } } });
    answers['PATCH admin/page-types/t1'] = () => ({ status: 422, body: { message: 'Invalid request body', details: { errors: { 'schema.fields[0].colour': ['Unknown property'] } } } });
    await openEditor();
    click('Remove: Place');
    click('Review and save');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('“place” has removed fields inside it (place.note). Put them back or delete them for good under Removed fields first.');
    click('Try again', dialog);
    await within(dialog).findByText('Sites that read “place” stop');
    click('Save', dialog);
    // The field by its label, not its number
    await within(dialog).findByText('Price (colour): Unknown property');
    expect(within(dialog).getByText('This can’t be saved as it is.')).toBeTruthy();
  });

  it('leads to the content of a type, and to the first page of one that has none', async () => {
    await openEditor();
    expect(screen.getByRole('link', { name: '2 pages' }).getAttribute('href')).toBe('/content/pages?type=tour');
    expect(screen.queryByRole('link', { name: 'Make the first page' })).toBeNull();
  });
  it('offers the first item of a collection that has none', async () => {
    answers['GET admin/collections/'] = () => ({ body: { data: [{ id: 'c1', name: 'Questions', key: 'faq', item_count: 0, version: 1, schema: { fields: [text('q', 'Question')] } }] } });
    at.params = { kind: 'collections', name: 'faq' };
    await openEditor();
    expect(screen.getByRole('link', { name: 'Add the first item' }).getAttribute('href')).toBe('/content/collections/faq');
  });

  it('gives the keyboard to a new field, to the next one after a removal, and to a new choice', async () => {
    await openEditor();
    click('Add a field');
    fireEvent.click(await screen.findByRole('button', { name: /Dropdown/ }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByLabelText('Label').at(-1)));
    click('Add a choice');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Choice 1: label')));
    expect(screen.getByText('Value (what sites read)')).toBeTruthy();
    click('Remove: Price');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Place/ })));
    expect(screen.getByText('Price removed.')).toBeTruthy();
    click('Move down: Place');
    expect(screen.getByText('Place moved to position 2 of 3.')).toBeTruthy();
  });

  it('marks a key that is wrong, says an amount of money is in cents, and names what a reference points to', async () => {
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: /^Price/ }));
    type('Key', 'Bad Key');
    const key = screen.getByLabelText('Key');
    expect(key.getAttribute('aria-invalid')).toBe('true');
    expect(key.getAttribute('aria-describedby')).toMatch(/-wrong .*-key-hint$/);
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'number' } });
    expect(screen.getByLabelText('Smallest')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/An amount of money/));
    expect(screen.getByLabelText('Smallest, in cents')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'reference' } });
    expect(within(screen.getByLabelText('Points to')).getByRole('option', { name: 'Questions (faq)' })).toBeTruthy();
    expect(within(screen.getByLabelText('Points to')).getByRole('option', { name: 'Tour (tour)' })).toBeTruthy();
  });

  it('goes to the first and the last tab with Home and End', async () => {
    await openEditor();
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Fields' }), { key: 'End' });
    expect(screen.getByRole('tab', { name: 'History' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'History' }), { key: 'Home' });
    expect(screen.getByRole('tab', { name: 'Fields' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').getAttribute('tabindex')).toBe('0');
  });

  it('shows the way to make a component when there is none, and offers one made in another tab', async () => {
    const library = answers['GET admin/components/']!;
    answers['GET admin/components/'] = () => ({ body: { data: [] } });
    at.params = { kind: 'page-types', name: 'guide' };
    await openEditor();
    click('Add a field');
    fireEvent.click(await screen.findByRole('button', { name: /Component picker/ }));
    const way = await screen.findByRole('link', { name: 'Make one under Components' });
    expect(way.getAttribute('href')).toBe('/settings/content-model?show=components');
    expect(way.getAttribute('target')).toBe('_blank');
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Blocks' } });
    // Made in the other tab; this one gets the keyboard again
    answers['GET admin/components/'] = library;
    fireEvent.focus(window);
    await screen.findByLabelText('Hero (hero)');
    // What was typed is still here
    expect((screen.getByLabelText('Label') as HTMLInputElement).value).toBe('Blocks');
  });

  it('says why a component can’t be renamed while there are changes', async () => {
    at.params = { kind: 'components', name: 'hero' };
    await openEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    type('Key', 'banner');
    type('Name', 'Big hero');
    expect(screen.getByText('Save or discard your changes first.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Rename…' }) as HTMLButtonElement).disabled).toBe(true);
    click('Discard');
    expect((screen.getByLabelText('Key') as HTMLInputElement).value).toBe('hero');
  });

  it('calls the first version Created', async () => {
    answers['GET admin/page-types/t1/versions/?page=1'] = () => ({ body: { data: [{ number: 1, name: 'Tour', source: 'change', restored_from: null, summary: null, saved_by: null, created_at: '2026-12-01T00:00:00Z' }], meta: { count: 1, next_page: null } } });
    await openEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect((await screen.findByText(/^Created ·/)).textContent).not.toMatch(/Changed/);
  });

  it('asks to be sure outside Development before deleting, putting back and deleting for good', async () => {
    at.type = 'PRODUCTION';
    at.params = { kind: 'page-types', name: 'guide' };
    answers['GET admin/page-types/t2/retired-fields/'] = () => ({ body: { data: [{ id: 'r1', path: 'old', key: 'old', definition: text('old', 'Old'), reason: 'removed', retired_at: '2026-12-01T00:00:00Z', items: 3, versions: 5 }] } });
    answers['POST admin/page-types/t2/retired-fields/r1/restore/'] = () => ({ body: { data: {} } });
    await openEditor();
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    click('Delete');
    let ask = await screen.findByRole('alertdialog');
    fireEvent.change(within(ask).getByRole('textbox'), { target: { value: 'guide' } });
    expect((within(ask).getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(ask).getByRole('checkbox'));
    expect((within(ask).getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(false);
    click('Cancel', ask);

    fireEvent.click(screen.getByRole('tab', { name: 'Removed fields' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete old for good' }));
    ask = await screen.findByRole('alertdialog');
    fireEvent.change(within(ask).getByRole('textbox'), { target: { value: 'old' } });
    expect((within(ask).getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
    click('Cancel', ask);

    click('Put back old');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/with its values in 3 items/)).toBeTruthy();
    expect(sent).toHaveLength(0);
    const put = within(dialog).getByRole('button', { name: 'Put back' }) as HTMLButtonElement;
    expect(put.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(put);
    await waitFor(() => expect(sent.at(-1)?.path).toBe('admin/page-types/t2/retired-fields/r1/restore/'));
  });
});

describe('the lists, for someone new', () => {
  it('say what a page type is and what comes next when there is none, and try again after a failure', async () => {
    let fails = true;
    const types = answers['GET admin/page-types/']!;
    answers['GET admin/page-types/'] = () => (fails ? { status: 500, body: { message: 'Something broke' } } : { body: { data: [] } });
    render(<ListPage />);
    fails = false;
    click('Try again', await screen.findByRole('alert'));
    await screen.findByText('No page types yet.');
    expect(screen.getByText(/A page type is the set of fields a kind of page has/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'New page type' })).toHaveLength(2);
    void types;
  });

  it('keep the list that is shown in the address', async () => {
    render(<ListPage />);
    await screen.findByRole('link', { name: /Tour/ });
    click(/Collections/);
    expect(at.replace).toHaveBeenCalledWith('/settings/content-model?show=collections', { scroll: false });
  });

  it('make a slug that starts with a digit as it is, and ask for one when the name has no letters for it', async () => {
    render(<ListPage />);
    await screen.findByRole('link', { name: /Tour/ });
    click('New page type');
    type('Name', '404 page');
    expect((screen.getByLabelText('Slug') as HTMLInputElement).value).toBe('404-page');
    type('Name', '日本語');
    expect(screen.getByText('Type a slug: small letters, digits and hyphens.')).toBeTruthy();
  });

  it('say so outside Development, and ask to be sure before making something there', async () => {
    at.type = 'PRODUCTION';
    render(<ListPage />);
    await screen.findByText(/This is Here. Usually you make changes in Development/);
    click('New page type');
    type('Name', 'Offer');
    const create = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('checkbox'));
    expect(create.disabled).toBe(false);
  });
});
