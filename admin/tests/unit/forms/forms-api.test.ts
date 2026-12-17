import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormsApiError, formsApi, parseImportFile, proxyUrl, toExportFile, toSubmission } from '@/lib/forms/api';
import { describeEvent } from '@/lib/forms/events';
import { diffDefinitions } from '@/lib/forms/diff';
import { parseBulkOptions } from '@/components/forms/builder/inspector';
import { contactDef, makeForm, mockFetch } from './helpers';

describe('forms API client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('drops trailing slashes for the proxy (which adds them back)', () => {
    expect(proxyUrl('/')).toBe('/api/forms');
    expect(proxyUrl('/f1/submissions/?status=new')).toBe('/api/forms/f1/submissions?status=new');
  });

  it('normalizes snake_case submissions', () => {
    const s = toSubmission({ id: 's1', form_id: 'f1', answers: { a: 1 }, due_at: '2026-01-01', created_at: '2026-01-02', tags: ['x'], starred: true });
    expect(s).toMatchObject({ id: 's1', formId: 'f1', dueAt: '2026-01-01', createdAt: '2026-01-02', tags: ['x'], starred: true, read: false, status: 'new' });
  });

  it('turns 422 responses into errors with problems', async () => {
    mockFetch({ 'POST /api/forms/f1/publish': new Response(JSON.stringify({ code: 'VALIDATION_ERROR', message: 'Invalid form', details: { errors: ['topic: choices need options'] } }), { status: 422 }) });
    const err = await formsApi.publish('f1').catch((e) => e);
    expect(err).toBeInstanceOf(FormsApiError);
    expect(err.status).toBe(422);
    expect(err.problems).toEqual(['topic: choices need options']);
  });

  it('calls the documented admin paths', async () => {
    const fetch = mockFetch({
      'GET /api/forms': { data: [{ id: 'f1', key: 'contact', name: 'Contact', status: 'draft', response_count: 4 }] },
      'POST /api/forms/from-template': { data: { id: 'f2', key: 'quote', name: 'Quote' } },
      'POST /api/forms/f1/duplicate': { data: { id: 'f3', key: 'contact-copy', name: 'Contact copy' } },
      'GET /api/forms/templates': { data: [{ id: 'contact', name: 'Contact', definition: contactDef }] },
      'DELETE /api/forms/f1': null,
    });
    expect((await formsApi.list())[0]!.responseCount).toBe(4);
    await formsApi.fromTemplate('quote', { key: 'quote', name: 'Quote' });
    await formsApi.duplicate('f1');
    expect((await formsApi.templates())[0]!.definition.fields).toHaveLength(5);
    await formsApi.remove('f1');
    expect(fetch.mock.calls.map((c) => `${(c[1] as RequestInit).method ?? 'GET'} ${c[0]}`)).toEqual([
      'GET /api/forms',
      'POST /api/forms/from-template',
      'POST /api/forms/f1/duplicate',
      'GET /api/forms/templates',
      'DELETE /api/forms/f1',
    ]);
    expect(formsApi.exportUrl('f1', 'json', { status: 'new', page: 2 })).toBe('/api/forms/f1/export.json?status=new');
  });

  it('exports and re-imports a form file', () => {
    const file = JSON.stringify(toExportFile(makeForm()));
    expect(parseImportFile(file)).toMatchObject({ key: 'contact', name: 'Contact', definition: contactDef });
    expect(parseImportFile(JSON.stringify(contactDef)).definition).toEqual(contactDef);
    expect(() => parseImportFile('nope')).toThrow(/not valid JSON/);
    expect(() => parseImportFile('{"a":1}')).toThrow(/no form definition/);
  });
});

describe('helpers', () => {
  it('describes timeline events', () => {
    const ev = (type: string, data: Record<string, unknown> = {}) => describeEvent({ id: '1', type, actor: null, data, createdAt: '' });
    expect(ev('status_changed', { from: 'new', to: 'in_review' })).toBe('Status changed from new to in review');
    expect(ev('approved', { comment: 'ok' })).toBe('Approved: “ok”');
    expect(ev('tagged', { added: ['vip'] })).toBe('Tagged #vip');
    expect(ev('something_new')).toBe('Something new');
  });

  it('diffs definitions field by field', () => {
    const after = { ...contactDef, fields: [{ ...contactDef.fields[0]!, label: 'Full name' }, ...contactDef.fields.slice(1, 4)] };
    const d = diffDefinitions(contactDef, after);
    expect(d).toEqual(
      expect.arrayContaining([
        { kind: 'field', id: 'name', label: 'Full name', change: 'changed', props: [{ prop: 'label', before: 'Your name', after: 'Full name' }] },
        expect.objectContaining({ kind: 'field', id: 'total', change: 'removed' }),
      ])
    );
  });

  it('parses bulk-pasted options with values and scores', () => {
    expect(parseBulkOptions('Small\nLarge | big | 5\n\nLarge')).toEqual([
      { value: 'small', label: 'Small' },
      { value: 'big', label: 'Large', score: 5 },
      { value: 'large', label: 'Large' },
    ]);
  });
});
