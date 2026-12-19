import { describe, it, expect } from 'vitest';
import {
  HIDDEN,
  maskName,
  maskEmail,
  maskPhone,
  maskIp,
  maskAnswers,
  maskSubmission,
  maskLegacySubmission,
  maskSubmissionEvent,
  maskReport,
  maskOrder,
  maskAuditEvent,
} from '../../../src/shared/privacy/mask.js';

describe('masking primitives (spec 058 §2)', () => {
  it('keeps the first letter of each name part', () => {
    expect(maskName('Ada Lovelace')).toBe('A••• L•••');
    expect(maskName('  émile  zola ')).toBe('é••• z•••');
    expect(maskName('')).toBe('');
    expect(maskName(null)).toBeNull();
  });

  it('keeps the first letters of an email and its top-level domain', () => {
    expect(maskEmail('ada@example.com')).toBe('a•••@e•••.com');
    expect(maskEmail('bob.smith@mail.example.co.uk')).toBe('b•••@m•••.uk');
    expect(maskEmail('not an email')).toBe(HIDDEN);
    expect(maskEmail(null)).toBeNull();
  });

  it('keeps the last two digits of a phone number', () => {
    expect(maskPhone('+1 (555) 123-4567')).toBe('+• (•••) •••-••67');
    expect(maskPhone('42')).toBe('••');
  });

  it('keeps only the first part of an IP', () => {
    expect(maskIp('203.0.113.42')).toBe('203.•.•.•');
    expect(maskIp('2001:db8::1')).toBe('2001:•');
    expect(maskIp(null)).toBeNull();
  });

  it('says text answers are hidden', () => {
    expect(HIDDEN).toBe('[hidden in the demo]');
  });
});

describe('answers', () => {
  const types = { email: 'email', phone: 'phone', full_name: 'name', message: 'long_text', topic: 'single_choice', guests: 'number', when: 'date', tags: 'multi_choice', ok: 'consent' };

  it('masks by field type and keeps choices, numbers and dates', () => {
    const out = maskAnswers(
      { email: 'ada@example.com', phone: '555 0199', full_name: 'Ada Lovelace', message: 'Call me', topic: 'catering', guests: 12, when: '2026-12-24', tags: ['a', 'b'], ok: true },
      types
    );
    expect(out).toEqual({ email: 'a•••@e•••.com', phone: '••• ••99', full_name: 'A••• L•••', message: HIDDEN, topic: 'catering', guests: 12, when: '2026-12-24', tags: ['a', 'b'], ok: true });
  });

  it('masks name objects and addresses', () => {
    expect(maskAnswers({ n: { first: 'Ada', last: 'Lovelace' }, a: { line1: '1 Main St', city: 'Paris', country: 'FR' } }, { n: 'name', a: 'address' })).toEqual({
      n: { first: 'A•••', last: 'L•••' },
      a: { line1: HIDDEN, city: HIDDEN, country: 'FR' },
    });
  });

  it('treats text fields keyed like names as names', () => {
    expect(maskAnswers({ name: 'Ada Lovelace', first_name: 'Ada' }, { name: 'short_text' })).toEqual({ name: 'A••• L•••', first_name: 'A•••' });
  });

  it('hides unknown text but still recognises emails, and keeps numbers', () => {
    expect(maskAnswers({ x: 'free text', y: 'z@q.org', n: 3, b: false }, {})).toEqual({ x: HIDDEN, y: 'z•••@q•••.org', n: 3, b: false });
  });
});

