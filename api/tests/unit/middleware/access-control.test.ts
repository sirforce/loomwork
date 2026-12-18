import { describe, it, expect } from 'vitest';
import {
  accessControl,
  buildDataScope,
  applyScopeToQuery,
  preventParameterInjection,
  getRateLimit,
  rateLimits,
} from '../../../src/shared/middleware/access-control.js';

/**
 * Spec 035 is not wired into any route. The module fails closed so an accidental
 * import cannot trust JWT claims (including a forged isSuperAdmin).
 */
describe('Access Control (spec 035 stub)', () => {
  it('exposes the documented rate-limit presets', () => {
    expect(getRateLimit('read')).toEqual(rateLimits.read);
    expect(getRateLimit('write')).toEqual(rateLimits.write);
  });

  it('refuses to build a scope or apply one', () => {
    expect(() =>
      buildDataScope({
        tokenType: 'platform_admin',
        permissions: [],
        canAccessDrafts: true,
        canWrite: true,
      })
    ).toThrow(/not enabled/);
    expect(() => applyScopeToQuery({}, { includeDeleted: false, includeDrafts: false })).toThrow(/not enabled/);
    expect(() => preventParameterInjection({ a: 1 }, ['a'])).toThrow(/not enabled/);
  });

  it('fails closed when used as a preHandler', async () => {
    const handler = accessControl({ requireWrite: true });
    await expect(handler({} as never, {} as never, () => {})).rejects.toThrow(/not enabled/);
  });
});
