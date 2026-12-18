/** Spec 053: pure building blocks of the forms back end. */
import { describe, it, expect } from 'vitest';
import type { FormDefinition } from '@loomwork/forms';
import { signStartedToken, verifyStartedToken, newResumeToken, hashResumeToken, formsTokenSecret } from '../../../src/modules/forms/tokens.js';
import {
  parseSettings,
  publicSettings,
  closedState,
  DEFAULT_STATUSES,
  DEFAULT_DISPOSITIONS,
  workflowOf,
} from '../../../src/modules/forms/settings.js';
import { spamReason } from '../../../src/modules/forms/spam.js';
import { publicDefinition, respondentEmail, respondentName } from '../../../src/modules/forms/definition.js';
import { renderText, renderUrl, renderEnding } from '../../../src/modules/forms/merge.js';
import { csvCell, toCsv } from '../../../src/modules/forms/csv.js';
import { VALID_EVENTS, EVENT_STRING_TO_PRISMA, PRISMA_TO_EVENT_STRING } from '../../../src/modules/webhooks/webhooks.types.js';

const def: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    {
      key: 'topic',
      type: 'single_choice',
      label: 'Topic',
      options: [
        { value: 'catering', label: 'Catering', score: 10 },
        { value: 'other', label: 'Something else' },
      ],
    },
    { key: 'internal', type: 'long_text', label: 'Internal notes', admin_only: true },
    { key: 'utm_source', type: 'hidden', source: 'query' },
  ],
  steps: [{ id: 'who', fields: ['name', 'email', 'internal'] }, { id: 'what', fields: ['topic'] }],
  endings: [{ id: 'thanks', title: 'Thanks {name}!', message: 'About {topic}', redirect_url: 'https://site.example/thanks?n={name}&t={topic}' }],
};

describe('started and resume tokens', () => {
  it('signs a start time for a form and verifies it (and rejects tokens older than 24h)', () => {
    const issued = 1_000_000;
    const now = issued + 60_000;
    const t = signStartedToken('form1', issued, 'secret');
    expect(verifyStartedToken(t, 'form1', 'secret', now)).toBe(issued);
    expect(verifyStartedToken(t, 'form2', 'secret', now)).toBeNull();
    expect(verifyStartedToken(t, 'form1', 'other', now)).toBeNull();
    expect(verifyStartedToken(t.replace(/^\d+/, '999'), 'form1', 'secret', now)).toBeNull();
    expect(verifyStartedToken('garbage', 'form1', 'secret', now)).toBeNull();
    expect(verifyStartedToken('', 'form1', 'secret', now)).toBeNull();
    expect(verifyStartedToken(t, 'form1', 'secret', issued + 25 * 60 * 60 * 1000)).toBeNull();
  });

  it('uses FORMS_TOKEN_SECRET, falling back to JWT_SECRET (no hard-coded secret)', () => {
    expect(formsTokenSecret({ FORMS_TOKEN_SECRET: 'a', JWT_SECRET: 'b' })).toBe('a');
    expect(formsTokenSecret({ JWT_SECRET: 'b' })).toBe('b');
    expect(() => formsTokenSecret({})).toThrow(/FORMS_TOKEN_SECRET|JWT_SECRET/);
  });

  it('makes random resume tokens and stores only their hash', () => {
    const a = newResumeToken();
    const b = newResumeToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    expect(hashResumeToken(a)).toHaveLength(64);
    expect(hashResumeToken(a)).not.toContain(a);
  });
});