describe('records', () => {
  it('masks a submission', () => {
    const s = maskSubmission(
      {
        id: 's1', form_id: 'f1', name: 'Ada Lovelace', email: 'ada@example.com', message: 'Hello', answers: { email: 'ada@example.com', note: 'hi' },
        fields: { company: 'Analytical Engines' }, hidden: { utm: 'x' }, meta: { referrer: 'https://x.example/' }, assignee: 'staff@example.com', status: 'new', page_url: 'https://coffee.loomwork.link/contact/',
      },
      { email: 'email', note: 'long_text' }
    );
    expect(s).toMatchObject({
      id: 's1', name: 'A••• L•••', email: 'a•••@e•••.com', message: HIDDEN, answers: { email: 'a•••@e•••.com', note: HIDDEN },
      fields: { company: HIDDEN }, hidden: { utm: HIDDEN }, assignee: 's•••@e•••.com', status: 'new', page_url: 'https://coffee.loomwork.link/contact/',
    });
    expect(JSON.stringify(s)).not.toMatch(/Lovelace|ada@|Analytical|Hello/);
  });

  it('masks a spec-052 submission and an empty message stays empty', () => {
    expect(maskLegacySubmission({ id: 'a', name: null, email: 'e@x.io', message: '', fields: {} })).toEqual({ id: 'a', name: null, email: 'e•••@x•••.io', message: '', fields: {} });
  });

  it('masks a timeline event', () => {
    const e = maskSubmissionEvent({ id: 'e', type: 'note_added', actor: 'staff@example.com', data: { body: 'Called Ada at 555', to: ['ada@example.com'] }, created_at: 'x' });
    expect(e).toEqual({ id: 'e', type: 'note_added', actor: 's•••@e•••.com', data: { body: HIDDEN, to: ['a•••@e•••.com'] }, created_at: 'x' });
  });

  it('masks recent text answers in a report', () => {
    const r = maskReport({ totals: { all: 2 }, fields: [{ key: 'm', recent: [{ value: 'secret', at: 't' }] }, { key: 'c', counts: { a: 1 } }] });
    expect(r).toEqual({ totals: { all: 2 }, fields: [{ key: 'm', recent: [{ value: HIDDEN, at: 't' }] }, { key: 'c', counts: { a: 1 } }] });
  });

  it('masks an order but keeps lines and totals', () => {
    const o = maskOrder({
      id: 'o1', email: 'ada@example.com', name: 'Ada Lovelace', notes: 'Leave at door', total: 1200, lines: [{ sku: 'BEAN', quantity: 1 }],
      shipping_address: { name: 'Ada Lovelace', line1: '1 Main', city: 'Paris', postal_code: '75001', country: 'FR', phone: '+33 1 23 45 67 89' },
      events: [{ type: 'paid', actor: 'stripe', data: { email: 'ada@example.com' } }],
    });
    expect(o).toMatchObject({
      email: 'a•••@e•••.com', name: 'A••• L•••', notes: HIDDEN, total: 1200, lines: [{ sku: 'BEAN', quantity: 1 }],
      shipping_address: { name: 'A••• L•••', line1: HIDDEN, city: HIDDEN, postal_code: HIDDEN, country: 'FR', phone: '+•• • •• •• •• 89' },
      events: [{ type: 'paid', actor: 'stripe', data: { email: 'a•••@e•••.com' } }],
    });
  });

  it('masks emails and IPs in an audit event', () => {
    const a = maskAuditEvent({
      id: '1', actor: { type: 'user', id: null, label: 'owner@example.com' }, action: 'people.user.invited',
      resource: { type: 'user', id: 'u', name: 'new@example.com' }, request: { ip: '203.0.113.9', user_agent: 'UA', path: '/v2/x' }, metadata: { invited: 'new@example.com', count: 2 },
    });
    expect(a).toMatchObject({
      actor: { label: 'o•••@e•••.com' }, resource: { name: 'n•••@e•••.com' }, request: { ip: '203.•.•.•', user_agent: 'UA' }, metadata: { invited: 'n•••@e•••.com', count: 2 },
    });
  });
});

describe('people in workflow, bulk and preview responses (spec 051)', () => {
  it('masks every address and what reviewers wrote, at any depth, and leaves the rest', async () => {
    const { maskPeople } = await import('../../../src/shared/privacy/mask.js');
    const masked = maskPeople({
      data: [{
        id: 'x1', status: 'in_progress', assigned_to: { id: 'usr_1', email: 'ana@example.com' }, started_by: { type: 'admin_user', id: 'usr_2', email: 'ben@example.com' },
        history: [{ actor: { type: 'api_key', id: 'tok', label: 'cms_write_ab' }, comment: 'Ask Dana' }, { actor: { email: 'cy@example.com' }, comment: null }],
        allowed_emails: ['r@partner.test'], views: [{ viewer_email: 'r@partner.test', feedback_comment: 'Call 555' }, { viewer_email: null, feedback_comment: null }],
      }],
      meta: { count: 1 },
    });
    const text = JSON.stringify(masked);
    for (const hidden of ['ana@', 'ben@', 'cy@', 'r@partner', 'Ask Dana', 'Call 555']) expect(text).not.toContain(hidden);
    expect(masked.data[0]).toMatchObject({ id: 'x1', status: 'in_progress', assigned_to: { id: 'usr_1' }, history: [{ actor: { label: 'cms_write_ab' } }, { comment: null }] });
    expect(masked.data[0]!.views[1]).toEqual({ viewer_email: null, feedback_comment: null });
    expect(masked.meta).toEqual({ count: 1 });
  });
});
