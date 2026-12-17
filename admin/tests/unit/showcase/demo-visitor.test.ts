import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: { user: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({ isDemoVisitor: where.id === 'visitor' })) } },
}));

import { isDemoVisitor, visitorBlockReason, maskHeaders, MASK_HEADER, DEMO_BANNER_TEXT } from '../../../src/lib/demo-visitor';

describe('demo visitor rules (spec 058 §2)', () => {
  it('reads the flag from the user', async () => {
    expect(await isDemoVisitor('visitor')).toBe(true);
    expect(await isDemoVisitor('someone')).toBe(false);
    expect(await isDemoVisitor(undefined)).toBe(false);
  });

  it('asks the API for masked data only for visitors', () => {
    expect(maskHeaders(true)).toEqual({ [MASK_HEADER]: 'true' });
    expect(maskHeaders(false)).toEqual({});
    expect(MASK_HEADER).toBe('X-Loomwork-Mask-Personal-Data');
    expect(DEMO_BANNER_TEXT).toBe("You're signed in to the read-only demo. Personal data is masked.");
  });

  it('blocks every change', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(visitorBlockReason('cms', method, ['pages'])).toMatch(/read-only demo/);
      expect(visitorBlockReason('forms', method, ['f1', 'submissions'])).toMatch(/read-only demo/);
      expect(visitorBlockReason('commerce', method, ['orders', 'o1'])).toMatch(/read-only demo/);
    }
  });

  it('blocks exports', () => {
    expect(visitorBlockReason('forms', 'GET', ['f1', 'export.csv'])).toMatch(/export/i);
    expect(visitorBlockReason('forms', 'GET', ['f1', 'export.json'])).toMatch(/export/i);
    expect(visitorBlockReason('forms', 'GET', ['f1', 'export-form'])).toMatch(/export/i);
    expect(visitorBlockReason('commerce', 'GET', ['orders', 'export.csv'])).toMatch(/export/i);
    expect(visitorBlockReason('cms', 'GET', ['bulk', 'b1', 'download'])).toMatch(/export/i);
  });

  it('blocks keys, webhooks, backups, settings and credentials', () => {
    for (const path of [['admin', 'tokens'], ['admin', 'webhooks'], ['admin', 'webhooks', 'w1', 'deliveries'], ['admin', 'backups'], ['admin', 'export'], ['admin', 'audit'], ['admin', 'commerce', 'settings']]) {
      expect(visitorBlockReason('cms', 'GET', path)).not.toBeNull();
    }
    expect(visitorBlockReason('commerce', 'GET', ['settings'])).not.toBeNull();
    expect(visitorBlockReason('commerce', 'GET', ['providers', 'stripe'])).not.toBeNull();
  });

  it('lets visitors read content, schemas, forms, entries and orders', () => {
    expect(visitorBlockReason('cms', 'GET', ['pages'])).toBeNull();
    expect(visitorBlockReason('cms', 'GET', ['admin', 'page-types'])).toBeNull();
    expect(visitorBlockReason('cms', 'GET', ['admin', 'collections'])).toBeNull();
    expect(visitorBlockReason('forms', 'GET', [])).toBeNull();
    expect(visitorBlockReason('forms', 'GET', ['f1', 'submissions'])).toBeNull();
    expect(visitorBlockReason('forms', 'GET', ['f1', 'report'])).toBeNull();
    expect(visitorBlockReason('commerce', 'GET', ['orders'])).toBeNull();
    expect(visitorBlockReason('commerce', 'GET', ['orders', 'o1'])).toBeNull();
  });
});
