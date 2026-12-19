import { describe, expect, it } from 'vitest';
import { anchorExists, anchorOf, schemaKeys } from '../../../src/modules/notes/anchors.js';
import { createNoteSchema, replySchema, updateNoteSchema, listNotesQuery, ANCHOR_FIELD } from '../../../src/modules/notes/notes.types.js';
import { mentionMail } from '../../../src/modules/notes/notes.service.js';
import { askAdminAboutMembers, signMembersQuestion, verifyMembersAnswer } from '../../../src/modules/notes/members.js';
import { contentNoteLink } from '../../../src/modules/forms/admin-links.js';
import { maskNotes } from '../../../src/shared/privacy/mask.js';
import { createHmac } from 'node:crypto';
import { cleanStoredActor } from '../../../src/shared/actor/index.js';
import { noteWriter } from '../../../src/modules/notes/notes.routes.js';

describe('anchors', () => {
  const fields = { price: '12', hero: { title: 'Hi', links: [{ label: 'a' }] }, sections: [{ h: 1 }, { h: 2 }], empty: null, zero: 0, list: [] };

  it.each([
    ['a field', { field: 'fields.price' }, true],
    ['a nested key', { field: 'fields.hero.title' }, true],
    ['a field holding null', { field: 'fields.empty' }, true],
    ['a field holding 0', { field: 'fields.zero' }, true],
    ['a block in a list', { field: 'fields.sections', block: '1' }, true],
    ['a nested list block', { field: 'fields.hero.links', block: '0' }, true],
    ['the page title', { field: 'title' }, true],
    ['a missing field', { field: 'fields.subtitle' }, false],
    ['a missing nested key', { field: 'fields.hero.subtitle' }, false],
    ['a key under a list', { field: 'fields.sections.h' }, false],
    ['a block past the end', { field: 'fields.sections', block: '2' }, false],
    ['a block in an empty list', { field: 'fields.list', block: '0' }, false],
    ['a block on a string', { field: 'fields.price', block: '0' }, false],
    ['a block on the title', { field: 'title', block: '0' }, false],
    ['an inherited property', { field: 'fields.toString' }, false],
    ['the prototype', { field: 'fields.__proto__' }, false],
    ['a post field', { field: 'body' }, false],
  ])('on a page, %s', (_name, anchor, expected) => {
    expect(anchorExists('page', fields, anchor)).toBe(expected);
  });

  it('knows what each kind of item has', () => {
    for (const field of ['title', 'slug', 'body', 'summary', 'featured_image']) expect(anchorExists('post', null, { field })).toBe(true);
    expect(anchorExists('post', null, { field: 'fields.price' })).toBe(false);
    expect(anchorExists('post', null, { field: 'body', block: '0' })).toBe(false);
    expect(anchorExists('collection_item', fields, { field: 'fields.price' })).toBe(true);
    expect(anchorExists('collection_item', fields, { field: 'title' })).toBe(false);
    expect(anchorExists('page', null, { field: 'fields.price' })).toBe(false);
    expect(anchorExists('page', 'not an object', { field: 'fields.price' })).toBe(false);
  });

  it('asks the type which fields exist, when the type says', () => {
    const defined = schemaKeys({ fields: [{ key: 'price' }, { key: 'subtitle' }, { key: 'sections' }, { nope: 1 }, 'junk'] });
    expect([...defined!]).toEqual(['price', 'subtitle', 'sections']);
    // Defined but never filled in: a note can go on it
    expect(anchorExists('page', fields, { field: 'fields.subtitle' }, defined)).toBe(true);
    // Taken out of the type: gone, though old content still holds a value
    expect(anchorExists('page', fields, { field: 'fields.hero' }, defined)).toBe(false);
    expect(anchorExists('page', fields, { field: 'fields.hero.title' }, defined)).toBe(false);
    // Positions and nested keys are still looked up in the content
    expect(anchorExists('page', fields, { field: 'fields.sections', block: '1' }, defined)).toBe(true);
    expect(anchorExists('page', fields, { field: 'fields.sections', block: '2' }, defined)).toBe(false);
    expect(anchorExists('page', fields, { field: 'fields.subtitle', block: '0' }, defined)).toBe(false);
    expect(anchorExists('page', fields, { field: 'fields.price.amount' }, defined)).toBe(false);
    expect(anchorExists('collection_item', {}, { field: 'fields.price' }, defined)).toBe(true);
    // No field list to ask: the content decides
    for (const none of [null, undefined, {}, { fields: [] }, { fields: 'x' }, 'x']) expect(schemaKeys(none)).toBeNull();
  });

  it('reads the stored columns', () => {
    expect(anchorOf({ anchorField: null, anchorBlock: null })).toBeNull();
    expect(anchorOf({ anchorField: 'fields.a', anchorBlock: null })).toEqual({ field: 'fields.a' });
    expect(anchorOf({ anchorField: 'fields.a', anchorBlock: '0' })).toEqual({ field: 'fields.a', block: '0' });
  });

  it.each(['fields', 'fields.', 'fields..a', 'fields.a b', 'Fields.a', 'fields.a/b', 'meta.a', '', `fields.${'a.'.repeat(9)}a`, `fields.${'a'.repeat(65)}`])('refuses the path %j', (path) => {
    expect(ANCHOR_FIELD.test(path)).toBe(false);
  });
});

