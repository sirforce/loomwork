/** The public preview page in each of its states (spec 083, step 3) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const state = vi.hoisted(() => ({ opened: null as unknown, member: null as unknown, memberCalls: 0, opens: 0, proofSeen: null as unknown, cookie: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '192.0.2.7' }),
  cookies: async () => ({ get: (name: string) => (name === 'lw-preview' && state.cookie ? { value: state.cookie } : undefined) }),
}));
vi.mock('@/lib/preview-page/api', async (original) => ({
  ...(await original<typeof import('../../../src/lib/preview-page/api')>()),
  openPreview: async (_token: string, proof: unknown) => {
    state.proofSeen = proof;
    state.opens += 1;
    return state.opened;
  },
}));
vi.mock('@/lib/preview-page/member', () => ({
  openForMember: async () => {
    state.memberCalls += 1;
    return state.member;
  },
}));

import PreviewPage, { generateMetadata } from '../../../src/app/preview/[token]/page';
import { EmailCodeForm, FeedbackForm, PasswordForm, RetryAt, SignOutAndReturn } from '../../../src/components/preview-page/forms';
import { proofCookie } from '../../../src/lib/preview-page/seal';

let n = 0;
/** A token of its own for every page shown: the page reads a link once per request, by its token */
const fresh = () => `${'T'.repeat(38)}${String((n += 1)).padStart(5, '0')}`;
const content = (over: object = {}) => ({
  content_type: 'page', version_number: 4, locale: 'fr', title: 'Lancement de printemps', status: 'draft', last_modified: '2027-01-05T10:00:00.000Z',
  fields: { headline: 'Hello <b>world</b>', body: '<h2>Terms</h2><p>Read <a href="https://tracker.example/x">this</a></p><script>alert(1)</script>', hero: 'https://tracker.example/who.png', logo: { url: 'https://media.example.test/f/logo.png', alt: 'The company mark' }, stops: [{ name: 'Summit' }], notes: '' },
  preview: { title: 'For the board', message: 'Comments by Friday\n<img src=x onerror=alert(1)>', from: 'Ada Lovelace', expires_at: '2027-01-12T10:00:00.000Z', pinned: true },
  model: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }, { key: 'body', name: 'Body', type: 'wysiwyg' }, { key: 'hero', name: 'Hero', type: 'media' }, { key: 'logo', name: 'Logo', type: 'media' }, { key: 'stops', name: 'Stops', type: 'repeater', fields: [{ key: 'name', name: 'Name', type: 'short_text' }] }, { key: 'notes', name: 'Notes', type: 'long_text' }], components: {} },
  ...over,
});
const show = async (token = fresh()) => ({ token, ...render(await PreviewPage({ params: Promise.resolve({ token }) })) });
const titleOf = async (token = fresh()) => (await generateMetadata({ params: Promise.resolve({ token }) })).title;

