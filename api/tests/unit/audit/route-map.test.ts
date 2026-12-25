import { describe, it, expect } from 'vitest';
import { AUDIT_ROUTES, isAuditedRoute } from '../../../src/shared/audit/route-map.js';

describe('audit route map (spec 058 §7)', () => {
  it('classes a commerce quote as a read: mapped, with a reason, and not recorded', () => {
    expect(AUDIT_ROUTES['POST /v2/commerce/quote/']?.skip).toBe('read-only quote');
    expect(isAuditedRoute('POST', '/v2/commerce/quote/')).toBe(false);
  });

  it('still records checkouts and other mutations', () => {
    expect(isAuditedRoute('POST', '/v2/commerce/checkout/')).toBe(true);
    expect(isAuditedRoute('POST', '/v2/admin/backups/')).toBe(true);
  });

  it('only skips routes that give a reason', () => {
    const skipped = Object.entries(AUDIT_ROUTES).filter(([, spec]) => spec.skip !== undefined);
    for (const [, spec] of skipped) expect(spec.skip).toMatch(/\w{4,}/);
    // A read-only quote; presence heartbeats and leaves (spec 076), which change nothing and expire by themselves;
    // comparing two environments (spec 078), checking an item against its type and previewing a change to one (spec 079), which change nothing;
    // the Admin UI asking which environment a team preview link belongs to (spec 083), which changes nothing
    expect(skipped.map(([key]) => key).sort()).toEqual(['DELETE /v2/admin/collections/:id/presence/', 'DELETE /v2/admin/components/:key/presence/', 'DELETE /v2/admin/page-types/:id/presence/', 'DELETE /v2/content/:contentType/:contentId/presence/', 'POST /v2/admin/collections/:id/presence/', 'POST /v2/admin/collections/:id/preview/', 'POST /v2/admin/collections/:id/versions/:number/preview/', 'POST /v2/admin/components/:key/presence/', 'POST /v2/admin/components/:key/preview/', 'POST /v2/admin/components/:key/versions/:number/preview/', 'POST /v2/admin/page-types/:id/presence/', 'POST /v2/admin/page-types/:id/preview/', 'POST /v2/admin/page-types/:id/versions/:number/preview/', 'POST /v2/admin/sync/compare/', 'POST /v2/commerce/quote/', 'POST /v2/content/:contentType/:contentId/presence/', 'POST /v2/content/:contentType/:contentId/validate/', 'POST /v2/internal/preview-links/locate/']);
  });

  it('finds a route with or without its trailing slash, and keeps a skip either way', async () => {
    const { resolveAuditRoute } = await import('../../../src/shared/audit/route-map.js');
    for (const url of ['/v2/pages', '/v2/pages/']) expect(resolveAuditRoute('POST', url).action).toBe('content.page.created');
    for (const url of ['/v2/pages/:pageType/:slug/', '/v2/pages/:pageType/:slug']) expect(resolveAuditRoute('PATCH', url).action).toBe('content.page.updated');
    expect(resolveAuditRoute('POST', '/v2/nothing/here/').action).toBe('api.post');
    expect(isAuditedRoute('POST', '/v2/commerce/quote')).toBe(false);
    expect(isAuditedRoute('POST', '/v2/workflows/')).toBe(true);
  });
});
