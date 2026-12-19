import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import type { ReactNode } from 'react';

const proxyFetch = vi.fn();
vi.mock('@/lib/proxy-fetch', () => ({ proxyFetch: (...args: unknown[]) => proxyFetch(...args) }));
const session = vi.hoisted(() => ({ email: 'editor@a.test' as string | null, id: 'u1' as string | null }));
vi.mock('@/lib/auth-client', () => ({ useSession: () => ({ data: session.email ? { user: { email: session.email, ...(session.id && { id: session.id }) } } : null }) }));

import { ReviewPanel } from '../../../src/components/content/review-panel';
import { OpenBugsBadge } from '../../../src/components/content/open-bugs';
import { anchorLabel, noteFields, canDeleteNotes, canResolveNotes, canWriteNotes, openBugs, summaryKey, type ContentNote } from '../../../src/lib/content-notes';
import { ViewerAccessProvider, type ViewerAccess } from '../../../src/lib/viewer-access';

const json = (body: unknown, status = 200) => (status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const as = (access: ViewerAccess, node: ReactNode) => render(<ViewerAccessProvider value={access}>{node}</ViewerAccessProvider>);

interface Call {
  url: string;
  method: string;
  body: unknown;
}
let calls: Call[];
let routes: Array<[string, RegExp, (call: Call) => Response]>;
const on = (method: string, pattern: RegExp, answer: (call: Call) => Response) => routes.push([method, pattern, answer]);

const note = (over: Partial<ContentNote> = {}): ContentNote => ({
  id: 'n1', type: 'bug', status: 'open', body: 'The price is wrong', locale: null, version: null, anchor: { field: 'fields.price' }, anchor_lost: null, mentions: [],
  author: { type: 'admin_user', id: 'u1', email: 'editor@a.test' }, created_at: '2026-12-19T10:00:00Z', edited_at: null, resolved_at: null, resolved_by: null, replies: [], ...over,
});
const item = { type: 'page' as const, pageType: 'landing', slug: 'launch' };
const fields = [{ path: 'fields.headline', label: 'Headline' }, { path: 'fields.price', label: 'Price' }];
const B = '/api/cms/content/page/p1/notes';

beforeEach(() => {
  calls = [];
  routes = [];
  session.email = 'editor@a.test';
  session.id = 'u1';
  window.history.replaceState(null, '', '/content/pages/landing/launch');
  proxyFetch.mockReset();
  proxyFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const match = [...routes].reverse().find(([method, pattern]) => method === call.method && pattern.test(url));
    return match ? match[2](call) : json({ message: 'not found' }, 404);
  });
  on('GET', /content-items/, () => json({ data: [{ id: 'p1' }] }));
});
afterEach(cleanup);

const openPanel = async () => fireEvent.click(await screen.findByRole('button', { name: /Review notes/ }));

describe('helpers', () => {
  it('names what a note is about', () => {
    expect(anchorLabel({ anchor: null, anchor_lost: null }, fields)).toBe('Whole item');
    expect(anchorLabel({ anchor: { field: 'fields.price' }, anchor_lost: null }, fields)).toBe('Price');
    expect(anchorLabel({ anchor: { field: 'fields.sections', block: '1' }, anchor_lost: null }, fields)).toBe('sections, item 2');
    expect(anchorLabel({ anchor: null, anchor_lost: { field: 'fields.price' } }, fields)).toBe('Whole item. Was on: Price, which is no longer there');
  });

  it('lists a type\'s fields by name, or by a readable key when a field has no name', () => {
    expect(noteFields([{ key: 'price', name: 'Price (EUR)' }, { key: 'hero_image' }, { key: 'cta-label', name: '  ' }, { key: 'x', label: 'Extra' }])).toEqual([
      { path: 'fields.price', label: 'Price (EUR)' },
      { path: 'fields.hero_image', label: 'Hero image' },
      { path: 'fields.cta-label', label: 'Cta label' },
      { path: 'fields.x', label: 'Extra' },
    ]);
    expect(noteFields(null)).toEqual([]);
  });

  it('keys list rows and summary rows the same way', () => {
    expect(summaryKey({ slug: 'launch', page_type: 'landing' })).toBe('landing/launch');
    expect(summaryKey({ slug: 'about', page_type: null })).toBe('*/about');
    expect(summaryKey({ slug: 'news' })).toBe('news');
    expect(summaryKey({ collection: 'menu', item: 7 })).toBe('menu/7');
    const bugs = openBugs([{ type: 'page', id: 'a', slug: 'launch', page_type: 'landing', open: 3, open_bugs: 2 }, { type: 'page', id: 'b', slug: 'x', page_type: null, open: 1, open_bugs: 0 }]);
    expect([...bugs]).toEqual([['landing/launch', 2]]);
  });

  it.each([
    [{ role: 'OWNER' }, true, true, true],
    [{ role: 'ADMIN' }, true, true, true],
    [{ role: 'EDITOR' }, true, true, false],
    [{ role: 'VIEWER' }, true, false, false],
    [{ role: 'VIEWER', isSuperAdmin: true }, true, true, true],
    [{ role: 'OWNER', isDemoVisitor: true }, false, false, false],
  ] as Array<[ViewerAccess, boolean, boolean, boolean]>)('%o may write %s, resolve %s, delete %s', (access, write, resolve, remove) => {
    expect([canWriteNotes(access), canResolveNotes(access), canDeleteNotes(access)]).toEqual([write, resolve, remove]);
  });

  it('the list badge shows open bugs, or nothing', () => {
    const { container, rerender } = render(<OpenBugsBadge count={2} />);
    expect(container.textContent).toBe('2 bugs');
    rerender(<OpenBugsBadge count={1} />);
    expect(container.textContent).toBe('1 bug');
    rerender(<OpenBugsBadge count={0} />);
    expect(container.textContent).toBe('');
    rerender(<OpenBugsBadge count={undefined} />);
    expect(container.textContent).toBe('');
  });
});

