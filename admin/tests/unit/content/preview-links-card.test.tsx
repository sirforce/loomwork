/** The Preview links card of the editors (spec 083, step 3) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PreviewLinksCard } from '@/components/content/preview-links-card';
import type { PreviewLink } from '@/lib/content-previews';

const DAY = 86_400_000;
let n = 0;
const link = (over: Partial<PreviewLink> = {}): PreviewLink => {
  n += 1;
  return {
    id: `pl${n}`, preview_url: `https://admin.example.test/preview/token-${n}`, address_withheld: false, opens: 'page', content: { type: 'page', id: 'pg1' }, access_type: 'public', allowed_emails: [],
    password_protected: false, expires_at: new Date(Date.now() + 6 * DAY + 3_600_000).toISOString(), expired: false, version_number: null, locale: null, title: null, message: null, view_count: 0, last_viewed_at: null,
    created_at: '2027-01-01T10:00:00.000Z', created_by: { type: 'admin_user', id: 'u1', email: 'ada@example.com' }, ...over,
  };
};

interface Options {
  links?: PreviewLink[];
  canEmail?: boolean;
  /** What the list's meta says links open (and so whether team links can be made) */
  opens?: 'page' | 'data';
  create?: (body: Record<string, unknown>) => Response;
  remove?: () => Response;
  detail?: object;
  list?: () => Response;
  versions?: object[];
  props?: Partial<Parameters<typeof PreviewLinksCard>[0]>;
}
function setup({ links = [], canEmail = true, opens = 'page', create, remove, detail, list, versions, props }: Options = {}) {
  let current = [...links];
  const calls: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x');
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ method, path: decodeURIComponent(url.pathname), ...(body && { body }) });
    if (url.pathname.endsWith('/admin/content-items/')) return Response.json({ data: [{ id: 'pg1' }] });
    if (url.pathname.endsWith('/versions/')) return Response.json({ data: versions ?? [{ version_number: 3, locale: 'en', created_at: '2027-01-01T09:00:00.000Z', live: false }, { version_number: 2, locale: 'en', created_at: '2026-12-30T09:00:00.000Z', live: true }], meta: { count: 2, current_page: 1, total_pages: 1 } });
    if (method === 'POST') {
      if (create) return create(body!);
      const made = link({ expires_at: new Date(Date.now() + Number(body!.expires_in_days ?? 7) * DAY - 1500).toISOString(), title: (body!.title as string) ?? null, access_type: body!.access_type as PreviewLink['access_type'], password_protected: !!body!.password, allowed_emails: (body!.allowed_emails as string[]) ?? [], people_count: ((body!.allowed_emails as string[]) ?? []).length, opens, version_number: (body!.version_number as number) ?? null, locale: (body!.locale as string) ?? null });
      current = [made, ...current];
      return Response.json({ data: made }, { status: 201 });
    }
    if (method === 'DELETE') {
      const res = remove?.() ?? new Response(null, { status: 204 });
      if (res.status === 204) current = current.filter((l) => !url.pathname.includes(`/preview/${l.id}/`));
      return res;
    }
    if (/\/preview\/pl\d+\/$/.test(url.pathname)) return Response.json({ data: detail ?? { ...current[0], views: [] } });
    return list?.() ?? Response.json({ data: current, meta: { count: current.length, can_email: canEmail, most: 50, opens, team_links: opens === 'page' } });
  }));
  render(<PreviewLinksCard item={{ type: 'page', pageType: 'landing', slug: 'launch' }} what="page" canMake environment={{ name: 'Development', type: 'DEVELOPMENT' }} fromName="Ada Lovelace" {...props} />);
  return { calls };
}
const said = () => screen.getByTestId('preview-links-said').textContent;
const loaded = () => waitFor(() => expect(screen.queryByText(/Loading the preview links/)).toBeNull());
const openNew = async () => {
  await loaded();
  fireEvent.click(screen.getByRole('button', { name: 'New preview link…' }));
  return screen.findByRole('dialog');
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  n = 0;
});