describe('settings', () => {
  it('accepts valid settings and rejects bad ones with readable errors', () => {
    expect(parseSettings({}).success).toBe(true);
    const ok = parseSettings({
      notify: { enabled: true, to: ['team@example.com'] },
      autoreply: { enabled: true, email_field: 'email', subject: 'Thanks', body: 'Hi {name}' },
      workflow: { statuses: ['new', 'done'], dispositions: ['won'], default_assignee: 'sam@example.com' },
      spam: { turnstile: false, min_seconds: 5, block_emails: ['@spam.example'], block_words: ['casino'] },
      limits: { max_responses: 10, open_at: '2026-01-01T00:00:00Z', close_at: '2027-01-01T00:00:00Z', one_per_email: true, closed_message: 'Closed' },
      confirmation: { redirect_url: 'https://example.com/thanks' },
      save_and_continue: true,
      partial_entries: true,
    });
    expect(ok.success).toBe(true);
    const bad = parseSettings({ notify: { to: ['not an email'] }, limits: { max_responses: -1 }, confirmation: { redirect_url: 'javascript:alert(1)' } });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(Object.keys(bad.errors).sort()).toEqual(['confirmation.redirect_url', 'limits.max_responses', 'notify.to.0']);
  });

  it('defaults the workflow statuses and dispositions', () => {
    expect(DEFAULT_STATUSES).toEqual(['new', 'in_review', 'in_progress', 'waiting', 'done']);
    expect(DEFAULT_DISPOSITIONS).toEqual(['qualified', 'not_qualified', 'resolved', 'duplicate', 'spam']);
    expect(workflowOf({}).statuses).toEqual(DEFAULT_STATUSES);
    expect(workflowOf({ workflow: { statuses: ['a'] } }).statuses).toEqual(['a']);
  });

  it('works out when a form is closed', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    expect(closedState({ status: 'published', settings: {}, responseCount: 0 }, now)).toEqual({ closed: false });
    expect(closedState({ status: 'closed', settings: {}, responseCount: 0 }, now).closed).toBe(true);
    expect(closedState({ status: 'published', settings: { limits: { max_responses: 2 } }, responseCount: 2 }, now).closed).toBe(true);
    expect(closedState({ status: 'published', settings: { limits: { open_at: '2026-07-01T00:00:00Z' } }, responseCount: 0 }, now).closed).toBe(true);
    expect(closedState({ status: 'published', settings: { limits: { close_at: '2026-05-01T00:00:00Z' } }, responseCount: 0 }, now)).toEqual({
      closed: true,
      reason: 'ended',
    });
  });

  it('exposes only public settings', () => {
    const settings = {
      notify: { to: ['secret@example.com'] },
      pipeline: { steps: [{ id: 'w', type: 'webhook', config: { url: 'https://h.example', secret: 'shh' } }] },
      spam: { block_words: ['x'] },
      limits: { closed_message: 'See you next year', max_responses: 1 },
      save_and_continue: true,
    };
    const pub = publicSettings({ status: 'published', settings, responseCount: 1 }, { turnstileConfigured: true }, new Date());
    expect(pub).toEqual({ turnstile: true, closed: true, closed_message: 'See you next year', save_and_continue: true, partial_entries: false });
    expect(JSON.stringify(pub)).not.toMatch(/secret|shh|h\.example/);
    expect(publicSettings({ status: 'published', settings: { spam: { turnstile: false } }, responseCount: 0 }, { turnstileConfigured: true }, new Date()).turnstile).toBe(false);
    expect(publicSettings({ status: 'published', settings: {}, responseCount: 0 }, { turnstileConfigured: false }, new Date()).turnstile).toBe(false);
  });
});

describe('spam rules', () => {
  const now = 100_000;
  it('flags blocked emails and words and too-fast submissions', () => {
    expect(spamReason({}, { email: 'a@b.example', text: 'hi', startedAt: now - 10_000, now })).toBeNull();
    expect(spamReason({ block_emails: ['@spam.example'] }, { email: 'x@SPAM.example', text: '', startedAt: null, now })).toBe('blocked_email');
    expect(spamReason({ block_emails: ['bad@x.example'] }, { email: 'bad@x.example', text: '', startedAt: null, now })).toBe('blocked_email');
    expect(spamReason({ block_words: ['Casino'] }, { email: null, text: 'Best casino deals', startedAt: null, now })).toBe('blocked_word');
    expect(spamReason({}, { email: null, text: '', startedAt: now - 1000, now })).toBe('too_fast');
    expect(spamReason({ min_seconds: 0 }, { email: null, text: '', startedAt: now - 1000, now })).toBeNull();
    expect(spamReason({}, { email: null, text: '', startedAt: 'invalid', now })).toBe('invalid_start_token');
  });
});

