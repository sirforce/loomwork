/**
 * The proxies compare the environment a page names (X-Loomwork-Environment) with the session's active one. A
 * mismatch, or a write that names none, is refused with 409 ENVIRONMENT_CHANGED and recorded.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const recordAudit = vi.fn(async () => {});
const findEnvironment = vi.fn();

vi.mock('../../../src/lib/audit/record', () => ({ recordAudit: (...a: unknown[]) => recordAudit(...(a as [])) }));
vi.mock('../../../src/lib/db', () => ({
  prisma: { environment: { findUnique: (...a: unknown[]) => findEnvironment(...a) } },
}));

import { environmentMismatch, refuseEnvironmentMismatch, checkProxyEnvironment } from '../../../src/lib/proxy-environment';
import { ENVIRONMENT_HEADER, ENVIRONMENT_CHANGED } from '../../../src/lib/proxy-fetch';

const request = (method: string, env?: string) =>
  new Request('http://localhost/api/cms/pages/', { method, headers: env ? { [ENVIRONMENT_HEADER]: env } : {} });

describe('environmentMismatch', () => {
  it('lets reads without the header through (server components, downloads, links)', () => {
    expect(environmentMismatch('GET', null, 'e-1')).toBeNull();
  });

  it('refuses writes without the header', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(environmentMismatch(method, null, 'e-1')).toBe('missing');
  });

  it('refuses reads and writes that name another environment', () => {
    expect(environmentMismatch('GET', 'e-2', 'e-1')).toBe('mismatch');
    expect(environmentMismatch('PUT', 'e-2', 'e-1')).toBe('mismatch');
  });

  it('passes reads and writes that name the active environment', () => {
    expect(environmentMismatch('GET', 'e-1', 'e-1')).toBeNull();
    expect(environmentMismatch('DELETE', 'e-1', 'e-1')).toBeNull();
  });

  it('treats an empty header as missing', () => {
    expect(environmentMismatch('POST', '', 'e-1')).toBe('missing');
    expect(environmentMismatch('GET', '  ', 'e-1')).toBeNull();
  });
});

describe('refuseEnvironmentMismatch', () => {
  beforeEach(() => {
    recordAudit.mockClear();
    findEnvironment.mockReset();
    findEnvironment.mockResolvedValue({ id: 'e-v', name: 'Production', tenant: { id: 't-v', name: 'Volta' } });
  });

  it('answers 409 ENVIRONMENT_CHANGED naming the environment the session is in now', async () => {
    const res = await refuseEnvironmentMismatch({
      proxy: 'commerce',
      method: 'PUT',
      path: ['settings'],
      requested: 'e-w',
      reason: 'mismatch',
      active: { tenantId: 't-v', environmentId: 'e-v' },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'You switched to Volta / Production in another tab. Reload to continue.',
      code: ENVIRONMENT_CHANGED,
      active: { tenant: { id: 't-v', name: 'Volta' }, environment: { id: 'e-v', name: 'Production' } },
    });
  });

  it('records the refusal as denied, against the environment the page named', async () => {
    await refuseEnvironmentMismatch({
      proxy: 'commerce',
      method: 'PUT',
      path: ['settings'],
      requested: 'e-w',
      reason: 'mismatch',
      active: { tenantId: 't-v', environmentId: 'e-v' },
    });
    expect(recordAudit).toHaveBeenCalledWith({
      action: 'admin.environment_mismatch',
      category: 'ADMIN',
      outcome: 'DENIED',
      resourceType: 'environment',
      resourceId: 'e-v',
      resourceName: 'Volta / Production',
      metadata: { proxy: 'commerce', method: 'PUT', path: '/settings', reason: 'mismatch', requested_environment: 'e-w' },
    });
  });

  it('explains a write that named no environment', async () => {
    const res = await refuseEnvironmentMismatch({
      proxy: 'cms',
      method: 'POST',
      path: ['pages', 'home'],
      requested: null,
      reason: 'missing',
      active: { tenantId: 't-v', environmentId: 'e-v' },
    });
    const body = await res.json();
    expect(body.code).toBe(ENVIRONMENT_CHANGED);
    expect(body.error).toBe(
      "This page didn't say which environment it's for, so nothing was saved. Reload to continue in Volta / Production."
    );
  });

  it('still refuses when the names cannot be read', async () => {
    findEnvironment.mockRejectedValue(new Error('db down'));
    const res = await refuseEnvironmentMismatch({
      proxy: 'forms',
      method: 'PATCH',
      path: ['f-1'],
      requested: 'e-w',
      reason: 'mismatch',
      active: { tenantId: 't-v', environmentId: 'e-v' },
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('You switched to another environment in another tab. Reload to continue.');
  });
});

describe('checkProxyEnvironment', () => {
  beforeEach(() => {
    recordAudit.mockClear();
    findEnvironment.mockResolvedValue({ id: 'e-1', name: 'Production', tenant: { id: 't-1', name: 'Wayfarer' } });
  });

  const active = { tenantId: 't-1', environmentId: 'e-1' };

  it('returns null when the request may go on', async () => {
    expect(await checkProxyEnvironment(request('GET'), 'GET', 'cms', ['pages'], active)).toBeNull();
    expect(await checkProxyEnvironment(request('POST', 'e-1'), 'POST', 'cms', ['pages'], active)).toBeNull();
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it('returns the 409 response otherwise', async () => {
    const res = await checkProxyEnvironment(request('POST'), 'POST', 'cms', ['pages'], active);
    expect(res?.status).toBe(409);
    const mismatch = await checkProxyEnvironment(request('GET', 'e-9'), 'GET', 'cms', ['pages'], active);
    expect(mismatch?.status).toBe(409);
    expect(recordAudit).toHaveBeenCalledTimes(2);
  });
});