describe('the list', () => {
  it('says there are none, and what a preview link is', async () => {
    const { calls } = setup();
    await loaded();
    expect(screen.getByText(/No preview links\. A preview link shows this page's draft to someone without an account/)).toBeTruthy();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/cms/admin/content-items/', 'GET /api/cms/content/page/pg1/preview/']);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(said()).toBe('');
  });

  it('shows who may open each link, what it shows, when it expires, how often it was opened and who made it', async () => {
    setup({ links: [link({ title: 'For the board', password_protected: true, version_number: 4, locale: 'en', view_count: 3, last_viewed_at: '2027-01-02T08:00:00.000Z', responses: { approved: 0, changes_requested: 1, neutral: 0 } }), link({ access_type: 'email_allowlist', allowed_emails: ['a@b.test', 'c@d.test'] }), link({ access_type: 'login_required' })] });
    await loaded();
    const rows = screen.getAllByTestId('preview-link');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain('For the board');
    expect(rows[0]!.textContent).toContain('Anyone with the link and the password · Version 4');
    expect(rows[0]!.textContent).toContain('Expires in 6 days');
    expect(rows[0]!.textContent).toContain('Opened 3 times, last on');
    expect(rows[0]!.textContent).toContain('1 response: needs changes');
    expect(rows[0]!.textContent).toContain('Made by ada@example.com');
    expect(rows[0]!.querySelectorAll('time[datetime]').length).toBe(2);
    // The editor's own time, so no zone is named
    expect(rows[0]!.textContent).not.toMatch(/\((UTC|[A-Z][a-z]+\/[A-Za-z_]+)\)/);
    // A link without a title is named by its kind and the day it was made
    expect(rows[1]!.textContent).toContain('List link made 1 Jan');
    expect(rows[1]!.textContent).toContain('No responses yet');
    expect(rows[1]!.textContent).toContain('People on a list (2) · The newest draft');
    expect(rows[2]!.textContent).toContain('Team members');
    // Every button says which link it is for, and is tall enough for a finger
    const open = within(rows[0]!).getByRole('link', { name: /Open: For the board \(new tab\)/ });
    expect([open.getAttribute('href'), open.getAttribute('target'), open.getAttribute('rel')]).toEqual(['https://admin.example.test/preview/token-1', '_blank', 'noopener noreferrer']);
    for (const name of [/Copy link: For the board/, /Views and responses: For the board/, /Delete: For the board/]) expect(within(rows[0]!).getByRole('button', { name }).className).toContain('h-11');
  });

  it('keeps three in the card and the rest, with the expired ones, in a dialog', async () => {
    setup({ links: [link({ title: 'One' }), link({ title: 'Two' }), link({ title: 'Three' }), link({ title: 'Four' }), link({ title: 'Old', expired: true, expires_at: new Date(Date.now() - 2 * DAY).toISOString() })] });
    await loaded();
    expect(screen.getAllByTestId('preview-link').map((r) => r.dataset.link)).toEqual(['pl1', 'pl2', 'pl3']);
    const all = screen.getByRole('button', { name: 'Show all 4 links' });
    fireEvent.click(all);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByTestId('preview-link')).toHaveLength(4);
    expect(within(dialog).getByText('4 links work now; 1 expired.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show expired links (1)' }));
    const old = within(dialog).getAllByTestId('preview-link')[4]!;
    expect(old.textContent).toContain('Expired');
    expect(old.textContent).toContain('Expired 2 days ago');
    // An expired link cannot be copied or opened; it can be read and deleted
    expect(within(old).queryByRole('button', { name: /Copy link/ })).toBeNull();
    expect(within(old).queryByRole('link')).toBeNull();
    expect(within(old).getByRole('button', { name: /Delete: Old/ })).toBeTruthy();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(all));
  });

  it('offers only the expired ones when nothing else is hidden', async () => {
    setup({ links: [link({ title: 'Live' }), link({ title: 'Old', expired: true, expires_at: new Date(Date.now() - DAY).toISOString() })] });
    await loaded();
    expect(screen.getAllByTestId('preview-link')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Show expired links (1)' }));
    expect(within(await screen.findByRole('dialog')).getAllByTestId('preview-link')).toHaveLength(2);
  });

  it('says what went wrong when the list cannot be read, and tries again', async () => {
    let fail = true;
    setup({ list: () => (fail ? Response.json({ message: 'boom' }, { status: 500 }) : Response.json({ data: [], meta: { count: 0, can_email: true, most: 50 } })) });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not be loaded|boom/);
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText(/No preview links/)).toBeTruthy());
  });
});