describe('what a request may say', () => {
  it('trims, lower-cases and de-duplicates', () => {
    const parsed = createNoteSchema.parse({ type: 'bug', body: '  x  ', mentions: ['A@B.test', 'a@b.test', ' c@d.test '] });
    expect(parsed).toMatchObject({ body: 'x', mentions: ['a@b.test', 'c@d.test'] });
  });

  it('takes exactly 5,000 characters and twenty mentions', () => {
    expect(createNoteSchema.safeParse({ type: 'bug', body: 'x'.repeat(5000) }).success).toBe(true);
    expect(createNoteSchema.safeParse({ type: 'bug', body: 'x'.repeat(5001) }).success).toBe(false);
    const people = Array.from({ length: 20 }, (_, i) => `p${i}@a.test`);
    expect(replySchema.safeParse({ body: 'x', mentions: people }).success).toBe(true);
    expect(replySchema.safeParse({ body: 'x', mentions: [...people, 'one@more.test'] }).success).toBe(false);
  });

  it('an edit changes the text or the type, nothing else', () => {
    expect(updateNoteSchema.safeParse({ body: 'x' }).success).toBe(true);
    expect(updateNoteSchema.safeParse({ type: 'task' }).success).toBe(true);
    for (const bad of [{}, { status: 'resolved' }, { body: '' }, { mentions: [] }, { anchor: null }, { author: {} }]) expect(updateNoteSchema.safeParse(bad).success).toBe(false);
    expect(listNotesQuery.safeParse({ status: 'all' }).success).toBe(false);
  });
});

describe('the mention mail', () => {
  it('is plain text with the note and the link', () => {
    const mail = mentionMail({ to: 'kim@a.test', by: 'ana@a.test', title: 'Launch', type: 'bug', body: 'Line one\nLine two', reply: false, link: 'https://admin.example/open/env/content/pages/landing/launch?note=n1' });
    expect(mail).toEqual({
      to: ['kim@a.test'],
      subject: 'ana@a.test mentioned you on "Launch"',
      text: 'ana@a.test mentioned you in a review note on "Launch".\n\nBug:\nLine one\nLine two\n\nOpen the note:\nhttps://admin.example/open/env/content/pages/landing/launch?note=n1',
    });
  });

  it('keeps a title on one line of the subject, and works without a link or a title', () => {
    const mail = mentionMail({ to: 'kim@a.test', by: 'ana@a.test', title: 'Launch\r\nBcc: everyone@a.test', type: 'nonsense', body: 'x', reply: true, link: null });
    expect(mail.subject).toBe('ana@a.test mentioned you on "Launch Bcc: everyone@a.test"');
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text).toContain('a reply to a review note');
    expect(mail.text).toContain('Note:\nx');
    expect(mail.text).not.toContain('Open the note');
    expect(mentionMail({ to: 'k@a.test', by: 'a@a.test', title: '  ', type: 'bug', body: 'x', reply: false, link: null }).subject).toContain('"an item"');
    expect(mentionMail({ to: 'k@a.test', by: 'a@a.test', title: 'x'.repeat(500), type: 'bug', body: 'x', reply: false, link: null }).subject.length).toBeLessThan(200);
  });

  it.each([
    [{ kind: 'page', pageType: 'landing', slug: 'launch' }, 'content/pages/landing/launch'],
    [{ kind: 'page', pageType: '*', slug: 'about us' }, 'content/pages/*/about%20us'],
    [{ kind: 'post', slug: 'news' }, 'content/posts/news'],
    [{ kind: 'collection_item', collectionKey: 'menu', numericId: 7 }, 'content/collections/menu/7'],
  ] as const)('links to the editor of %o', (target, path) => {
    expect(contentNoteLink({ base: 'https://admin.example/', environmentId: 'env_1', target, noteId: 'n1' })).toBe(`https://admin.example/open/env_1/${path}?note=n1`);
    expect(contentNoteLink({ base: 'https://admin.example', environmentId: null, target, noteId: 'n1' })).toBe(`https://admin.example/${path}?note=n1`);
    expect(contentNoteLink({ base: undefined, environmentId: 'env_1', target, noteId: 'n1' })).toBeNull();
  });
});