describe('ReviewPanel', () => {
  it('shows the counts on the button, and the notes with what they are about', async () => {
    on('GET', /notes\/$/, () => json({ data: [note(), note({ id: 'n2', type: 'question', body: 'Final headline?', anchor: null, author: { type: 'admin_user', email: 'viewer@a.test' } }), note({ id: 'n3', status: 'resolved', body: 'Done already', resolved_by: { type: 'admin_user', email: 'admin@a.test' } })] }));
    as({ role: 'EDITOR' }, <ReviewPanel item={item} fields={fields} />);
    const button = await screen.findByRole('button', { name: 'Review notes: 2 open, 1 open bugs' });
    expect(button.textContent).toContain('1 bug');
    fireEvent.click(button);
    expect(await screen.findByText('The price is wrong')).toBeTruthy();
    expect(within(screen.getByText('The price is wrong').closest('li')!).getByText('Price')).toBeTruthy();
    expect(screen.getByText('Whole item')).toBeTruthy();
    // Resolved notes are hidden until asked for
    expect(screen.queryByText('Done already')).toBeNull();
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'all' } });
    expect(screen.getByText('Done already')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter by type'), { target: { value: 'question' } });
    expect(screen.queryByText('The price is wrong')).toBeNull();
    expect(screen.getByText('Final headline?')).toBeTruthy();
    expect(calls[1]!.url).toBe(`${B}/`);
  });

  it('shows text as text', async () => {
    on('GET', /notes\/$/, () => json({ data: [note({ body: '<img src=x onerror=alert(1)> <b>bold</b>' })] }));
    as({ role: 'EDITOR' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    expect(await screen.findByText('<img src=x onerror=alert(1)> <b>bold</b>')).toBeTruthy();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('adds a note on a field, mentioning a member from the picker', async () => {
    on('GET', /notes\/$/, () => json({ data: [] }));
    on('GET', /mentionable/, () => json({ data: [{ email: 'admin@a.test', name: 'Ada Admin', role: 'ADMIN' }, { email: 'viewer@a.test', name: null, role: 'VIEWER' }, { email: 'Editor@A.test', name: 'Me Myself', role: 'EDITOR' }] }));
    on('POST', /notes\/$/, (c) => json({ data: note({ id: 'new', ...(c.body as object) }), mail: 'sent' }, 201));
    as({ role: 'VIEWER' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    expect(await screen.findByText('No notes yet.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('About'), { target: { value: 'fields.headline' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Shorter?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mention' }));
    fireEvent.click(await screen.findByLabelText(/Ada Admin/));
    // Oneself is not offered: nobody is mailed about their own note
    expect(screen.queryByLabelText(/Me Myself/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Mention (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy());
    expect(calls.find((c) => c.method === 'POST')).toEqual({ url: `${B}/`, method: 'POST', body: { type: 'suggestion', body: 'Shorter?', anchor: { field: 'fields.headline' }, mentions: ['admin@a.test'] } });
    expect(await screen.findByText('Shorter?')).toBeTruthy();
    expect((screen.getByLabelText('Note') as HTMLTextAreaElement).value).toBe('');
  });

  it('says when a mention could not be mailed, and shows the API\'s refusal', async () => {
    on('GET', /notes\/$/, () => json({ data: [] }));
    on('GET', /mentionable/, () => json({ data: [{ email: 'admin@a.test', name: null, role: 'ADMIN' }] }));
    let answer = () => json({ data: note({ id: 'new', body: 'x', mentions: ['admin@a.test'] }), mail: 'not_configured' }, 201);
    on('POST', /notes\/$/, () => answer());
    as({ role: 'EDITOR' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    fireEvent.change(await screen.findByLabelText('Note'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mention' }));
    fireEvent.click(await screen.findByLabelText(/admin@a\.test/));
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(await screen.findByText(/No email was sent: this installation has no email set up/)).toBeTruthy();
    answer = () => json({ status: 422, code: 'MENTION_NOT_A_MEMBER', message: 'Only members of this environment can be mentioned.' }, 422);
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'y' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Only members of this environment can be mentioned.');
    expect((screen.getByLabelText('Note') as HTMLTextAreaElement).value).toBe('y');
  });

  it('replies, resolves and reopens', async () => {
    on('GET', /notes\/$/, () => json({ data: [note()] }));
    on('POST', /n1\/replies\/$/, (c) => json({ data: note({ replies: [{ id: 'r1', body: (c.body as { body: string }).body, mentions: [], author: { type: 'admin_user', email: 'editor@a.test' }, created_at: '2026-12-19T11:00:00Z', edited_at: null }] }), reply_id: 'r1', mail: 'none' }, 201));
    on('POST', /n1\/resolve\/$/, () => json({ data: note({ status: 'resolved', resolved_by: { type: 'admin_user', email: 'editor@a.test' } }) }));
    on('POST', /n1\/reopen\/$/, () => json({ data: note() }));
    as({ role: 'EDITOR' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
    fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'On it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('On it')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    // Resolved: it leaves the open list, and takes no reply
    await waitFor(() => expect(screen.queryByText('The price is wrong')).toBeNull());
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'all' } });
    expect(screen.getByText('Resolved')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    expect(await screen.findByRole('button', { name: 'Reply' })).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST').map((c) => [c.url, c.body])).toEqual([[`${B}/n1/replies/`, { body: 'On it' }], [`${B}/n1/resolve/`, {}], [`${B}/n1/reopen/`, {}]]);
  });

  it('lets people edit only what they wrote', async () => {
    // Whose a note is goes by id, as the API decides it: same address with another id is not mine
    on('GET', /notes\/$/, () => json({ data: [note(), note({ id: 'n2', body: 'By someone else', author: { type: 'admin_user', id: 'u2', email: 'editor@a.test' } })] }));
    on('PATCH', /n1\/$/, (c) => json({ data: note({ body: (c.body as { body: string }).body, edited_at: '2026-12-19T12:00:00Z' }) }));
    as({ role: 'EDITOR' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    await screen.findByText('By someone else');
    const edits = screen.getAllByRole('button', { name: 'Edit' });
    expect(edits).toHaveLength(1);
    fireEvent.click(edits[0]!);
    fireEvent.change(screen.getByLabelText('Edit note'), { target: { value: 'The price is last year\'s' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The price is last year\'s')).toBeTruthy();
    expect(screen.getByText(/· edited/)).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({ url: `${B}/n1/`, method: 'PATCH', body: { body: 'The price is last year\'s' } });
  });

  it('an Admin deletes a reply; others have no such button', async () => {
    const withReply = () => json({ data: [note({ replies: [{ id: 'r1', body: 'A reply', mentions: [], author: { type: 'admin_user', id: 'u2', email: 'viewer@a.test' }, created_at: '2026-12-19T11:00:00Z', edited_at: null }] })] });
    on('GET', /notes\/$/, withReply);
    on('DELETE', /n1\/replies\/r1\/$/, () => json(null, 204));
    const first = as({ role: 'EDITOR' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    await screen.findByText('A reply');
    expect(screen.queryByRole('button', { name: 'Delete reply' })).toBeNull();
    first.unmount();
    as({ role: 'ADMIN' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete reply' }));
    await waitFor(() => expect(screen.queryByText('A reply')).toBeNull());
    expect(screen.getByText('The price is wrong')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual([`${B}/n1/replies/r1/`]);
  });

  it('says so when not everyone could be emailed', async () => {
    on('GET', /notes\/$/, () => json({ data: [] }));
    on('GET', /mentionable/, () => json({ data: [{ email: 'admin@a.test', name: null, role: 'ADMIN' }] }));
    on('POST', /notes\/$/, () => json({ data: note({ id: 'new', body: 'x', mentions: ['admin@a.test'] }), mail: 'limited' }, 201));
    as({ role: 'EDITOR' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    fireEvent.change(await screen.findByLabelText('Note'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mention' }));
    fireEvent.click(await screen.findByLabelText(/admin@a\.test/));
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(await screen.findByText(/Not everyone was emailed: the hourly limit/)).toBeTruthy();
  });

  it('a page without a type is looked up by the address the editor has for it', async () => {
    on('GET', /notes\/$/, () => json({ data: [note()] }));
    as({ role: 'EDITOR' }, <ReviewPanel item={{ type: 'page', pageType: '*', slug: 'about' }} fields={fields} />);
    await screen.findByRole('button', { name: /1 open/ });
    expect(calls[0]!.url).toBe('/api/cms/admin/content-items/?type=page&page_size=1&slug=about&page_type=*');
  });

  it('deletes only after a second click that says what goes', async () => {
    on('GET', /notes\/$/, () => json({ data: [note()] }));
    on('DELETE', /n1\/$/, () => json(null, 204));
    as({ role: 'ADMIN' }, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(screen.getByText(/Delete this note and its replies\? This cannot be undone\./)).toBeTruthy();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    await waitFor(() => expect(screen.queryByText('The price is wrong')).toBeNull());
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual([`${B}/n1/`]);
  });

  it.each([
    ['a Viewer', { role: 'VIEWER' }, { reply: true, resolve: false, remove: false, add: true }],
    ['an Editor', { role: 'EDITOR' }, { reply: true, resolve: true, remove: false, add: true }],
    ['an Admin', { role: 'ADMIN' }, { reply: true, resolve: true, remove: true, add: true }],
    ['the demo visitor', { role: 'VIEWER', isDemoVisitor: true }, { reply: false, resolve: false, remove: false, add: false }],
  ] as Array<[string, ViewerAccess, { reply: boolean; resolve: boolean; remove: boolean; add: boolean }]>)('%s sees the actions they have', async (_name, access, can) => {
    session.email = 'someone-else@a.test';
    session.id = 'u9';
    on('GET', /notes\/$/, () => json({ data: [note()] }));
    as(access, <ReviewPanel item={item} fields={fields} />);
    await openPanel();
    await screen.findByText('The price is wrong');
    const has = (name: string) => screen.queryByRole('button', { name }) !== null;
    expect({ reply: has('Reply'), resolve: has('Resolve'), remove: has('Delete'), add: has('Add note') }).toEqual(can);
    expect(has('Edit')).toBe(false);
    if (!can.add) expect(screen.getByText(/can read notes but not add them/)).toBeTruthy();
  });

  it('a link with ?note= opens the panel on that note, even a resolved one', async () => {
    window.history.replaceState(null, '', '/content/pages/landing/launch?note=n3');
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    on('GET', /notes\/$/, () => json({ data: [note(), note({ id: 'n3', status: 'resolved', body: 'The one from the mail' })] }));
    as({ role: 'VIEWER' }, <ReviewPanel item={item} fields={fields} />);
    const target = await screen.findByText('The one from the mail');
    const li = target.closest('li')!;
    expect(li.getAttribute('data-note-id')).toBe('n3');
    expect(li.className).toContain('ring-2');
    expect(scrolled).toHaveBeenCalledTimes(1);
    // Typing does not scroll again
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'x' } });
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(within(li).getByText('Resolved')).toBeTruthy();
  });

  it('does not open for a note id that is not on this item', async () => {
    window.history.replaceState(null, '', '/content/pages/landing/launch?note=elsewhere');
    on('GET', /notes\/$/, () => json({ data: [note()] }));
    as({ role: 'VIEWER' }, <ReviewPanel item={item} fields={fields} />);
    await screen.findByRole('button', { name: /1 open/ });
    expect(screen.queryByText('The price is wrong')).toBeNull();
  });

  it('asks to save first for an item that does not exist yet, and says when loading fails', async () => {
    on('GET', /content-items/, () => json({ data: [] }));
    const first = as({ role: 'EDITOR' }, <ReviewPanel item={{ type: 'post', slug: 'new' }} fields={[]} />);
    await openPanel();
    expect(await screen.findByText(/Save this item first/)).toBeTruthy();
    expect(calls.some((c) => c.url.includes('/notes'))).toBe(false);
    first.unmount();
    on('GET', /content-items/, () => json({ message: 'down' }, 500));
    as({ role: 'EDITOR' }, <ReviewPanel item={{ type: 'post', slug: 'other' }} fields={[]} />);
    await openPanel();
    expect(await screen.findByText('Could not load the notes.')).toBeTruthy();
  });
});
