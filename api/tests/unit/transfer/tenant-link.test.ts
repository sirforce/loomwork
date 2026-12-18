/** Spec 064 §7.3: the Admin UI vouches for which tenant an environment belongs to; a key holder cannot. */
import { describe, it, expect } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { namedTenant, signTenant, verifyTenantSignature } from '../../../src/modules/transfer/tenant-link.js';

const secret = 'a-provisioning-secret-for-tests';
const req = (headers: Record<string, string>) => ({ headers }) as unknown as FastifyRequest;
const prod = { NODE_ENV: 'production', PROVISIONING_SECRET: secret };

describe('tenant link', () => {
  it('believes a tenant signed for this environment', () => {
    const sig = signTenant('tenant-1', 'env-dev', secret);
    expect(namedTenant(req({ 'x-loomwork-tenant': 'tenant-1', 'x-loomwork-tenant-signature': sig }), 'env-dev', prod)).toBe('tenant-1');
  });

  it('not one signed for another environment, another tenant, long ago, or with another secret', () => {
    const sig = signTenant('tenant-1', 'env-dev', secret);
    expect(namedTenant(req({ 'x-loomwork-tenant': 'tenant-1', 'x-loomwork-tenant-signature': sig }), 'env-prod', prod)).toBeUndefined();
    expect(namedTenant(req({ 'x-loomwork-tenant': 'tenant-2', 'x-loomwork-tenant-signature': sig }), 'env-dev', prod)).toBeUndefined();
    expect(verifyTenantSignature('tenant-1', 'env-dev', signTenant('tenant-1', 'env-dev', secret, Date.now() - 6 * 60_000), secret)).toBe(false);
    expect(verifyTenantSignature('tenant-1', 'env-dev', signTenant('tenant-1', 'env-dev', 'another secret'), secret)).toBe(false);
  });

  it('in production an unsigned tenant is ignored: holding a write key is not enough', () => {
    expect(namedTenant(req({ 'x-loomwork-tenant': 'tenant-1' }), 'env-dev', prod)).toBeUndefined();
    expect(namedTenant(req({ 'x-loomwork-tenant': 'tenant-1' }), 'env-dev', { NODE_ENV: 'development' })).toBe('tenant-1');
    // A bad signature is refused everywhere
    expect(namedTenant(req({ 'x-loomwork-tenant': 'tenant-1', 'x-loomwork-tenant-signature': 't=1,v1=00' }), 'env-dev', { NODE_ENV: 'development' })).toBeUndefined();
  });

  it('needs an environment the Admin UI knows, and a plain id', () => {
    const sig = signTenant('tenant-1', 'env-dev', secret);
    expect(namedTenant(req({ 'x-loomwork-tenant': 'tenant-1', 'x-loomwork-tenant-signature': sig }), null, prod)).toBeUndefined();
    expect(namedTenant(req({ 'x-loomwork-tenant': 'tenant 1; drop' }), 'env-dev', { NODE_ENV: 'development' })).toBeUndefined();
  });
});