describe('definitions for sites', () => {
  it('removes admin-only fields from fields and steps', () => {
    const pub = publicDefinition(def);
    expect(pub.fields.map((f) => f.key)).toEqual(['name', 'email', 'topic', 'utm_source']);
    expect(pub.steps![0]!.fields).toEqual(['name', 'email']);
    expect(def.fields).toHaveLength(5); // not mutated
  });

  it('finds the respondent email and name', () => {
    expect(respondentEmail(def, { email: 'ada@example.com' })).toBe('ada@example.com');
    expect(respondentEmail(def, {})).toBeNull();
    expect(respondentName(def, { name: 'Ada' })).toBe('Ada');
    const named: FormDefinition = { fields: [{ key: 'who', type: 'name' }] };
    expect(respondentName(named, { who: { first: 'Ada', last: 'Lovelace' } })).toBe('Ada Lovelace');
  });
});

describe('merge tags', () => {
  const data = { answers: { name: 'Ada & co', topic: 'catering' }, hidden: { utm_source: 'ads' }, score: 10, formName: 'Contact' };
  it('renders text, URLs (encoded) and endings', () => {
    expect(renderText('{form_name}: {name} ({topic}) {score} {hidden.utm_source}', def, data)).toBe('Contact: Ada & co (Catering) 10 ads');
    expect(renderUrl('https://x.example/t?n={name}&t={topic}', def, data)).toBe('https://x.example/t?n=Ada%20%26%20co&t=Catering');
    expect(renderEnding(def.endings![0]!, def, data)).toEqual({
      id: 'thanks',
      title: 'Thanks Ada & co!',
      message: 'About Catering',
      redirect_url: 'https://site.example/thanks?n=Ada%20%26%20co&t=Catering',
    });
    expect(renderEnding({ id: 'x' }, def, data)).toEqual({ id: 'x', title: null, message: null, redirect_url: null });
  });
});

describe('CSV', () => {
  it('escapes formula injection, quotes and newlines', () => {
    expect(csvCell('=1+1')).toBe(`"'=1+1"`);
    for (const c of ['+', '-', '@', '\t', '\r']) expect(csvCell(`${c}x`)).toBe(`"'${c}x"`);
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(-3)).toBe('-3');
    expect(csvCell(null)).toBe('');
  });

  it('writes a header and one row per submission with field labels', () => {
    const csv = toCsv(def, [
      {
        id: 's1',
        createdAt: new Date('2026-01-02T03:04:05Z'),
        status: 'new',
        disposition: null,
        assignee: null,
        tags: ['vip'],
        score: 10,
        spam: false,
        answers: { name: '=HYPERLINK("x")', email: 'a@b.example', topic: 'catering' },
        hidden: { utm_source: 'ads' },
        meta: { page_url: 'https://x.example/' },
      },
    ]);
    const [header, row] = csv.trim().split('\r\n');
    expect(header).toBe('id,created_at,status,disposition,assignee,tags,score,spam,Your name,Email,Topic,Internal notes,utm_source,page_url');
    expect(row).toContain(`"'=HYPERLINK(""x"")"`);
    expect(row).toContain('Catering');
    expect(row).toContain('vip');
  });
});

describe('webhook events', () => {
  it('include form submission events', () => {
    for (const e of ['form.submission.created', 'form.submission.updated'] as const) {
      expect(VALID_EVENTS).toContain(e);
      expect(PRISMA_TO_EVENT_STRING[EVENT_STRING_TO_PRISMA[e]]).toBe(e);
    }
  });
});

describe('webhook delivery headers', () => {
  it('sign with X-Loomwork-Signature and carry the event and delivery id (X-CMS-* kept for existing receivers)', async () => {
    const { generateWebhookHeaders, generateSignature } = await import('../../../src/modules/webhooks/signature.js');
    const h = generateWebhookHeaders('{"a":1}', 'form.submission.created', 'secret-secret-secret', 'job-42');
    expect(h['X-Loomwork-Event']).toBe('form.submission.created');
    expect(h['X-Loomwork-Delivery']).toBe('job-42');
    expect(h['X-Loomwork-Signature']).toBe(`sha256=${generateSignature('{"a":1}', Number(h['X-Loomwork-Timestamp']), 'secret-secret-secret')}`);
    expect(h['X-CMS-Signature']).toBe(h['X-Loomwork-Signature']);
    expect(generateWebhookHeaders('{}', 'x', null)['X-Loomwork-Signature']).toBeUndefined();
  });

  it('group every form event under form.all', async () => {
    const { EVENT_TO_ALL_EVENT } = await import('../../../src/modules/webhooks/webhooks.types.js');
    for (const e of VALID_EVENTS.filter((x) => x.startsWith('form.') && x !== 'form.all')) expect(EVENT_TO_ALL_EVENT[e]).toBe('form.all');
  });
});

