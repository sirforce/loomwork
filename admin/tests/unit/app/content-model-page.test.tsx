/** Settings → Content model (spec 079, 4.3): the screen, with the server answered by hand. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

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
/** Being present is not a change: heartbeats, taking over and leaving are kept apart from what was sent to change something */
let presenceSent: typeof sent;
/** Every GET, in order */
let reads: string[];
let confirmed: boolean;
let asked: string[];
type Answer = { status?: number; body: object };
let answers: Record<string, () => Answer | Promise<Answer>>;

beforeEach(() => {
  role = 'ADMIN';
  sent = [];
  presenceSent = [];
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
    if (method !== 'GET') (path.includes('/presence/') ? presenceSent : sent).push({ method, path, body: init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {} });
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

describe('the editor, with someone else there (spec 079 §6)', () => {
  /** What the presence routes say, and the open stream */
  let there: { streams: number; lockedBy: string | null; also: string[]; status: number; refusal: object; beats: Array<{ session: string; editing: boolean }>; left: number; emit: (event: string, data: unknown) => void };
  const who = (name: string) => ({ type: 'person', name });
  const base = 'admin/page-types/t1/presence/';
  beforeEach(() => {
    const encoder = new TextEncoder();
    let stream: ReadableStreamDefaultController<Uint8Array> | null = null;
    there = { streams: 0, lockedBy: null, also: [], status: 200, refusal: {}, beats: [], left: 0, emit: (event, data) => stream?.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)) };
    const state = () => ({
      present: [{ who: who('me@example.com'), you: true, editing: !there.lockedBy, since: '2026-12-23T00:00:00Z' }, ...[...(there.lockedBy ? [there.lockedBy] : []), ...there.also].map((name) => ({ who: who(name), you: false, editing: name === there.lockedBy, since: '2026-12-23T00:00:00Z' }))],
      lock: role === 'ADMIN' || there.lockedBy ? { who: who(there.lockedBy ?? 'me@example.com'), you: !there.lockedBy, since: '2026-12-23T00:00:00Z' } : null,
      heartbeat_seconds: 10, ttl_seconds: 30,
    });
    answers[`POST ${base}`] = () => (there.status === 200 ? { body: { data: state() } } : { status: there.status, body: there.refusal });
    answers[`POST ${base}take-over/`] = () => { there.lockedBy = null; return { body: { data: state() } }; };
    const plain = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace('/api/cms/', '');
      const method = init?.method ?? 'GET';
      if (path === base && method === 'POST') there.beats.push(JSON.parse(init!.body as string) as { session: string; editing: boolean });
      if (path.startsWith(`${base}?session=`) && method === 'DELETE') { there.left += 1; presenceSent.push({ method, path, body: {} }); return Response.json({ left: true }); }
      if (path.startsWith(`${base}stream/`)) { there.streams += 1; return new Response(new ReadableStream<Uint8Array>({ start: (c) => { stream = c; } }), { headers: { 'Content-Type': 'text/event-stream' } }); }
      return plain(url, init);
    }));
  });
  const banner = () => screen.findByTestId('editing-banner');

  it('says who is editing, is read-only, and lets an Admin take over', async () => {
    there.lockedBy = 'ada@example.com';
    there.also = ['vi@example.com'];
    await openEditor();
    expect((await banner()).textContent).toContain('ada@example.com is editing this page type. You are reading it; your editor is read-only.');
    expect((await banner()).textContent).toContain('vi@example.com is also here.');
    expect(screen.queryByRole('button', { name: /Add a field|Remove|Move/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Price/ }));
    expect(screen.getByLabelText('Key').matches(':disabled')).toBe(true);
    // An Admin may change it: it is someone else's turn, not a matter of rights
    expect(screen.queryByText(/only Admins can change it/)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    await waitFor(() => expect(reads).toContain('admin/page-types/t1/versions/?page=1'));
    expect(screen.queryByRole('button', { name: /Restore version/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Fields' }));
    click('Take over');
    await screen.findByRole('button', { name: 'Remove: Place' });
    expect(presenceSent.some((s) => s.path === `${base}take-over/` && s.body.session === there.beats[0]!.session)).toBe(true);
    expect(screen.queryByText(/is editing this page type/)).toBeNull();
    expect(screen.getByLabelText('Key').matches(':disabled')).toBe(false);
    // The one who opened it first asked for the lock; nobody's session is anybody's but the server's
    expect(there.beats[0]).toMatchObject({ editing: true });
    expect(there.beats[0]!.session).toMatch(/^[a-f0-9]{36}$/);
  });

  it('shows someone who may not change the model who is there, without a way to take over, and they never ask for the lock', async () => {
    role = 'VIEWER';
    there.lockedBy = 'ada@example.com';
    await openEditor();
    expect((await banner()).textContent).toContain('ada@example.com is editing this page type.');
    expect(screen.queryByRole('button', { name: 'Take over' })).toBeNull();
    expect(screen.getByText(/only Admins can change it/)).toBeTruthy();
    expect(there.beats.every((b) => b.editing === false)).toBe(true);
  });

  it('tells of a save by someone else and offers the newest version, when nothing is unsaved here', async () => {
    await openEditor();
    await waitFor(() => expect(there.streams).toBe(1));
    expect(screen.queryByTestId('editing-banner')).toBeNull();
    const types = answers['GET admin/page-types/']!;
    answers['GET admin/page-types/'] = () => { const got = types() as { body: { data: Array<{ version: number; name: string }> } }; got.body.data[0]!.version = 5; got.body.data[0]!.name = 'Tours'; return got; };
    // An older or the same version is no news
    act(() => there.emit('saved', { version: 4, saved_by: who('grace@example.com') }));
    act(() => there.emit('saved', { version: 5, saved_by: who('grace@example.com') }));
    expect((await banner()).textContent).toContain('grace@example.com saved a newer version of this page type. What you see is older.');
    expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull();
    click('Load the newest');
    await screen.findByRole('heading', { level: 1, name: 'Tours' });
    expect(screen.getByText(/version 5/)).toBeTruthy();
    expect(screen.getByText('This is the newest version.').getAttribute('role')).toBe('status');
    await waitFor(() => expect(screen.queryByTestId('editing-banner')).toBeNull());
    expect(asked).toEqual([]);
    // Still the same stay: the editor that came with the newest version did not leave and come back
    expect(there.left).toBe(0);
  });

  it('keeps unsaved changes when someone else saves: nothing can be saved over it, and what would be lost is listed first', async () => {
    await openEditor();
    await waitFor(() => expect(there.streams).toBe(1));
    click('Remove: Place');
    act(() => there.emit('saved', { version: 5, saved_by: who('grace@example.com') }));
    expect((await banner()).textContent).toContain('grace@example.com saved a newer version of this page type.');
    const bar = screen.getByRole('region', { name: 'Unsaved changes' });
    await within(bar).findByText(/Someone saved a newer version. Your changes are still here/);
    expect((within(bar).getByRole('button', { name: 'Review and save' }) as HTMLButtonElement).disabled).toBe(true);
    // Either way to the newest version says what it costs
    click('Load the newest');
    const lose = await screen.findByRole('dialog');
    expect(within(lose).getByText('Removed “Place”')).toBeTruthy();
    click('Keep editing', lose);
    expect(screen.queryByRole('button', { name: 'Remove: Place' })).toBeNull();
    click(/Discard my changes and load the newest version/, bar);
    click('Discard and load the newest version', await screen.findByRole('dialog'));
    await screen.findByRole('button', { name: 'Remove: Place' });
  });

  it('does not take its own save for someone else’s', async () => {
    answers['POST admin/page-types/t1/preview/'] = () => ({ body: { data: { changes: nothing, refused_when_next_published: null, warnings: [] } } });
    answers['PATCH admin/page-types/t1'] = () => ({ body: { data: {} } });
    await openEditor();
    await waitFor(() => expect(there.streams).toBe(1));
    click('Remove: Place');
    let arrive!: () => void;
    const types = answers['GET admin/page-types/']!;
    answers['GET admin/page-types/'] = () => new Promise((resolve) => { arrive = () => { const got = types() as { body: { data: Array<{ version: number }> } }; got.body.data[0]!.version = 5; resolve(got); }; });
    click('Review and save');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Nothing in your content changes.');
    click('Save', dialog);
    await waitFor(() => expect(arrive).toBeTruthy());
    // The stream tells of the save before the saved model is back
    act(() => there.emit('saved', { version: 5, saved_by: who('me@example.com') }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/saved a newer version/)).toBeNull();
    arrive();
    await screen.findByText('Your changes are saved.');
    expect(screen.queryByText(/saved a newer version/)).toBeNull();
    // A save after that, by someone else, is news again
    act(() => there.emit('saved', { version: 6, saved_by: who('grace@example.com') }));
    expect((await banner()).textContent).toContain('grace@example.com saved a newer version');
  });

  it('says so when someone takes over, and keeps what was not saved for when the turn comes back', async () => {
    await openEditor();
    await waitFor(() => expect(there.streams).toBe(1));
    click('Remove: Place');
    there.lockedBy = 'grace@example.com';
    act(() => there.emit('lock', { by: who('grace@example.com'), from: who('me@example.com'), you_lost_it: true }));
    act(() => there.emit('state', { present: [], lock: { who: who('grace@example.com'), you: false, since: '2026-12-23T00:00:00Z' }, heartbeat_seconds: 10, ttl_seconds: 30 }));
    expect((await banner()).textContent).toContain('grace@example.com took over editing from you.');
    expect((await banner()).textContent).toContain('grace@example.com is editing this page type.');
    expect(screen.queryByRole('button', { name: /Add a field|Remove|Move/ })).toBeNull();
    const bar = screen.getByRole('region', { name: 'Unsaved changes' });
    expect(within(bar).getByText('You have changes that are not saved. Take over editing to save them.')).toBeTruthy();
    expect((within(bar).getByRole('button', { name: 'Review and save' }) as HTMLButtonElement).disabled).toBe(true);
    click('Take over');
    await waitFor(() => expect((within(bar).getByRole('button', { name: 'Review and save' }) as HTMLButtonElement).disabled).toBe(false));
    // What was removed before is still removed
    expect(screen.queryByText('Place')).toBeNull();
  });

  it('says when the thing was deleted or renamed while it was open', async () => {
    there.status = 404;
    there.refusal = { status: 404, code: 'NOT_FOUND', message: 'Page type not found' };
    await openEditor();
    expect((await screen.findByRole('alert')).textContent).toContain('This page type is no longer here: it was deleted, or given another key, while you had it open.');
    expect(screen.queryByRole('button', { name: /Add a field|Remove|Move/ })).toBeNull();
  });

  it('works as before when presence cannot be had, or is not there at all', async () => {
    for (const [status, refusal] of [[503, { code: 'PRESENCE_UNAVAILABLE' }], [404, { status: 404, code: 'NOT_FOUND', message: 'Route not found' }], [403, { error: 'no' }]] as const) {
      there.status = status;
      there.refusal = refusal;
      const { unmount } = render(<EditorPage />);
      await screen.findByRole('button', { name: 'Remove: Place' });
      await waitFor(() => expect(there.beats.length).toBeGreaterThan(0));
      expect(screen.queryByTestId('editing-banner')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      unmount();
      there.beats = [];
    }
  });

  it('leaves when the editor goes away, when the tab closes, and before the environment is switched', async () => {
    const { leaveEnvironment } = await import('@/lib/editing-presence');
    const { unmount } = render(<EditorPage />);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(there.beats).toHaveLength(1));
    await leaveEnvironment();
    expect(there.left).toBe(1);
    // The tab closing after that has nothing more to say
    window.dispatchEvent(new Event('pagehide'));
    unmount();
    expect(there.left).toBe(1);
    expect(presenceSent.filter((s) => s.method === 'DELETE').map((s) => s.path)).toEqual([`${base}?session=${there.beats[0]!.session}`]);
    expect(sent).toEqual([]);

    const again = render(<EditorPage />);
    await waitFor(() => expect(there.beats).toHaveLength(2));
    window.dispatchEvent(new Event('pagehide'));
    expect(there.left).toBe(2);
    again.unmount();
    const last = render(<EditorPage />);
    await waitFor(() => expect(there.beats).toHaveLength(3));
    last.unmount();
    expect(there.left).toBe(3);
    // Each stay was a session of its own
    expect(new Set(there.beats.map((b) => b.session)).size).toBe(3);
  });

  it('the read-only demo visitor is not present: it could not say so', async () => {
    (at.user as { isDemoVisitor?: boolean }).isDemoVisitor = true;
    try {
      await openEditor();
      await screen.findByRole('button', { name: /^Price/ });
      await new Promise((r) => setTimeout(r, 20));
      expect(there.beats).toEqual([]);
    } finally {
      delete (at.user as { isDemoVisitor?: boolean }).isDemoVisitor;
    }
  });

  it('is on components and collections too, each at its own address', async () => {
    at.params = { kind: 'components', name: 'hero' };
    answers['POST admin/components/hero/presence/'] = () => ({ body: { data: { present: [], lock: { who: who('ada@example.com'), you: false, since: '2026-12-23T00:00:00Z' }, heartbeat_seconds: 10, ttl_seconds: 30 } } });
    const first = render(<EditorPage />);
    expect((await banner()).textContent).toContain('ada@example.com is editing this component.');
    first.unmount();
    at.params = { kind: 'collections', name: 'faq' };
    answers['POST admin/collections/c1/presence/'] = answers['POST admin/components/hero/presence/']!;
    render(<EditorPage />);
    expect((await banner()).textContent).toContain('ada@example.com is editing this collection.');
  });
});
