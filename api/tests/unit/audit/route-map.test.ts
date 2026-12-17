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
    expect(skipped.map(([key]) => key)).toEqual(['POST /v2/commerce/quote/']);
  });
});
