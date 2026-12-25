/** The words and checks of the Preview links card (spec 083, step 3) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accessWords, byWords, checkNewLink, copyText, expiryWords, fromNameOf, generatePassword, handOutWords, isLive, madeWords, nameOf, newLinkBody, openedWords, parseEmails, peopleOf, previewApi, responsesWords, rowWords, showsWords, verdictWords, viewerWords,
  type NewLink, type PreviewLink,
} from '@/lib/content-previews';

const link = (over: Partial<PreviewLink> = {}): PreviewLink => ({
  id: 'pl1', preview_url: 'https://admin.example.test/preview/tok', address_withheld: false, opens: 'page', content: { type: 'page', id: 'pg1' }, access_type: 'public', allowed_emails: [],
  password_protected: false, expires_at: '2027-01-08T10:00:00.000Z', expired: false, version_number: null, locale: null, title: null, message: null, view_count: 0, last_viewed_at: null,
  created_at: '2027-01-01T10:00:00.000Z', created_by: { type: 'admin_user', id: 'u1', email: 'ada@example.com' }, ...over,
});
const now = new Date('2027-01-02T10:00:00.000Z');
const input = (over: Partial<NewLink> = {}): NewLink => ({ access: 'public', password: '', people: '', days: 7, version: null, title: '', message: '', ...over });

afterEach(() => vi.unstubAllGlobals());

describe('what a link is, in words', () => {
  it('says who may open it', () => {
    expect(accessWords(link())).toBe('Anyone with the link');
    expect(accessWords(link({ password_protected: true }))).toBe('Anyone with the link and the password');
    expect(accessWords(link({ access_type: 'email_allowlist', allowed_emails: ['a@b.test', 'c@d.test', 'e@f.test'] }))).toBe('People on a list (3)');
    expect(accessWords(link({ access_type: 'email_allowlist', allowed_emails: ['a@b.test'], password_protected: true }))).toBe('People on a list (1), with the password');
    expect(accessWords(link({ access_type: 'login_required' }))).toBe('Team members');
  });

  it('says what it shows', () => {
    expect(showsWords(link())).toBe('The newest draft');
    expect(showsWords(link({ version_number: 4, locale: 'en' }))).toBe('Version 4');
    expect(showsWords(link({ version_number: 4, locale: 'fr' }))).toBe('Version 4 (fr)');
    expect(showsWords(link({ locale: 'fr' }))).toBe('The newest draft (fr)');
  });

  it('says when it expires, and when it did', () => {
    expect(expiryWords(link(), now)).toBe('Expires in 6 days');
    // To the nearest day: a link made for seven days a moment ago expires in 7 days, not 6
    expect(expiryWords(link({ expires_at: '2027-01-09T09:59:58.000Z' }), now)).toBe('Expires in 7 days');
    expect(expiryWords(link({ expires_at: '2027-01-03T09:59:58.000Z' }), now)).toBe('Expires in 1 day');
    expect(expiryWords(link({ expires_at: '2027-01-03T08:00:00.000Z' }), now)).toBe('Expires in 22 hours');
    expect(expiryWords(link({ expires_at: '2027-01-02T10:20:00.000Z' }), now)).toBe('Expires in 20 minutes');
    expect(expiryWords(link({ expires_at: '2027-01-01T10:00:00.000Z', expired: true }), now)).toBe('Expired 1 day ago');
    expect(expiryWords(link({ expires_at: '2027-01-02T09:30:00.000Z', expired: true }), now)).toBe('Expired today');
    expect(expiryWords(link({ expires_at: null }), now)).toBe('Does not expire');
    expect(isLive(link(), now)).toBe(true);
    expect(isLive(link({ expired: true }), now)).toBe(false);
    // The list was read a while ago: a link whose time has come since is expired
    expect(isLive(link({ expires_at: '2027-01-02T09:59:00.000Z' }), now)).toBe(false);
  });

  it('says how often it was opened and who made it', () => {
    expect(openedWords(link())).toBe('Not opened yet');
    expect(openedWords(link({ view_count: 1 }))).toBe('Opened once');
    expect(openedWords(link({ view_count: 12 }))).toBe('Opened 12 times');
    expect(byWords(link())).toBe('ada@example.com');
    expect(byWords(link({ created_by: { type: 'api_key', id: 'k', label: 'cms_write_ab' } }))).toBe('an API key (cms_write_ab)');
    expect(byWords(link({ created_by: { type: 'admin_user', id: 'u' } }))).toBe('a team member');
  });

  it('says who viewed it and what they answered', () => {
    expect(viewerWords({ viewer_email: 'r@partner.test', viewed_at: '', feedback: null, feedback_comment: null })).toBe('r@partner.test');
    expect(viewerWords({ viewer_email: null, viewer: { type: 'admin_user', id: 'u', email: 'ada@example.com' }, viewed_at: '', feedback: null, feedback_comment: null })).toBe('ada@example.com (team member)');
    expect(viewerWords({ viewer_email: null, viewed_at: '', feedback: null, feedback_comment: null })).toBe('Someone with the link');
    expect(verdictWords('approved')).toBe('Looks good');
    expect(verdictWords('changes_requested')).toBe('Needs changes');
    expect(verdictWords('neutral')).toBe('Just a comment');
    expect(verdictWords(null)).toBe('');
    // A name a reviewer typed is said to be only that
    expect(viewerWords({ viewer_email: null, viewer_name: 'Sam from Legal', viewed_at: '', feedback: 'approved', feedback_comment: null })).toBe('Sam from Legal (name given, not checked)');
    expect([rowWords({ feedback: null }), rowWords({ feedback: 'approved' })]).toEqual(['Opened', 'Response']);
  });

  it('counts the responses in words', () => {
    expect(responsesWords(link())).toBe('No responses yet');
    expect(responsesWords(link({ responses: { approved: 0, changes_requested: 1, neutral: 0 } }))).toBe('1 response: needs changes');
    expect(responsesWords(link({ responses: { approved: 1, changes_requested: 0, neutral: 0 } }))).toBe('1 response: looks good');
    expect(responsesWords(link({ responses: { approved: 2, changes_requested: 1, neutral: 3 } }))).toBe('6 responses: 2 look good, 1 needs changes, 3 just comments');
  });

  it('names a link without a title by its kind and the day it was made', () => {
    expect(nameOf(link({ title: ' For the board ' }))).toBe('For the board');
    expect(nameOf(link())).toBe('Link made 1 Jan');
    expect(nameOf(link({ password_protected: true }))).toBe('Password link made 1 Jan');
    expect(nameOf(link({ access_type: 'email_allowlist' }))).toBe('List link made 1 Jan');
    expect(nameOf(link({ access_type: 'login_required' }))).toBe('Team link made 1 Jan');
  });

  it('counts the people on a list from the number the API gives, when it withholds who they are', () => {
    expect(accessWords(link({ access_type: 'email_allowlist', allowed_emails: [], people_count: 4 }))).toBe('People on a list (4)');
  });

  it('says of each person on a list whether they have opened the link', () => {
    expect(peopleOf({ allowed_emails: ['a@b.test', 'c@d.test'], views: [{ viewer_email: 'A@b.test', viewed_at: '', feedback: null, feedback_comment: null }, { viewer_email: null, viewed_at: '', feedback: null, feedback_comment: null }] }))
      .toEqual([{ email: 'a@b.test', opened: true }, { email: 'c@d.test', opened: false }]);
  });

  it('says what to do with a link that was just made, by its kind', () => {
    expect(madeWords(link())).toBe('Whoever has this link can open the preview. Send it only to the people it is for.');
    expect(madeWords(link({ access_type: 'email_allowlist', allowed_emails: ['a@b.test', 'c@d.test'], people_count: 2 }))).toBe('Nobody has been emailed. Send this link to the 2 people on the list yourself. Each of them is asked for their email address and gets a code there.');
    expect(madeWords(link({ access_type: 'email_allowlist', allowed_emails: ['a@b.test'] }))).toBe('Nobody has been emailed. Send this link to the person on the list yourself. They are asked for their email address and get a code there.');
    expect(madeWords(link({ access_type: 'login_required' }))).toBe('Send this link to your team members. They sign in to open it.');
  });

  it('makes a password that can be read out, and a sender name that is a name', () => {
    const made = generatePassword();
    expect(made).toMatch(/^([a-hjkmnp-z2-9]{4}-){4}[a-hjkmnp-z2-9]{4}$/);
    expect(generatePassword()).not.toBe(made);
    expect(fromNameOf('  Ada Lovelace ')).toBe('Ada Lovelace');
    expect(fromNameOf('ada@example.com')).toBeUndefined();
    expect(fromNameOf('')).toBeUndefined();
    expect(fromNameOf(null)).toBeUndefined();
  });
});

describe('the list of people', () => {
  it('takes addresses by line, comma, semicolon or space, lower-cased, each once', () => {
    expect(parseEmails(' Ada@Example.com,\nbob@example.com; ada@example.com  carol@example.org ')).toEqual({ emails: ['ada@example.com', 'bob@example.com', 'carol@example.org'], invalid: [] });
    expect(parseEmails('ada@example.com, not-an-address, bob@, <x@y.test>')).toEqual({ emails: ['ada@example.com'], invalid: ['not-an-address', 'bob@', '<x@y.test>'] });
    expect(parseEmails('')).toEqual({ emails: [], invalid: [] });
  });
});

describe('checking a new link', () => {
  const ok = { canEmail: true, opens: 'page' as const };
  it('needs nothing for a link anyone can open', () => {
    expect(checkNewLink(input(), ok)).toEqual({});
  });
  it('checks the password as the API does: 8 characters, 72 bytes', () => {
    expect(checkNewLink(input({ password: 'short' }), ok)).toEqual({ password: 'Use at least 8 characters, or leave it empty for no password.' });
    expect(checkNewLink(input({ password: 'é'.repeat(37) }), ok)).toEqual({ password: 'That password is too long. Use at most 72 characters (fewer with accents or emoji).' });
    expect(checkNewLink(input({ password: 'correct horse battery' }), ok)).toEqual({});
  });
  it('checks the list: at least one, at most 50, each an address', () => {
    expect(checkNewLink(input({ access: 'email_allowlist' }), ok)).toEqual({ people: 'Enter at least one email address.' });
    expect(checkNewLink(input({ access: 'email_allowlist', people: 'ada@example.com, nope' }), ok)).toEqual({ people: 'Not an email address: nope' });
    expect(checkNewLink(input({ access: 'email_allowlist', people: 'ada@example.com, nope, also bad' }), ok)).toEqual({ people: 'Not email addresses: nope, also, bad' });
    expect(checkNewLink(input({ access: 'email_allowlist', people: Array.from({ length: 51 }, (_, i) => `p${i}@example.com`).join('\n') }), ok)).toEqual({ people: 'A list can have at most 50 people. This one has 51.' });
    expect(checkNewLink(input({ access: 'email_allowlist', people: 'ada@example.com' }), { ...ok, canEmail: false })).toEqual({ access: 'This environment cannot send email, so it cannot send the codes a list needs. Use a link with a password instead.' });
  });
  it('does not offer a team link where there is no page for it to open', () => {
    expect(checkNewLink(input({ access: 'login_required' }), ok)).toEqual({});
    expect(checkNewLink(input({ access: 'login_required' }), { canEmail: true, opens: 'data' })).toEqual({ access: 'A link for team members opens on the Admin UI\'s preview page, which this server is not set up to use.' });
    expect(checkNewLink(input({ access: 'login_required' }), { canEmail: true, opens: 'page', teamLinks: false })).toEqual({ access: 'A link for team members opens on the Admin UI\'s preview page, which this server is not set up to use.' });
  });
  it('bounds the title and the message', () => {
    expect(checkNewLink(input({ title: 'x'.repeat(201) }), ok)).toEqual({ title: 'Keep the title under 200 characters.' });
    expect(checkNewLink(input({ message: 'x'.repeat(1001) }), ok)).toEqual({ message: 'Keep the message under 1,000 characters.' });
  });
});

describe('what is sent', () => {
  it('only what the kind of link takes', () => {
    expect(newLinkBody(input({ title: ' For the board ', message: ' Hi ', days: 30 }))).toEqual({ access_type: 'public', expires_in_days: 30, title: 'For the board', message: 'Hi' });
    expect(newLinkBody(input({ password: 'correct horse battery' }))).toEqual({ access_type: 'public', expires_in_days: 7, password: 'correct horse battery' });
    // A password typed before the kind was changed is not sent for a team link
    expect(newLinkBody(input({ access: 'login_required', password: 'correct horse battery', people: 'a@b.test' }))).toEqual({ access_type: 'login_required', expires_in_days: 7 });
    expect(newLinkBody(input({ access: 'email_allowlist', people: 'A@b.test, c@d.test', password: 'correct horse battery' }))).toEqual({ access_type: 'email_allowlist', expires_in_days: 7, allowed_emails: ['a@b.test', 'c@d.test'], password: 'correct horse battery' });
    expect(newLinkBody(input({ version: { number: 4, locale: 'fr' } }))).toEqual({ access_type: 'public', expires_in_days: 7, version_number: 4, locale: 'fr' });
  });
});

describe('what is being handed out', () => {
  const until = new Date('2027-01-08T10:00:00.000Z');
  it('says who can read the draft, until when, members-only content included', () => {
    expect(handOutWords({ access: 'public', password: false, people: 0, until, what: 'page', environment: { name: 'Development', type: 'DEVELOPMENT' } }))
      .toMatch(/^Anyone who has this link can read this page's draft and whatever is saved to it later until .*8.*, including content that is for members only\.$/);
    // One version stays as it is: nothing "saved to it later"
    expect(handOutWords({ access: 'public', password: false, people: 0, pinned: true, until, what: 'page', environment: null })).toMatch(/^Anyone who has this link can read this page's draft until /);
    expect(handOutWords({ access: 'public', password: true, people: 0, until, what: 'post', environment: null }))
      .toMatch(/^Anyone who has this link and the password can read this post's draft and whatever is saved to it later until /);
    expect(handOutWords({ access: 'email_allowlist', people: 3, password: false, until, what: 'item', environment: null }))
      .toMatch(/^The 3 people on the list can read this item's draft and whatever is saved to it later until .* Each proves their address with a code sent by email\.$/);
    expect(handOutWords({ access: 'email_allowlist', people: 1, password: false, until, what: 'item', environment: null })).toMatch(/^The person on the list can read/);
    expect(handOutWords({ access: 'login_required', people: 0, password: false, until, what: 'page', environment: null }))
      .toMatch(/^Team members of this environment who have this link can read this page's draft and whatever is saved to it later until .* after signing in\.$/);
  });
  it('names the environment outside Development', () => {
    expect(handOutWords({ access: 'public', password: false, people: 0, until, what: 'page', environment: { name: 'Production', type: 'PRODUCTION' } })).toContain("this page's draft and whatever is saved to it later in Production until");
  });
});

describe('the calls', () => {
  it('go through the content proxy by the item\'s id', async () => {
    const calls: Array<[string, string, unknown]> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([init?.method ?? 'GET', String(url), init?.body ? JSON.parse(String(init.body)) : undefined]);
      if (String(url).includes('content-items')) return Response.json({ data: [{ id: 'pg 1' }] });
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      if (init?.method === 'POST') return Response.json({ data: link() }, { status: 201 });
      if (String(url).endsWith('/preview/pl1/')) return Response.json({ data: { ...link(), views: [] } });
      return Response.json({ data: [link()], meta: { count: 1, can_email: false, most: 50, opens: 'data', team_links: false } });
    }));
    const base = await previewApi.pathOf({ type: 'post', slug: 'hello' });
    expect(base).toBe('/api/cms/content/post/pg%201/preview/');
    expect(await previewApi.list(base)).toEqual({ links: [link()], canEmail: false, most: 50, opens: 'data', teamLinks: false });
    expect((await previewApi.create(base, { access_type: 'public', expires_in_days: 7 })).id).toBe('pl1');
    expect((await previewApi.get('pl1')).views).toEqual([]);
    await previewApi.remove('pl 1');
    expect(calls.slice(1)).toEqual([
      ['GET', '/api/cms/content/post/pg%201/preview/?include_expired=true', undefined],
      ['POST', '/api/cms/content/post/pg%201/preview/', { access_type: 'public', expires_in_days: 7 }],
      ['GET', '/api/cms/preview/pl1/', undefined],
      ['DELETE', '/api/cms/preview/pl%201/', undefined],
    ]);
  });
});

describe('copying', () => {
  it('uses the clipboard when the browser has one, and says when it has not', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await copyText('https://x.test/preview/t')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://x.test/preview/t');
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => { throw new Error('denied'); } } });
    expect(await copyText('x')).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(await copyText('x')).toBe(false);
  });
});