beforeEach(() => {
  Object.assign(state, { opened: { ok: true, content: content() }, member: null, memberCalls: 0, opens: 0, proofSeen: null, cookie: undefined });
  vi.stubEnv('BETTER_AUTH_SECRET', 'a-secret-for-tests-0123456789abcdef');
  vi.stubEnv('AZURE_STORAGE_PUBLIC_URL', 'https://media.example.test/f');
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the page', () => {
  it('has a title for each state, never with the link in it, and asks not to be indexed or referred from', async () => {
    const token = fresh();
    const meta = await generateMetadata({ params: Promise.resolve({ token }) });
    expect(meta.title).toEqual({ absolute: 'Lancement de printemps · Preview' });
    expect(meta.robots).toMatchObject({ index: false, follow: false });
    expect(meta.referrer).toBe('no-referrer');
    expect(JSON.stringify(meta)).not.toContain(token);
    for (const [opened, title] of [
      [{ ok: false, kind: 'needs', needs: 'password' }, 'Password needed · Preview'],
      [{ ok: false, kind: 'needs', needs: 'email_verification' }, 'For invited people · Preview'],
      [{ ok: false, kind: 'expired' }, 'Link expired · Preview'],
      [{ ok: false, kind: 'gone' }, 'Link does not work · Preview'],
      [{ ok: false, kind: 'limited', retryAfter: 60 }, 'Too many attempts · Preview'],
      [{ ok: false, kind: 'unavailable' }, 'Not available right now · Preview'],
    ] as const) {
      state.opened = opened;
      expect(await titleOf()).toEqual({ absolute: title });
    }
    state.opened = { ok: false, kind: 'needs', needs: 'login' };
    state.member = { ok: false, why: 'signed-out' };
    expect(await titleOf()).toEqual({ absolute: 'Sign in · Preview' });
  });

  it('says it is a preview, names the item, the version, and who it is from', async () => {
    const { container } = await show();
    expect(screen.getByText('This is a preview of a draft. It is not what is on the site.')).toBeTruthy();
    const h1 = screen.getByRole('heading', { level: 1 });
    expect([h1.textContent, h1.getAttribute('lang')]).toEqual(['Lancement de printemps', 'fr']);
    expect(screen.getByText('For the board')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Message from Ada Lovelace' })).toBeTruthy();
    expect(screen.getByText('A page that is not on the site yet.')).toBeTruthy();
    expect(screen.getByText(/Version 4\. It stays as it is/)).toBeTruthy();
    expect(screen.getByText('French (fr)')).toBeTruthy();
    expect(container.querySelector('time[datetime="2027-01-12T10:00:00.000Z"]')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Headline' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your response' })).toBeTruthy();
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(container.querySelector('main')).toBeTruthy();
    // The explanation comes before the fields, not after them
    const heading = screen.getByRole('heading', { name: 'Content' });
    expect(heading.parentElement!.textContent).toContain('The fields of this page, shown as plain text. On the site it has its own design; pictures and links are named here, not shown.');
    // The content is in the item's language; the labels of its fields are not
    expect(container.querySelector('[lang="fr"] h3')!.getAttribute('lang')).toBe('en');
  });

  it('says what is on the site when the item is, for a pinned version and for the newest draft', async () => {
    state.opened = { ok: true, content: content({ status: 'published' }) };
    await show();
    expect(screen.getByText('A page that is on the site. You see version 4, which may not be the one on the site.')).toBeTruthy();
    cleanup();
    state.opened = { ok: true, content: content({ status: 'published', preview: { title: null, message: null, from: null, expires_at: null, pinned: false } }) };
    await show();
    expect(screen.getByText('A page that is on the site. You see its newest draft, which may differ from what is on the site.')).toBeTruthy();
    expect(screen.getByText(/The newest draft: version 4 at the moment/)).toBeTruthy();
    expect(screen.queryByText(/Message from/)).toBeNull();
    expect(screen.queryByText(/shared this with you/)).toBeNull();
    expect(screen.queryByText('Link works until')).toBeNull();
  });

  it('names who shared it when there is no message, and says "the sender" when there is no name', async () => {
    state.opened = { ok: true, content: content({ preview: { title: null, message: null, from: 'Ada Lovelace', expires_at: null, pinned: false } }) };
    await show();
    expect(screen.getByText('Ada Lovelace shared this with you.')).toBeTruthy();
    cleanup();
    state.opened = { ok: true, content: content({ preview: { title: null, message: 'Have a look', from: null, expires_at: null, pinned: false } }) };
    await show();
    expect(screen.getByRole('heading', { name: 'Message from the sender' })).toBeTruthy();
  });

  it('puts stored words on the page as text: no markup, no links, no scripts, no picture from another host', async () => {
    const { container, token } = await show();
    expect(container.querySelectorAll('script, iframe, b, a, form[action]')).toHaveLength(0);
    expect(container.innerHTML).not.toContain('onerror=alert(1)>');
    expect(screen.getByText(/Comments by Friday/).textContent).toContain('<img src=x onerror=alert(1)>');
    expect(screen.getByText('Hello <b>world</b>')).toBeTruthy();
    // Where a link leads is said, and is not a link; a heading in the text keeps its weight
    expect(screen.getByText('Read this (→ tracker.example/x)')).toBeTruthy();
    expect(screen.getByText('Terms').tagName).toBe('STRONG');
    expect(container.textContent).not.toContain('alert(1)Read');
    const pictures = [...container.querySelectorAll('img')].map((img) => [img.getAttribute('src'), img.getAttribute('referrerpolicy')]);
    expect(pictures).toEqual([['https://media.example.test/f/logo.png', 'no-referrer']]);
    // A picture that is shown is captioned with what it is; one that is not shown says so
    expect(screen.getByText('The company mark')).toBeTruthy();
    expect(screen.getByText('who.png (picture, not shown in this preview)')).toBeTruthy();
    expect(container.innerHTML).not.toContain('https://tracker.example');
    // Rows are a list under their heading
    const row = screen.getByText('Stop 1: Summit');
    expect(row.tagName).toBe('STRONG');
    expect(within(row.closest('li')!).getByText('Summit')).toBeTruthy();
    // What holds nothing is named once, at the end
    expect(screen.getByText('Empty field: Notes.')).toBeTruthy();
    // The link's secret is in the address only
    expect(container.textContent).not.toContain(token);
  });

  it('reads the link once for the page and its title', async () => {
    const token = fresh();
    await generateMetadata({ params: Promise.resolve({ token }) });
    await show(token);
    // (React shares one read per request on the server; outside a request each call reads: at most these two)
    expect(state.opens).toBeLessThanOrEqual(2);
  });

  it('reads what the reviewer has shown from this link\'s sealed cookie, and from no session', async () => {
    const token = fresh();
    state.cookie = proofCookie(token, { password: 'correct horse battery', response: 'cmabcdefghij0123456789xyz' })!.value;
    await show(token);
    expect(state.proofSeen).toEqual({ password: 'correct horse battery' });
    expect(state.memberCalls).toBe(0);
    // They responded from this browser before: the form says that sending again replaces it
    expect(screen.getByText('You have responded from this browser. Sending again replaces that response.')).toBeTruthy();
    expect(screen.getByLabelText('Your name (optional)')).toBeTruthy();
  });

  it('a reviewer known by their address is not asked for a name', async () => {
    const token = fresh();
    state.cookie = proofCookie(token, { pass: 'v1.p' })!.value;
    await show(token);
    expect(screen.queryByLabelText('Your name (optional)')).toBeNull();
    expect(screen.getByText('Your response is sent with your email address.')).toBeTruthy();
  });

  it.each([
    [{ kind: 'gone' }, 'This preview link does not work', false],
    [{ kind: 'expired' }, 'This preview link has expired', false],
    [{ kind: 'limited', retryAfter: 840 }, 'Too many attempts', true],
    [{ kind: 'unavailable' }, 'The preview cannot be shown right now', true],
  ])('has its own words when the link is closed, with only the badge above them: %j', async (refusal, heading, retry) => {
    state.opened = { ok: false, ...refusal };
    const { container, token } = await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(heading);
    expect(container.querySelector('form')).toBeNull();
    expect(state.memberCalls).toBe(0);
    expect(screen.getByText('Preview')).toBeTruthy();
    expect(screen.queryByText(/This is a preview of a draft/)).toBeNull();
    // Where trying again can help there is a way to: the same address, nothing else
    const again = screen.queryByRole('link', { name: 'Try again' });
    expect(!!again).toBe(retry);
    if (again) expect(again.getAttribute('href')).toBe(`/preview/${token}`);
    expect(screen.queryByText(/Ada|Lancement/)).toBeNull();
  });

  it('says until when on the reader\'s own clock when locked', async () => {
    const since = new Date(2027, 0, 5, 15, 31, 0).getTime();
    render(<p><RetryAt seconds={840} since={since} /></p>);
    expect(screen.getByText(`Try again after ${new Date(since + 840_000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.`)).toBeTruthy();
    cleanup();
    render(<p><RetryAt seconds={null} since={since} /></p>);
    expect(screen.getByText('Try again in a few minutes.')).toBeTruthy();
  });

  it('answers an address that cannot be a link without asking anyone', async () => {
    await show('short');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('This preview link does not work');
    expect(state.proofSeen).toBeNull();
    expect(screen.queryByRole('link', { name: 'Try again' })).toBeNull();
  });

  it('at a gate: says only that someone sent a link, asks for the password or the address, and has the keyboard in the field', async () => {
    state.opened = { ok: false, kind: 'needs', needs: 'password' };
    const first = await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('This preview needs a password');
    expect(screen.getByText('You were sent this link by someone who wants you to look at a draft. If you did not expect it, close this page.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Password')));
    expect(first.container.textContent).not.toMatch(/Lancement|Ada|For the board/);
    cleanup();
    state.opened = { ok: false, kind: 'needs', needs: 'email_verification' };
    const second = await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('This preview is for invited people');
    expect(screen.getByText('Enter the email address the link was sent to. We email a six-digit code to it, to check that it is you.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Your email address')));
    expect(second.container.textContent).not.toMatch(/Lancement|Ada|For the board/);
  });

  it('for a team link: a sign-in prompt, and the item only for a member', async () => {
    state.opened = { ok: false, kind: 'needs', needs: 'login' };
    state.member = { ok: false, why: 'signed-out' };
    const signedOut = await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sign in to open this preview');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(`/preview/${signedOut.token}/sign-in`);
    expect(signedOut.container.textContent).not.toContain('Lancement');
    cleanup();

    state.member = { ok: false, why: 'not-a-member' };
    const stranger = await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('This preview is not for your account');
    expect(screen.getByRole('button', { name: 'Sign out and use another account' })).toBeTruthy();
    expect(stranger.container.textContent).not.toContain('Lancement');
    cleanup();

    state.member = { ok: false, why: 'finish-sign-in' };
    await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Finish signing in first');
    cleanup();

    state.member = { ok: false, why: 'expired' };
    await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('This preview link has expired');
    cleanup();

    state.member = { ok: true, content: content() };
    await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Lancement de printemps');
    expect(screen.getByText('Your response is sent with your name.')).toBeTruthy();
    expect(screen.queryByLabelText('Your name (optional)')).toBeNull();
    expect(state.memberCalls).toBe(5);
  });
});