describe('a Viewer and the demo visitor', () => {
  it('a Viewer sees the links without their addresses and cannot make or delete one', async () => {
    setup({ links: [link({ title: 'For the board', preview_url: null, address_withheld: true })], props: { canMake: false } });
    await loaded();
    const row = screen.getByTestId('preview-link');
    // Said once, above the list
    expect(screen.getAllByText('You can see these links, but not their addresses or who the reviewers are. Ask an Editor or an Admin.')).toHaveLength(1);
    expect(row.textContent).not.toContain('Ask an Editor');
    expect(within(row).queryByRole('button', { name: /Copy link/ })).toBeNull();
    expect(within(row).queryByRole('link')).toBeNull();
    expect(within(row).queryByRole('button', { name: /Delete/ })).toBeNull();
    expect(within(row).getByRole('button', { name: /Views and responses/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New preview link…' })).toBeNull();
    expect(document.body.innerHTML).not.toContain('/preview/token');
  });

  it('the demo visitor is told preview links are not part of the demo, and nothing is asked', async () => {
    const { calls } = setup({ props: { isDemoVisitor: true, canMake: false } });
    expect(screen.getByText('Preview links are not available in the demo.')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual([]);
  });
});

describe('copying', () => {
  it('copies the address and says so', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    setup({ links: [link({ title: 'For the board' })] });
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: /Copy link: For the board/ }));
    await waitFor(() => expect(said()).toBe('Copied the link “For the board”.'));
    expect(writeText).toHaveBeenCalledWith('https://admin.example.test/preview/token-1');
    // The button itself says so, for a moment
    const button = screen.getByRole('button', { name: 'Copied: For the board' });
    expect(button.textContent).toBe('Copied');
    await waitFor(() => expect(screen.getByRole('button', { name: /Copy link: For the board/ })).toBeTruthy(), { timeout: 3000 });
  });

  it('without a clipboard, shows the address selected to copy by hand', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    setup({ links: [link({ title: 'For the board' })] });
    await loaded();
    const button = screen.getByRole('button', { name: /Copy link: For the board/ });
    button.focus();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Copy the link' });
    const field = within(dialog).getByLabelText('Link') as HTMLInputElement;
    expect([field.value, field.readOnly]).toEqual(['https://admin.example.test/preview/token-1', true]);
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toContain('Your browser did not allow copying. The link is selected'));
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(document.activeElement).toBe(button));
  });
});