describe('asking the Admin UI who the members are', () => {
  const secret = 'a-shared-secret-of-enough-length-000';
  const env = { ADMIN_INTERNAL_URL: 'http://admin:3801/', PROVISIONING_SECRET: secret };
  const answer = (members: unknown) => JSON.stringify({ members });
  const signed = (question: string, text: string) => `v1=${createHmac('sha256', secret).update(`members-answer:${question}:${text}`).digest('hex')}`;
  const responder = (make: (question: string) => Response): typeof fetch => (async (_url: unknown, init?: RequestInit) => make(String(new Headers(init?.headers).get('x-loomwork-signature')))) as typeof fetch;

  it('signs the question with the time and the environment', () => {
    const signature = signMembersQuestion('env_1', '{"environment_id":"env_1"}', secret, 1_800_000_000_000);
    expect(signature).toBe(`t=1800000000,v1=${createHmac('sha256', secret).update('members:1800000000:env_1:{"environment_id":"env_1"}').digest('hex')}`);
    expect(signMembersQuestion('env_2', '{"environment_id":"env_1"}', secret, 1_800_000_000_000)).not.toBe(signature);
  });

  it('believes an answer signed over its question, and cleans it', async () => {
    const text = answer([{ email: 'Kim@A.test', name: ' Kim ', role: 'EDITOR' }, { email: 'x@a.test', role: 'SUPER' }, { email: 5, role: 'VIEWER' }, { email: 'v@a.test', name: '', role: 'VIEWER' }, 'junk']);
    const members = await askAdminAboutMembers('env_1', env, responder((q) => new Response(text, { headers: { 'X-Loomwork-Signature': signed(q, text) } })));
    expect(members).toEqual([{ email: 'kim@a.test', name: ' Kim ', role: 'EDITOR' }, { email: 'v@a.test', name: null, role: 'VIEWER' }]);
  });

  it.each([
    ['no signature', (_q: string, text: string) => new Response(text)],
    ['a signature by another secret', (q: string, text: string) => new Response(text, { headers: { 'X-Loomwork-Signature': `v1=${createHmac('sha256', 'other').update(`members-answer:${q}:${text}`).digest('hex')}` } })],
    ['a signature over other text', (q: string, text: string) => new Response(text, { headers: { 'X-Loomwork-Signature': signed(q, answer([])) } })],
    ['a reviewers answer', (q: string, text: string) => new Response(text, { headers: { 'X-Loomwork-Signature': `v1=${createHmac('sha256', secret).update(`reviewers-answer:${q}:${text}`).digest('hex')}` } })],
    ['an error status', (q: string, text: string) => new Response(text, { status: 500, headers: { 'X-Loomwork-Signature': signed(q, text) } })],
    ['a redirect', (_q: string) => new Response('', { status: 302, headers: { Location: 'http://elsewhere/' } })],
    ['something that is not a list', (q: string) => { const t = JSON.stringify({ members: 'all' }); return new Response(t, { headers: { 'X-Loomwork-Signature': signed(q, t) } }); }],
    ['text that is not JSON', (q: string) => new Response('<html>', { headers: { 'X-Loomwork-Signature': signed(q, '<html>') } })],
  ])('does not believe %s', async (_name, make) => {
    const text = answer([{ email: 'kim@a.test', name: 'Kim', role: 'EDITOR' }]);
    expect(await askAdminAboutMembers('env_1', env, responder((q) => make(q, text)))).toBeNull();
  });

  it('cannot ask without an address or a secret, or when the request fails', async () => {
    const never = (async () => { throw new Error('should not be called'); }) as typeof fetch;
    expect(await askAdminAboutMembers('env_1', { PROVISIONING_SECRET: secret }, never)).toBeNull();
    expect(await askAdminAboutMembers('env_1', { ADMIN_INTERNAL_URL: 'http://admin:3801' }, never)).toBeNull();
    expect(await askAdminAboutMembers('env_1', env, (async () => { throw new Error('refused'); }) as typeof fetch)).toBeNull();
    expect(verifyMembersAnswer(undefined, 'q', 'a', secret)).toBe(false);
    expect(verifyMembersAnswer('v1=short', 'q', 'a', secret)).toBe(false);
  });
});

