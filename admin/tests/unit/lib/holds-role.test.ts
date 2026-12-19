/**
 * `holdsRole` (spec 051) for every person, environment and role of the shared fixture: per-environment overrides
 * apply, super admins always hold a role, and a role in one tenant is no role in another.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../src/lib/db', async () => {
  const { accessPrisma } = await import('../../fixtures/access');
  return { prisma: accessPrisma() };
});

import { checkPermission, holdsRole } from '../../../src/lib/permissions';
import { ENVIRONMENTS, ENV_NAMES, PEOPLE, PERSON_NAMES, ROLES, effectiveRole, holds } from '../../fixtures/access';

const rows = PERSON_NAMES.flatMap((person) => ENV_NAMES.flatMap((env) => ROLES.map((role) => ({ person, env, role, expected: holds(effectiveRole(person, env), role) }))));

describe('holdsRole', () => {
  it.each(rows)('$person in $env, at least $role: $expected', async ({ person, env, role, expected }) => {
    const { id, tenantId } = ENVIRONMENTS[env];
    expect(await holdsRole(PEOPLE[person].id, tenantId, id, role)).toBe(expected);
  });

  it('covers every row of the fixture, and both answers', () => {
    expect(rows).toHaveLength(8 * 3 * 4);
    expect(rows.filter((r) => r.expected).length).toBeGreaterThan(20);
    expect(rows.filter((r) => !r.expected).length).toBeGreaterThan(20);
  });

  it('the fixture says what the handoff says', () => {
    expect(effectiveRole('aEditor', 'aDev')).toBe('EDITOR');
    expect(effectiveRole('aEditor', 'aProd')).toBe('VIEWER');
    expect(effectiveRole('bOwner', 'aDev')).toBeNull();
    expect(effectiveRole('bOwner', 'bDev')).toBe('OWNER');
    expect(effectiveRole('nobody', 'aDev')).toBeNull();
    expect(effectiveRole('demoVisitor', 'aProd')).toBe('VIEWER');
    expect(effectiveRole('superAdmin', 'bDev')).toBe('OWNER');
  });

  it('an environment of another tenant never borrows a role: tenant and environment must belong together', async () => {
    // A's Owner, asked about B's environment under A's tenant id, and the other way round
    expect(await holdsRole(PEOPLE.aOwner.id, 'tenant_b', 'env_b_dev', 'VIEWER')).toBe(false);
    expect(await holdsRole(PEOPLE.bOwner.id, 'tenant_a', 'env_a_dev', 'VIEWER')).toBe(false);
    // The Editor's override in A-Prod does not apply when another tenant is named with that environment
    expect(await holdsRole(PEOPLE.aEditor.id, 'tenant_b', 'env_a_prod', 'VIEWER')).toBe(false);
  });

  it('is false for missing or unknown ids', async () => {
    expect(await holdsRole('', 'tenant_a', 'env_a_dev', 'VIEWER')).toBe(false);
    expect(await holdsRole(PEOPLE.aOwner.id, '', 'env_a_dev', 'VIEWER')).toBe(false);
    expect(await holdsRole(PEOPLE.aOwner.id, 'tenant_a', '', 'VIEWER')).toBe(false);
    expect(await holdsRole('usr_does_not_exist', 'tenant_a', 'env_a_dev', 'VIEWER')).toBe(false);
  });

  it('checkPermission says when it allowed someone as a super admin', async () => {
    expect(await checkPermission(PEOPLE.superAdmin.id, 'tenant_b', 'env_b_dev', 'OWNER')).toEqual({ allowed: true, role: 'OWNER', superAdmin: true });
    expect(await checkPermission(PEOPLE.aOwner.id, 'tenant_a', 'env_a_dev', 'OWNER')).toMatchObject({ allowed: true, role: 'OWNER' });
    expect((await checkPermission(PEOPLE.aOwner.id, 'tenant_a', 'env_a_dev', 'OWNER')).superAdmin).toBeUndefined();
  });
});