describe('the forms', () => {
  const TOKEN = 'T'.repeat(43);
  const answers = (...replies: Array<[number, object]>) => {
    const calls: Array<{ url: string; body: Record<string, unknown>; init: RequestInit }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init.body)), init });
      const [status, body] = replies[Math.min(calls.length - 1, replies.length - 1)]!;
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }));
    return calls;
  };
  const reload = () => {
    const fn = vi.fn();
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload: fn, assign });
    return Object.assign(fn, { assign });
  };

  it('password: says what is wrong in words, in a status region that is always there, and keeps focus in the field', async () => {
    const calls = answers([401, { ok: false, problem: 'wrong' }], [429, { ok: false, problem: 'limited', retry_after: 840 }], [200, { ok: true }]);
    const reloaded = reload();
    render(<PasswordForm action={`/preview/${TOKEN}`} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Open the preview' }));
    expect(status.textContent).toContain('Enter the password.');
    expect(calls).toHaveLength(0);

    const field = screen.getByLabelText('Password') as HTMLInputElement;
    expect(field.type).toBe('password');
    fireEvent.change(field, { target: { value: 'wrong horse' } });
    // The error goes when the field changes
    expect(status.textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Open the preview' }));
    await waitFor(() => expect(status.textContent).toContain('That password is not right. Check it and try again.'));
    expect(calls[0]).toMatchObject({ url: `/preview/${TOKEN}/unlock`, body: { password: 'wrong horse' } });
    expect(new Headers(calls[0]!.init.headers).get('content-type')).toBe('application/json');
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('aria-invalid')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Open the preview' }));
    // A lock says when it ends, as a time on the reader's clock
    await waitFor(() => expect(status.textContent).toMatch(/Too many wrong passwords\. Try again after \d{1,2}[:.]\d{2}/));

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Open the preview' }));
    await waitFor(() => expect(reloaded).toHaveBeenCalled());
    // Nothing typed went into an address or the browser's storage
    expect(window.location.href).not.toContain('wrong');
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });

  it('code: asks for one, says the same whoever asks, then checks it', async () => {
    const calls = answers([200, { ok: true }], [400, { ok: false, problem: 'wrong' }], [200, { ok: true }], [200, { ok: true }]);
    const reloaded = reload();
    render(<EmailCodeForm action={`/preview/${TOKEN}`} />);
    const email = screen.getByLabelText('Your email address') as HTMLInputElement;
    fireEvent.click(screen.getByRole('button', { name: 'Send me a code' }));
    expect(screen.getByRole('status').textContent).toContain('Enter your email address');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    // The status line is between the field and the button
    const status = screen.getByRole('status');
    expect(email.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(status.compareDocumentPosition(screen.getByRole('button', { name: 'Send me a code' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([email.type, email.autocomplete]).toEqual(['email', 'email']);
    fireEvent.change(email, { target: { value: 'reviewer@partner.test' } });
    expect(email.getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Send me a code' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('If this address may open the preview, a code is on its way. It works once, for 10 minutes.'));
    expect(screen.getByText(/No email after a few minutes\? Check your spam folder, or ask the person who sent you the link whether this is the address they used\./)).toBeTruthy();
    const code = screen.getByLabelText('Code from the email') as HTMLInputElement;
    expect([code.inputMode, code.autocomplete]).toEqual(['numeric', 'one-time-code']);
    await waitFor(() => expect(document.activeElement).toBe(code));
    // The address is fixed now, and looks it
    expect(email.readOnly).toBe(true);
    expect(email.className).toContain('bg-muted');

    fireEvent.click(screen.getByRole('button', { name: 'Open the preview' }));
    expect(screen.getByRole('status').textContent).toContain('Enter the six digits');
    // A pasted code comes with whatever was around it
    fireEvent.change(code, { target: { value: ' 000-000. ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open the preview' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('That code did not work. It may be mistyped, already used, or older than 10 minutes. Press “Send a new code” and use the newest email.'));
    expect(calls[1]).toMatchObject({ url: `/preview/${TOKEN}/verify`, body: { email: 'reviewer@partner.test', code: '000000' } });

    fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => expect(calls).toHaveLength(3));
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open the preview' }));
    await waitFor(() => expect(reloaded).toHaveBeenCalled());
  });

  it('code: someone who already has a code goes straight to typing it, without another email', async () => {
    const calls = answers([200, { ok: true }]);
    reload();
    render(<EmailCodeForm action={`/preview/${TOKEN}`} />);
    fireEvent.click(screen.getByRole('button', { name: 'I already have a code' }));
    expect(screen.getByRole('status').textContent).toContain('Enter your email address');
    fireEvent.change(screen.getByLabelText('Your email address'), { target: { value: 'reviewer@partner.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'I already have a code' }));
    const code = await screen.findByLabelText('Code from the email');
    expect(calls).toHaveLength(0);
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open the preview' }));
    await waitFor(() => expect(calls[0]).toMatchObject({ url: `/preview/${TOKEN}/verify`, body: { email: 'reviewer@partner.test', code: '123456' } }));
  });

  it('response: one of three answers, a bounded comment, an optional name, and what was sent is said', async () => {
    const calls = answers([429, { ok: false, problem: 'limited', retry_after: 60 }], [201, { ok: true }], [201, { ok: true, changed: true }]);
    render(<FeedbackForm action={`/preview/${TOKEN}`} who="public" />);
    const group = screen.getByRole('group', { name: 'What do you think? (choose one)' });
    fireEvent.click(screen.getByRole('button', { name: 'Send response' }));
    // The error belongs to the group, and the keyboard goes to its first answer
    const error = within(group).getByText(/Choose one of the three answers first\./);
    expect(group.getAttribute('aria-describedby')).toBe(error.id);
    expect(document.activeElement).toBe(screen.getAllByRole('radio')[0]);
    expect(calls).toHaveLength(0);
    expect(screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).labels?.[0]?.textContent)).toEqual(['Looks good', 'Needs changes', 'Just a comment']);
    const comment = screen.getByLabelText('Comment (optional)') as HTMLTextAreaElement;
    expect(comment.maxLength).toBe(2000);
    expect(screen.getByText('Your response is sent without your name. Add your name below if the sender should know who it is from.')).toBeTruthy();
    expect(screen.getByText(/Your comment goes to the team that shared this preview\./)).toBeTruthy();
    const name = screen.getByLabelText('Your name (optional)') as HTMLInputElement;
    expect(name.maxLength).toBe(100);
    fireEvent.click(screen.getByLabelText('Needs changes'));
    expect(within(group).queryByText(/Choose one/)).toBeNull();
    fireEvent.change(comment, { target: { value: ' Shorter headline ' } });
    fireEvent.change(name, { target: { value: ' Sam from Legal ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send response' }));
    await waitFor(() => expect(screen.getByText(/Too many responses from your connection\. Try again after /)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Send response' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Thank you' })).toBeTruthy());
    expect(calls[1]).toMatchObject({ url: `/preview/${TOKEN}/feedback`, body: { feedback: 'changes_requested', comment: 'Shorter headline', name: 'Sam from Legal' } });
    expect(screen.getAllByRole('status').some((s) => s.textContent === 'You asked for changes. It goes to the team that shared this preview.')).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Thank you' })));

    // Changing it: back to the form, the keyboard on the first answer, what was typed still there
    fireEvent.click(screen.getByRole('button', { name: 'Change my response' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole('radio')[0]));
    expect(screen.getByText('You have responded from this browser. Sending again replaces that response.')).toBeTruthy();
    expect((screen.getByLabelText('Comment (optional)') as HTMLTextAreaElement).value).toBe(' Shorter headline ');
    fireEvent.click(screen.getByLabelText('Looks good'));
    fireEvent.click(screen.getByRole('button', { name: 'Send response' }));
    await waitFor(() => expect(screen.getAllByRole('status').some((s) => s.textContent?.startsWith('Your response was changed. You said it looks good.'))).toBe(true));
  });

  it('response: says to copy the comment first where a reload would lose it', async () => {
    answers([401, { ok: false, problem: 'wrong' }]);
    render(<FeedbackForm action={`/preview/${TOKEN}`} who="list" />);
    fireEvent.click(screen.getByLabelText('Just a comment'));
    fireEvent.click(screen.getByRole('button', { name: 'Send response' }));
    await waitFor(() => expect(screen.getByText(/Copy your comment first, then reload the page\./)).toBeTruthy());
  });

  it('signing out for another account: out, then to the sign-in of this link', async () => {
    const calls = answers([200, {}]);
    const location = reload();
    render(<SignOutAndReturn action={`/preview/${TOKEN}`} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out and use another account' }));
    await waitFor(() => expect(location.assign).toHaveBeenCalledWith(`/preview/${TOKEN}/sign-in`));
    expect(calls[0]!.url).toBe('/api/auth/sign-out');
  });
});