describe('what the demo visitor sees', () => {
  it('masks authors, mentions, names and addresses typed into a note', () => {
    const masked = maskNotes({ data: [{ body: 'Ask kim@a.test or call', mentions: ['kim@a.test'], author: { type: 'admin_user', id: 'u1', email: 'ana@a.test' }, replies: [{ body: 'ok', author: { email: 'bo@a.test' }, mentions: [] }] }, { email: 'kim@a.test', name: 'Kim Lee', role: 'EDITOR' }] });
    const text = JSON.stringify(masked);
    for (const leak of ['kim@a.test', 'ana@a.test', 'bo@a.test', 'Kim Lee']) expect(text).not.toContain(leak);
    expect(masked.data[0]).toMatchObject({ author: { type: 'admin_user', id: 'u1' }, replies: [{ body: 'ok' }] });
    expect((masked.data[1] as { role: string }).role).toBe('EDITOR');
  });
});

describe('an actor read from a file', () => {
  it.each([
    [{ type: 'admin_user', id: 'u1', email: 'Ana@A.test', role: 'OWNER', super_admin: true, junk: 'x' }, { type: 'admin_user', id: 'u1', email: 'ana@a.test' }],
    [{ type: 'api_key', id: 'k1', label: 'cms_writ', token: 'secret' }, { type: 'api_key', id: 'k1', label: 'cms_writ' }],
    [{ type: 'api_key', id: 'k1', label: 5 }, { type: 'api_key', id: 'k1' }],
    [{ type: 'system', id: 'restored' }, { type: 'system', id: 'restored' }],
    [{ type: 'visitor', id: 'respondent', email: 'v@a.test' }, { type: 'visitor', id: 'respondent', email: 'v@a.test' }],
  ])('keeps of %o only what the API writes', (value, expected) => {
    expect(cleanStoredActor(value)).toEqual(expected);
  });

  it.each([
    [{ type: 'admin_user', id: 'u1', email: { evil: 1 } }],
    [{ type: 'admin_user', id: 'u1' }],
    [{ type: 'admin_user', id: 'u1', email: 'not an address' }],
    [{ type: 'admin_user', id: 'x'.repeat(65), email: 'a@a.test' }],
    [{ type: 'root', id: 'u1' }],
    [{ type: 'system' }],
    ['nonsense'],
    [null],
    [[{ type: 'system', id: 'x' }]],
  ])('makes %o the system', (value) => {
    expect(cleanStoredActor(value)).toEqual({ type: 'system', id: 'unknown' });
  });
});

describe('who a write is counted against', () => {
  const who = (authorization: string, actor?: string, ip = '10.0.0.1') => noteWriter({ headers: { authorization, ...(actor && { 'x-loomwork-actor-id': actor }) }, ip });
  it('is the key and the person, wherever they come from', () => {
    expect(who('Bearer k1', 'u1')).toBe(who('Bearer k1', 'u1', '10.0.0.2'));
    expect(who('Bearer k1', 'u1')).not.toBe(who('Bearer k1', 'u2'));
    expect(who('Bearer k1', 'u1')).not.toBe(who('Bearer k2', 'u1'));
    expect(who('Bearer k1')).not.toBe(who('Bearer k1', 'u1'));
    expect(who('Bearer k1', 'u1')).toMatch(/^[0-9a-f]{64}$/);
    expect(who('Bearer k1', 'u1')).not.toContain('k1');
  });
});