describe('a new link', () => {
  it('makes a link anyone can open, for seven days, showing the newest draft', async () => {
    const { calls } = setup();
    const dialog = await openNew();
    expect((within(dialog).getByLabelText(/Anyone with the link/) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByLabelText('Expires in') as HTMLSelectElement).value).toBe('7');
    expect((within(dialog).getByLabelText(/The newest draft/) as HTMLInputElement).checked).toBe(true);
    expect(within(dialog).getByTestId('hand-out').textContent).toMatch(/^Anyone who has this link can read this page's draft and whatever is saved to it later until .*, including content that is for members only\.$/);
    expect(within(dialog).getByText("A link that shows this page's draft to a client, a reviewer or your team. Nothing on the site changes.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Title for the reviewer (optional)'), { target: { value: 'For the board' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    await within(dialog).findByText('Preview link made');
    // Who it is from goes with it: the signed-in person's name
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ access_type: 'public', expires_in_days: 7, title: 'For the board', from_name: 'Ada Lovelace' });
    // Said aloud once: the form was replaced, the dialog's title is not read again
    expect(within(dialog).getAllByRole('status').some((r) => r.textContent === 'Preview link made. The link is selected.')).toBe(true);
    expect(within(dialog).getByText(/expires in 7 days/)).toBeTruthy();
    expect(within(dialog).getByText('Whoever has this link can open the preview. Send it only to the people it is for.')).toBeTruthy();
    const field = within(dialog).getByLabelText('Link') as HTMLInputElement;
    expect(field.value).toBe('https://admin.example.test/preview/token-1');
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(within(dialog).queryByText(/The password is not shown again/)).toBeNull();
    await waitFor(() => expect(said()).toBe('Made the link “For the board”.'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New preview link…' })));
    expect(screen.getAllByTestId('preview-link')).toHaveLength(1);
  });

  it('a password: checked, shown only while typing, and said never to be shown again', async () => {
    const { calls } = setup();
    const dialog = await openNew();
    const password = within(dialog).getByLabelText('Password (optional)') as HTMLInputElement;
    // Not the password of the person at the keyboard: a password manager is told to leave it alone
    expect([password.type, password.autocomplete]).toEqual(['password', 'off']);
    fireEvent.change(password, { target: { value: 'short' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    expect(within(dialog).getByText(/Use at least 8 characters/)).toBeTruthy();
    expect(document.activeElement).toBe(password);
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    // Typing in the field takes its error away
    fireEvent.change(password, { target: { value: 'shorter' } });
    expect(within(dialog).queryByText(/Use at least 8 characters/)).toBeNull();
    expect(password.getAttribute('aria-invalid')).toBeNull();

    // One can be made, and is then shown, to be noted
    fireEvent.click(within(dialog).getByRole('button', { name: 'Generate' }));
    expect(password.type).toBe('text');
    expect(password.value).toMatch(/^([a-z2-9]{4}-){4}[a-z2-9]{4}$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hide password' }));
    expect(password.type).toBe('password');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show password' }));
    fireEvent.change(password, { target: { value: 'correct horse battery' } });
    expect(within(dialog).getByTestId('hand-out').textContent).toContain('Anyone who has this link and the password can read');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    await within(dialog).findByText('Preview link made');
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ password: 'correct horse battery' });
    expect(within(dialog).getByText(/The password is not shown again\./)).toBeTruthy();
    // It is nowhere on the screen any more
    expect(document.body.innerHTML).not.toContain('correct horse battery');
  });

  it('a list of people: each an address, at most fifty, and the sentence counts them', async () => {
    const { calls } = setup();
    const dialog = await openNew();
    fireEvent.click(within(dialog).getByLabelText(/People on a list/));
    const people = within(dialog).getByLabelText('People') as HTMLTextAreaElement;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    expect(within(dialog).getByText(/Enter at least one email address\./)).toBeTruthy();
    expect(document.activeElement).toBe(people);
    fireEvent.change(people, { target: { value: 'Ada@Example.com, nope' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    expect(within(dialog).getByText(/Not an email address: nope/)).toBeTruthy();
    fireEvent.change(people, { target: { value: 'Ada@Example.com\nbob@example.com' } });
    expect(within(dialog).queryByText(/Not an email address/)).toBeNull();
    expect(within(dialog).getByText('You send them the link. Each person then proves their email address with a code we email them.')).toBeTruthy();
    expect(within(dialog).getByTestId('hand-out').textContent).toMatch(/^The 2 people on the list can read .* Each proves their address with a code sent by email\.$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    await within(dialog).findByText('Preview link made');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ access_type: 'email_allowlist', expires_in_days: 7, allowed_emails: ['ada@example.com', 'bob@example.com'], from_name: 'Ada Lovelace' });
    // Nobody was emailed: the Editor sends the link
    expect(within(dialog).getByText('Nobody has been emailed. Send this link to the 2 people on the list yourself. Each of them is asked for their email address and gets a code there.')).toBeTruthy();
  });

  it('a list is off, with the reason, where the environment cannot send email', async () => {
    setup({ canEmail: false });
    const dialog = await openNew();
    const choice = within(dialog).getByLabelText(/People on a list/) as HTMLInputElement;
    expect(choice.disabled).toBe(true);
    expect(within(dialog).getByText(/Not available: This environment cannot send email/)).toBeTruthy();
  });

  it('team members: no password asked, and the sentence says they sign in', async () => {
    const { calls } = setup();
    const dialog = await openNew();
    fireEvent.change(within(dialog).getByLabelText('Password (optional)'), { target: { value: 'correct horse battery' } });
    fireEvent.click(within(dialog).getByLabelText(/Team members/));
    expect(within(dialog).queryByLabelText('Password (optional)')).toBeNull();
    expect(within(dialog).getByTestId('hand-out').textContent).toMatch(/^Team members of this environment who have this link can read .* after signing in\.$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    await within(dialog).findByText('Preview link made');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ access_type: 'login_required', expires_in_days: 7, from_name: 'Ada Lovelace' });
    expect(within(dialog).getByText('Send this link to your team members. They sign in to open it.')).toBeTruthy();
  });

  it('team members is off where links open as data: known before the first link exists, and said once above the list', async () => {
    setup({ opens: 'data' });
    const first = await openNew();
    expect((within(first).getByLabelText(/Team members/) as HTMLInputElement).disabled).toBe(true);
    expect(within(first).getByText(/Not available: Needs the Admin UI's preview page/)).toBeTruthy();
    cleanup();

    setup({ opens: 'data', links: [link({ title: 'Data link', opens: 'data', preview_url: 'https://api.example.test/preview/token-1' }), link({ title: 'Another', opens: 'data' })] });
    await loaded();
    expect(screen.getAllByText(/opens the draft as data \(JSON\), not as a page/)).toHaveLength(1);
    expect(screen.getAllByTestId('preview-link')[0]!.textContent).not.toContain('JSON');
  });

  it('one version: chosen from the item\'s versions, sent with its language; other expiry', async () => {
    const { calls } = setup();
    const dialog = await openNew();
    await waitFor(() => expect((within(dialog).getByLabelText(/One version/) as HTMLInputElement).disabled).toBe(false));
    fireEvent.click(within(dialog).getByLabelText(/One version/));
    const version = within(dialog).getByLabelText('Version') as HTMLSelectElement;
    expect(within(dialog).getByText('The newest twenty versions can be chosen here.')).toBeTruthy();
    // One version stays as it is: the sentence no longer promises what is saved later
    expect(within(dialog).getByTestId('hand-out').textContent).toMatch(/^Anyone who has this link can read this page's draft until /);
    expect([...version.options].map((o) => o.textContent)).toEqual([expect.stringMatching(/^Version 3, saved /), expect.stringMatching(/^Version 2, saved .* \(on the site now\)$/)]);
    fireEvent.change(version, { target: { value: '2' } });
    fireEvent.change(within(dialog).getByLabelText('Expires in'), { target: { value: '30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    await within(dialog).findByText('Preview link made');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ access_type: 'public', expires_in_days: 30, version_number: 2, locale: 'en', from_name: 'Ada Lovelace' });
  });

  it('names the environment outside Development', async () => {
    setup({ props: { environment: { name: 'Production', type: 'PRODUCTION' } } });
    const dialog = await openNew();
    expect(within(dialog).getByTestId('hand-out').textContent).toContain("this page's draft and whatever is saved to it later in Production until");
  });

  it('says in words why the API refused, and keeps what was typed', async () => {
    setup({ create: () => Response.json({ status: 400, message: 'An item can have at most 50 preview links at a time. Delete some first.' }, { status: 400 }) });
    const dialog = await openNew();
    fireEvent.change(within(dialog).getByLabelText('Title for the reviewer (optional)'), { target: { value: 'Keep me' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make link' }));
    await waitFor(() => expect(within(dialog).getAllByRole('status').some((s) => s.textContent?.includes('at most 50 preview links'))).toBe(true));
    expect((within(dialog).getByLabelText('Title for the reviewer (optional)') as HTMLInputElement).value).toBe('Keep me');
  });

  it('bounds the title and the message as the API does', async () => {
    setup();
    const dialog = await openNew();
    expect((within(dialog).getByLabelText('Title for the reviewer (optional)') as HTMLInputElement).maxLength).toBe(200);
    expect((within(dialog).getByLabelText('Message for the reviewer (optional)') as HTMLTextAreaElement).maxLength).toBe(1000);
    expect((within(dialog).getByLabelText('Password (optional)') as HTMLInputElement).maxLength).toBe(72);
  });
});

describe('views and deleting', () => {
  it('lists who opened a link, when, and what they answered: each row a view or a response, as the count says', async () => {
    const first = link({ title: 'For the board', view_count: 4 });
    setup({ links: [first], detail: { ...first, reviewers_hidden: false, views: [
      { viewer_email: 'r@partner.test', viewed_at: '2027-01-02T08:00:00.000Z', feedback: 'changes_requested', feedback_comment: 'Shorter <b>headline</b>' },
      { viewer_email: null, viewer: { type: 'admin_user', id: 'u', email: 'ada@example.com' }, viewed_at: '2027-01-02T07:00:00.000Z', feedback: 'approved', feedback_comment: null },
      { viewer_email: null, viewer_name: 'Sam from Legal', viewed_at: '2027-01-02T06:30:00.000Z', feedback: 'neutral', feedback_comment: 'Fine by me' },
      { viewer_email: null, viewed_at: '2027-01-02T06:00:00.000Z', feedback: null, feedback_comment: null },
    ] } });
    await loaded();
    const button = screen.getByRole('button', { name: /Views and responses: For the board/ });
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: /Views and responses of “For the board”/ });
    await within(dialog).findByText('Opened 4 times. 3 responses.');
    const items = within(within(dialog).getByRole('list', { name: 'Views and responses' })).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringMatching(/^Response: Needs changes · r@partner\.test/),
      expect.stringMatching(/^Response: Looks good · ada@example\.com \(team member\)/),
      expect.stringMatching(/^Response: Just a comment · Sam from Legal \(name given, not checked\)/),
      expect.stringMatching(/^Opened · Someone with the link/),
    ]);
    expect(items[0]!.textContent).toContain('Shorter <b>headline</b>');
    expect(items[0]!.querySelector('b')).toBeNull();
    expect(items[0]!.querySelector('time[datetime="2027-01-02T08:00:00.000Z"]')).toBeTruthy();
    // Not a list of people: nothing says who "may open it"
    expect(within(dialog).queryByText('People who may open it')).toBeNull();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('for a list: each person, and whether they have opened it', async () => {
    const first = link({ title: 'For the partner', access_type: 'email_allowlist', allowed_emails: ['r@partner.test', 'second@partner.test'], people_count: 2, view_count: 1 });
    setup({ links: [first], detail: { ...first, reviewers_hidden: false, views: [{ viewer_email: 'r@partner.test', viewed_at: '2027-01-02T08:00:00.000Z', feedback: null, feedback_comment: null }] } });
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: /Views and responses/ }));
    const dialog = await screen.findByRole('dialog');
    const people = within(await within(dialog).findByRole('list', { name: 'People who may open it' })).getAllByRole('listitem');
    expect(people.map((p) => p.textContent)).toEqual(['r@partner.testopened', 'second@partner.testnot opened yet']);
  });

  it('a Viewer sees when and what verdict, and is told that who and what they wrote is for Editors', async () => {
    const first = link({ title: 'For the partner', access_type: 'email_allowlist', allowed_emails: [], people_count: 2, preview_url: null, address_withheld: true, view_count: 2 });
    setup({ links: [first], props: { canMake: false }, detail: { ...first, reviewers_hidden: true, views: [
      { viewer_email: null, viewed_at: '2027-01-02T08:00:00.000Z', feedback: 'approved', feedback_comment: null },
      { viewer_email: null, viewed_at: '2027-01-02T07:00:00.000Z', feedback: null, feedback_comment: null },
    ] } });
    await loaded();
    expect(screen.getByTestId('preview-link').textContent).toContain('People on a list (2)');
    fireEvent.click(screen.getByRole('button', { name: /Views and responses/ }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Who the reviewers are and what they wrote is shown to Editors and above.');
    expect(within(dialog).queryByText('People who may open it')).toBeNull();
    expect(within(within(dialog).getByRole('list', { name: 'Views and responses' })).getAllByRole('listitem').map((i) => i.textContent)).toEqual([expect.stringMatching(/^Response: Looks good[A-Z]/), expect.stringMatching(/^Opened[A-Z]/)]);
    expect(dialog.textContent).not.toContain('Someone with the link');
  });

  it('says so when a link was never opened', async () => {
    setup({ links: [link()] });
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: /Views and responses/ }));
    await within(await screen.findByRole('dialog')).findByText('Not opened yet. No responses yet.');
  });

  it('what is copied or deleted from the list of all links is said in that list', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    setup({ links: [link({ title: 'One' }), link({ title: 'Two' }), link({ title: 'Three' }), link({ title: 'Four' })] });
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 4 links' }));
    const dialog = await screen.findByRole('dialog', { name: 'Preview links of this page' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Copy link: Four/ }));
    await waitFor(() => expect(within(dialog).getByTestId('all-links-said').textContent).toBe('Copied the link “Four”.'));
    expect(within(dialog).getByRole('button', { name: 'Copied: Four' }).textContent).toBe('Copied');
    fireEvent.click(within(dialog).getByRole('button', { name: /Delete: Four/ }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Delete “Four”?' })).getByRole('button', { name: 'Delete link' }));
    await waitFor(() => expect(within(dialog).getByTestId('all-links-said').textContent).toBe('Deleted the link “Four”. It no longer opens.'));
    expect(within(dialog).getAllByTestId('preview-link')).toHaveLength(3);
  });

  it('asks before deleting, says what deleting does, and says it is done', async () => {
    const { calls } = setup({ links: [link({ title: 'For the board' }), link({ title: 'Other' })] });
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: /Delete: For the board/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete “For the board”?' });
    expect(within(dialog).getByText(/Whoever has this link can no longer open it\./)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep the link' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Delete: For the board/ }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete link' }));
    await waitFor(() => expect(said()).toBe('Deleted the link “For the board”. It no longer opens.'));
    expect(calls.find((c) => c.method === 'DELETE')!.path).toBe('/api/cms/preview/pl1/');
    expect(screen.getAllByTestId('preview-link')).toHaveLength(1);
    // The row is gone: the keyboard goes to the card's own button
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New preview link…' })));
  });

  it('keeps the question open and says why when deleting is refused', async () => {
    setup({ links: [link({ title: 'For the board' })], remove: () => Response.json({ status: 403, message: 'Editor role or higher is required' }, { status: 403 }) });
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: /Delete: For the board/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete link' }));
    await waitFor(() => expect(within(dialog).getByRole('status').textContent).toContain('You do not have permission to make preview links here. Ask an Editor or an Admin.'));
    expect(screen.getAllByTestId('preview-link')).toHaveLength(1);
  });
});
