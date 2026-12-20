import type { ApiKey } from '@prisma/client';

export type IssuedKeyRecord = ApiKey & { createdBy: { name: string | null; email: string } | null };
import { prisma } from './db';
import { seal, open } from './secret-box';
import { generateKey, hashKey, keyPrefix, isValidKeyFormat, type KeyType } from './key-format';
import {
  isProvisioningEnabled,
  provisionOrganization,
  registerToken,
  revokeToken,
  applySiteDefaults,
} from './cms-provisioning';

/**
 * Environment API keys (spec 049). Every key is stored hashed (for lookups)
 * and sealed (so the Admin UI's CMS proxy can use it), and is registered with
 * the CMS API under the environment's organization.
 */

export interface IssueKeyOptions {
  environmentId: string;
  type: KeyType;
  name: string;
  /** Explicit key value (platform-admin migration); generated when omitted. */
  key?: string;
  createdById?: string | undefined;
  role?: 'PRIMARY' | 'SECONDARY';
  primaryKeyId?: string | undefined;
  expiresAt?: Date | undefined;
  gracePeriodDays?: number | undefined;
}

export async function issueEnvironmentKey(
  options: IssueKeyOptions
): Promise<{ key: string; record: IssuedKeyRecord }> {
  const key = options.key ?? generateKey(options.type);
  if (!isValidKeyFormat(key)) {
    throw new Error('Invalid key format. Key must match: cms_{read|write}_{32 lowercase hex chars}');
  }

  const record = await prisma.apiKey.create({
    data: {
      name: options.name,
      keyHash: hashKey(key),
      keyPrefix: keyPrefix(key),
      keyEncrypted: seal(key),
      type: options.type,
      environmentId: options.environmentId,
      ...(options.role && { role: options.role }),
      ...(options.primaryKeyId && { primaryKeyId: options.primaryKeyId }),
      ...(options.expiresAt && { expiresAt: options.expiresAt }),
      ...(options.gracePeriodDays !== undefined && { gracePeriodDays: options.gracePeriodDays }),
      ...(options.createdById && { createdById: options.createdById }),
    },
    include: {
      createdBy: {
        select: {
          name: true,
          email: true,
        },
      },
    },
  });

  if (isProvisioningEnabled()) {
    await registerToken(options.environmentId, {
      token: key,
      type: options.type,
      name: options.name,
      ...(options.expiresAt && { expires_at: options.expiresAt.toISOString() }),
    });
  }

  return { key, record };
}

export async function revokeEnvironmentKey(key: { environmentId: string; keyHash: string }): Promise<void> {
  if (isProvisioningEnabled()) {
    await revokeToken(key.environmentId, key.keyHash);
  }
}

/**
 * Make sure the environment has an organization in the CMS API and a working
 * default read and write key. Safe to call repeatedly.
 */
export async function provisionEnvironment(environmentId: string): Promise<void> {
  const environment = await prisma.environment.findUnique({
    where: { id: environmentId },
    include: { tenant: { select: { name: true, slug: true } } },
  });
  if (!environment) throw new Error(`Environment ${environmentId} not found`);

  if (isProvisioningEnabled()) {
    await provisionOrganization(environmentId, {
      name: `${environment.tenant.name} / ${environment.name}`,
      slug: `${environment.tenant.slug}-${environment.slug}`,
      tenant_slug: environment.tenant.slug,
      environment_slug: environment.slug,
      tenant_id: environment.tenantId,
    });
    // Only production should be indexed by search engines (spec 039); the API
    // can't tell environments apart, so set noindex for the others here
    if (environment.type !== 'PRODUCTION') {
      await applySiteDefaults(environmentId, { noindex: true });
    }
  }

  const usable = await prisma.apiKey.findMany({
    where: { environmentId, status: 'ACTIVE', keyEncrypted: { not: null } },
    select: { type: true, name: true, keyEncrypted: true, expiresAt: true },
  });

  // Make sure the API knows every usable key (registration is idempotent), so
  // provisioning also repairs an API database that was reset or restored
  if (isProvisioningEnabled()) {
    for (const key of usable) {
      await registerToken(environmentId, {
        token: open(key.keyEncrypted!),
        type: key.type,
        name: key.name,
        ...(key.expiresAt && { expires_at: key.expiresAt.toISOString() }),
      });
    }
  }

  for (const type of ['READ', 'WRITE'] as const) {
    if (!usable.some((k) => k.type === type)) {
      await issueEnvironmentKey({
        environmentId,
        type,
        name: type === 'READ' ? 'Default Read Key' : 'Default Write Key',
      });
    }
  }
}

/** The plaintext key the CMS proxy should use for an environment, or null. */
export async function getProxyKey(environmentId: string, type: KeyType): Promise<string | null> {
  const record = await prisma.apiKey.findFirst({
    where: {
      environmentId,
      type,
      status: 'ACTIVE',
      keyEncrypted: { not: null },
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    orderBy: [{ role: 'asc' }, { createdAt: 'desc' }], // PRIMARY before SECONDARY
    select: { keyEncrypted: true },
  });
  return record?.keyEncrypted ? open(record.keyEncrypted) : null;
}
