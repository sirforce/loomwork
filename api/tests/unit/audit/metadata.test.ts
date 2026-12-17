import { describe, it, expect } from 'vitest';
import { sanitizeMetadata, describeBody } from '../../../src/shared/audit/metadata.js';

describe('audit metadata (spec 056): names and counts, never values', () => {
  it('records the field names of a request body, not their values', () => {
    const meta = describeBody({ title: 'Secret launch plan', fields: { headline: 'Big news', body: '<p>x</p>' } });
    expect(meta).toEqual({ fields: ['fields', 'fields.body', 'fields.headline', 'title'] });
    expect(JSON.stringify(meta)).not.toContain('Secret launch plan');
    expect(JSON.stringify(meta)).not.toContain('Big news');
  });

  it('counts arrays instead of listing them', () => {
    const meta = describeBody({ items: [{ id: 1 }, { id: 2 }, { id: 3 }], action: 'publish' });
    expect(meta).toEqual({ fields: ['action', 'items'], counts: { items: 3 } });
  });

  it('records nothing for empty or non-object bodies', () => {
    expect(describeBody(undefined)).toEqual({});
    expect(describeBody('raw text')).toEqual({});
    expect(describeBody(Buffer.from('file'))).toEqual({});
  });

  it('drops secret-looking keys and long strings from handler metadata', () => {
    const meta = sanitizeMetadata({
      version: 4,
      password: 'hunter2hunter2',
      apiKey: 'cms_write_0123456789abcdef0123456789abcdef',
      nested: { token: 'abc', count: 2, authorization: 'Bearer x' },
      note: 'x'.repeat(500),
      leaked: 'cms_read_0123456789abcdef0123456789abcdef',
    });
    const json = JSON.stringify(meta);
    expect(meta.version).toBe(4);
    expect(json).not.toContain('hunter2');
    expect(json).not.toContain('cms_write_');
    expect(json).not.toContain('cms_read_');
    expect(json).not.toContain('Bearer');
    expect((meta.nested as Record<string, unknown>).count).toBe(2);
    expect(String(meta.note).length).toBeLessThanOrEqual(200);
  });
});