describe('uploads', () => {
  it('recognizes images and PDF by content', async () => {
    const { sniffType } = await import('../../../src/modules/forms/uploads.js');
    expect(sniffType(Buffer.from('%PDF-1.4 ...'))).toBe('application/pdf');
    expect(sniffType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffType(Buffer.from('GIF89a......'))).toBe('image/gif');
    expect(sniffType(Buffer.from('RIFF....WEBPVP8 '))).toBe('image/webp');
    expect(sniffType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffType(Buffer.from('MZ executable'))).toBeNull();
    expect(sniffType(Buffer.from('GIF89a<html><script>alert(1)</script>'))).toBeNull();
  });
});

describe('clientIp', () => {
  it('prefers X-Loomwork-Visitor-IP, then left-most valid X-Forwarded-For, only for keyed requests', async () => {
    const { clientIp } = await import('../../../src/modules/forms/forms.routes.js');
    const req = (headers: Record<string, string>, query: Record<string, string> = {}) => ({ ip: '10.0.0.2', headers, query }) as never;
    expect(clientIp(req({ 'x-loomwork-visitor-ip': '198.51.100.9', 'x-forwarded-for': '203.0.113.7', authorization: 'Bearer k' }))).toBe('198.51.100.9');
    expect(clientIp(req({ 'x-loomwork-visitor-ip': 'not-an-ip', 'x-forwarded-for': '203.0.113.7, 10.0.0.1', authorization: 'Bearer k' }))).toBe('203.0.113.7');
    expect(clientIp(req({ 'x-forwarded-for': 'junk, 198.51.100.1' }, { auth_token: 'k' }))).toBe('198.51.100.1');
    expect(clientIp(req({ 'x-forwarded-for': '[2001:db8::1]', authorization: 'Bearer k' }))).toBe('2001:db8::1');
    expect(clientIp(req({ 'x-forwarded-for': 'junk', authorization: 'Bearer k' }))).toBe('10.0.0.2');
    expect(clientIp(req({ 'x-forwarded-for': '203.0.113.7' }))).toBe('10.0.0.2');
    expect(clientIp(req({ 'x-loomwork-visitor-ip': '203.0.113.1, 10.0.0.1', authorization: 'Bearer k' }))).toBe('10.0.0.2');
  });
});

describe('clientUserAgent', () => {
  it('uses X-Loomwork-Visitor-User-Agent only for keyed requests (sites submit server-to-server), else User-Agent', async () => {
    const { clientUserAgent } = await import('../../../src/modules/forms/forms.routes.js');
    const req = (headers: Record<string, string>, query: Record<string, string> = {}) => ({ ip: '10.0.0.2', headers, query }) as never;
    const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0';
    expect(clientUserAgent(req({ 'user-agent': 'node', 'x-loomwork-visitor-user-agent': firefox, authorization: 'Bearer k' }))).toBe(firefox);
    expect(clientUserAgent(req({ 'user-agent': 'node', 'x-loomwork-visitor-user-agent': firefox }, { auth_token: 'k' }))).toBe(firefox);
    // Without a key the header is anyone's to set: the connection's own User-Agent
    expect(clientUserAgent(req({ 'user-agent': 'curl/8', 'x-loomwork-visitor-user-agent': firefox }))).toBe('curl/8');
    expect(clientUserAgent(req({ 'user-agent': 'node', authorization: 'Bearer k' }))).toBe('node');
    expect(clientUserAgent(req({}))).toBeUndefined();
    expect(clientUserAgent(req({ 'x-loomwork-visitor-user-agent': 'x'.repeat(900), authorization: 'Bearer k' }))).toHaveLength(500);
  });
});
