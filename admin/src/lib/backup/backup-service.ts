import { createHash, randomUUID } from 'crypto';
import { prisma } from '@/lib/db';
import type { BackupLevel as PrismaBackupLevel, Prisma } from '@prisma/client';

// ============================================================================
// Types
// ============================================================================

export type BackupLevel = 'ENVIRONMENT' | 'TENANT' | 'PLATFORM';

export interface BackupManifest {
  id: string;
  version: string;
  format: string;
  level: BackupLevel;
  tenantId?: string;
  tenantSlug?: string;
  environmentId?: string;
  environmentSlug?: string;
  createdAt: string;
  createdBy: {
    id: string;
    email: string;
    type: 'user' | 'system';
  };
  counts: {
    pages: number;
    posts: number;
    collectionItems: number;
    media: number;
    users?: number;
    tenants?: number;
    auditLogs?: number;
  };
  checksums: {
    manifest: string;
    content: string;
    admin?: string;
    media?: string;
    total: string;
  };
  options: {
    includeMedia: boolean;
    includeAuditLogs: boolean;
    mediaStorageType: 'inline' | 'urls-only';
  };
}

export interface CreateManifestOptions {
  level: BackupLevel;
  tenantId?: string;
  tenantSlug?: string;
  environmentId?: string;
  environmentSlug?: string;
  createdBy: {
    id: string;
    email: string;
    type: 'user' | 'system';
  };
  counts: {
    pages: number;
    posts: number;
    collectionItems: number;
    media: number;
    users?: number;
    tenants?: number;
    auditLogs?: number;
  };
  options: {
    includeMedia: boolean;
    includeAuditLogs: boolean;
    mediaStorageType: 'inline' | 'urls-only';
  };
}

export interface BackupValidation {
  valid: boolean;
  warnings: string[];
  errors: string[];
  checksumValid: boolean;
  versionCompatible: boolean;
  manifest: BackupManifest;
}

export interface RestoreOptions {
  validateOnly?: boolean;
  force?: boolean;
  skipChecksumValidation?: boolean;
}

export interface BackupResult {
  id: string;
  filename: string;
  size: number;
  manifest: BackupManifest;
}

export interface RestoreResult {
  success: boolean;
  validation: BackupValidation;
  message: string;
}

// ============================================================================
// Constants
// ============================================================================

const PLATFORM_VERSION = process.env.npm_package_version || '1.0.0';
const FORMAT_VERSION = '1.0';

// ============================================================================
// Manifest Creation
// ============================================================================

export function createBackupManifest(options: CreateManifestOptions): BackupManifest {
  return {
    id: randomUUID(),
    version: PLATFORM_VERSION,
    format: FORMAT_VERSION,
    level: options.level,
    tenantId: options.tenantId,
    tenantSlug: options.tenantSlug,
    environmentId: options.environmentId,
    environmentSlug: options.environmentSlug,
    createdAt: new Date().toISOString(),
    createdBy: options.createdBy,
    counts: options.counts,
    checksums: {
      manifest: '',
      content: '',
      total: '',
    },
    options: options.options,
  };
}

// ============================================================================
// Checksum Calculation
// ============================================================================

export function calculateChecksum(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

export function calculateManifestChecksum(manifest: BackupManifest): string {
  const manifestForHash = { ...manifest, checksums: {} };
  return calculateChecksum(JSON.stringify(manifestForHash));
}

// ============================================================================
// Filename Formatting
// ============================================================================

export function formatBackupFilename(level: BackupLevel, slug?: string): string {
  const timestamp = Date.now();

  switch (level) {
    case 'ENVIRONMENT':
      return `backup-env-${slug}-${timestamp}.cms.zip`;
    case 'TENANT':
      return `backup-tenant-${slug}-${timestamp}.cms.zip`;
    case 'PLATFORM':
      return `backup-platform-${timestamp}.cms.zip`;
  }
}

// ============================================================================
// Manifest Parsing
// ============================================================================

export function parseBackupManifest(json: string): BackupManifest | null {
  try {
    const parsed = JSON.parse(json);

    // Validate required fields
    if (
      !parsed.id ||
      !parsed.version ||
      !parsed.format ||
      !parsed.level ||
      !parsed.createdAt ||
      !parsed.createdBy ||
      !parsed.counts
    ) {
      return null;
    }

    return parsed as BackupManifest;
  } catch {
    return null;
  }
}

// ============================================================================
// Version Compatibility
// ============================================================================

export function isVersionCompatible(
  backupVersion: string,
  currentVersion: string
): boolean {
  const parseVersion = (v: string) => {
    const [major, minor, patch] = v.split('.').map(Number);
    return { major: major || 0, minor: minor || 0, patch: patch || 0 };
  };

  const backup = parseVersion(backupVersion);
  const current = parseVersion(currentVersion);

  // Same major version and backup version <= current version
  if (backup.major !== current.major) {
    return false;
  }

  // Compare as numbers: major.minor.patch
  const backupNum = backup.major * 10000 + backup.minor * 100 + backup.patch;
  const currentNum = current.major * 10000 + current.minor * 100 + current.patch;

  return backupNum <= currentNum;
}

// ============================================================================
// Backup Validation
// ============================================================================

export function validateBackup(
  manifest: BackupManifest,
  calculatedChecksum: string,
  currentVersion: string
): BackupValidation {
  const warnings: string[] = [];
  const errors: string[] = [];

  // Check required fields
  if (!manifest.id || !manifest.level || !manifest.createdAt) {
    errors.push('Invalid manifest: missing required fields');
  }

  // Verify checksum
  const checksumValid = manifest.checksums.total === calculatedChecksum;
  if (!checksumValid) {
    errors.push(
      `Checksum mismatch: file may be corrupted or altered. ` +
        `Expected: ${manifest.checksums.total}, Got: ${calculatedChecksum}`
    );
  }

  // Check version compatibility
  const versionCompatible = isVersionCompatible(manifest.version, currentVersion);

  if (!versionCompatible) {
    const backupMajor = parseInt(manifest.version.split('.')[0], 10);
    const currentMajor = parseInt(currentVersion.split('.')[0], 10);

    if (backupMajor > currentMajor || manifest.version > currentVersion) {
      errors.push(
        `Backup was created with a newer version (${manifest.version}). ` +
          `Current version is ${currentVersion}. ` +
          `Please upgrade the platform before restoring.`
      );
    } else {
      warnings.push(
        `Backup was created with an older version (${manifest.version}). ` +
          `Some data may not restore correctly. Current version: ${currentVersion}`
      );
    }
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
    checksumValid,
    versionCompatible,
    manifest,
  };
}

// ============================================================================
// Restore Target Validation
// ============================================================================

export function validateRestoreTarget(
  backupLevel: BackupLevel,
  targetLevel: BackupLevel | 'SELECTIVE'
): boolean {
  if (backupLevel === 'PLATFORM') {
    return targetLevel === 'PLATFORM' || targetLevel === 'SELECTIVE';
  }

  return backupLevel === targetLevel;
}

// ============================================================================
// Data Export Functions
// ============================================================================

export async function exportTenantMembers(tenantId: string) {
  const members = await prisma.tenantMember.findMany({
    where: { tenantId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
          // Explicitly exclude sensitive fields
        },
      },
    },
  });

  return members.map((m) => ({
    id: m.id,
    userId: m.userId,
    tenantId: m.tenantId,
    role: m.role,
    createdAt: m.createdAt.toISOString(),
    user: {
      id: m.user.id,
      email: m.user.email,
      name: m.user.name,
      image: m.user.image,
    },
  }));
}

export async function exportApiKeyMetadata(tenantId: string) {
  const environments = await prisma.environment.findMany({
    where: { tenantId },
    select: { id: true },
  });

  const envIds = environments.map((e) => e.id);

  const keys = await prisma.apiKey.findMany({
    where: { environmentId: { in: envIds } },
    select: {
      id: true,
      name: true,
      type: true,
      keyPrefix: true,
      environmentId: true,
      createdAt: true,
      expiresAt: true,
      // Explicitly exclude keyHash
    },
  });

  return keys.map((k) => ({
    id: k.id,
    name: k.name,
    type: k.type,
    keyPrefix: k.keyPrefix,
    environmentId: k.environmentId,
    createdAt: k.createdAt.toISOString(),
    expiresAt: k.expiresAt?.toISOString() || null,
  }));
}

export async function exportAuditLogs(
  tenantId: string,
  environmentId?: string,
  limit?: number
) {
  const logs = await prisma.auditLog.findMany({
    where: {
      tenantId,
      ...(environmentId && { environmentId }),
    },
    orderBy: { timestamp: 'desc' },
    take: limit || 10000,
  });

  return logs.map((log) => ({
    id: log.id,
    timestamp: log.timestamp.toISOString(),
    actorType: log.actorType,
    actorId: log.actorId,
    actorEmail: log.actorEmail,
    action: log.action,
    category: log.category,
    outcome: log.outcome,
    resourceType: log.resourceType,
    resourceId: log.resourceId,
    metadata: log.metadata,
  }));
}

// ============================================================================
// Backup Creation
// ============================================================================

export async function createEnvironmentBackup(
  tenantId: string,
  environmentId: string,
  userId: string,
  options: {
    includeMedia?: boolean;
    includeAuditLogs?: boolean;
    mediaStorageType?: 'inline' | 'urls-only';
  } = {}
): Promise<BackupResult> {
  // Fetch environment with tenant
  const environment = await prisma.environment.findUnique({
    where: { id: environmentId },
    include: { tenant: true },
  });

  if (!environment || environment.tenantId !== tenantId) {
    throw new Error('Environment not found');
  }

  // Get user email for manifest
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });

  // Create manifest
  const manifest = createBackupManifest({
    level: 'ENVIRONMENT',
    tenantId,
    tenantSlug: environment.tenant.slug,
    environmentId,
    environmentSlug: environment.slug,
    createdBy: {
      id: userId,
      email: user?.email || 'unknown',
      type: 'user',
    },
    counts: {
      pages: 0, // Would come from CMS database
      posts: 0,
      collectionItems: 0,
      media: 0,
    },
    options: {
      includeMedia: options.includeMedia || false,
      includeAuditLogs: options.includeAuditLogs || false,
      mediaStorageType: options.mediaStorageType || 'urls-only',
    },
  });

  // Calculate checksums
  const contentJson = JSON.stringify({ pages: [], posts: [], collections: [], media: [] });
  manifest.checksums.content = calculateChecksum(contentJson);
  manifest.checksums.manifest = calculateManifestChecksum(manifest);
  manifest.checksums.total = calculateChecksum(JSON.stringify(manifest) + contentJson);

  // Generate filename
  const filename = formatBackupFilename('ENVIRONMENT', environment.slug);

  // Store backup record
  const backup = await prisma.backup.create({
    data: {
      id: manifest.id,
      level: 'ENVIRONMENT' as PrismaBackupLevel,
      tenantId,
      environmentId,
      filename,
      size: Buffer.byteLength(contentJson),
      manifest: manifest as unknown as Prisma.InputJsonValue,
      createdById: userId,
    },
  });

  return {
    id: backup.id,
    filename,
    size: backup.size,
    manifest,
  };
}

export async function createTenantBackup(
  tenantId: string,
  userId: string,
  options: {
    includeMedia?: boolean;
    includeAuditLogs?: boolean;
    mediaStorageType?: 'inline' | 'urls-only';
  } = {}
): Promise<BackupResult> {
  // Fetch tenant with environments
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { environments: true },
  });

  if (!tenant) {
    throw new Error('Tenant not found');
  }

  // Get user email
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });

  // Export members
  const members = await exportTenantMembers(tenantId);

  // Create manifest
  const manifest = createBackupManifest({
    level: 'TENANT',
    tenantId,
    tenantSlug: tenant.slug,
    createdBy: {
      id: userId,
      email: user?.email || 'unknown',
      type: 'user',
    },
    counts: {
      pages: 0,
      posts: 0,
      collectionItems: 0,
      media: 0,
      users: members.length,
    },
    options: {
      includeMedia: options.includeMedia || false,
      includeAuditLogs: options.includeAuditLogs || false,
      mediaStorageType: options.mediaStorageType || 'urls-only',
    },
  });

  // Calculate checksums
  const contentJson = JSON.stringify({
    tenant: { name: tenant.name, slug: tenant.slug, settings: tenant.settings },
    environments: tenant.environments,
    members,
    content: {},
  });
  manifest.checksums.content = calculateChecksum(contentJson);
  manifest.checksums.manifest = calculateManifestChecksum(manifest);
  manifest.checksums.total = calculateChecksum(JSON.stringify(manifest) + contentJson);

  // Generate filename
  const filename = formatBackupFilename('TENANT', tenant.slug);

  // Store backup record
  const backup = await prisma.backup.create({
    data: {
      id: manifest.id,
      level: 'TENANT' as PrismaBackupLevel,
      tenantId,
      filename,
      size: Buffer.byteLength(contentJson),
      manifest: manifest as unknown as Prisma.InputJsonValue,
      createdById: userId,
    },
  });

  return {
    id: backup.id,
    filename,
    size: backup.size,
    manifest,
  };
}

export async function createPlatformBackup(
  userId: string,
  options: {
    includeMedia?: boolean;
    includeAuditLogs?: boolean;
    mediaStorageType?: 'inline' | 'urls-only';
  } = {}
): Promise<BackupResult> {
  // Verify super admin
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, isSuperAdmin: true },
  });

  if (!user?.isSuperAdmin) {
    throw new Error('Super admin required');
  }

  // Get all tenants
  const tenants = await prisma.tenant.findMany({
    include: { environments: true },
  });

  // Get all users
  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      isSuperAdmin: true,
      isActive: true,
    },
  });

  // Create manifest
  const manifest = createBackupManifest({
    level: 'PLATFORM',
    createdBy: {
      id: userId,
      email: user.email!,
      type: 'user',
    },
    counts: {
      pages: 0,
      posts: 0,
      collectionItems: 0,
      media: 0,
      users: users.length,
      tenants: tenants.length,
    },
    options: {
      includeMedia: options.includeMedia || false,
      includeAuditLogs: options.includeAuditLogs || false,
      mediaStorageType: options.mediaStorageType || 'urls-only',
    },
  });

  // Calculate checksums
  const contentJson = JSON.stringify({ tenants, users });
  manifest.checksums.content = calculateChecksum(contentJson);
  manifest.checksums.manifest = calculateManifestChecksum(manifest);
  manifest.checksums.total = calculateChecksum(JSON.stringify(manifest) + contentJson);

  // Generate filename
  const filename = formatBackupFilename('PLATFORM');

  // Store backup record
  const backup = await prisma.backup.create({
    data: {
      id: manifest.id,
      level: 'PLATFORM' as PrismaBackupLevel,
      filename,
      size: Buffer.byteLength(contentJson),
      manifest: manifest as unknown as Prisma.InputJsonValue,
      createdById: userId,
    },
  });

  return {
    id: backup.id,
    filename,
    size: backup.size,
    manifest,
  };
}

// ============================================================================
// Backup Listing
// ============================================================================

export async function listBackups(options: {
  level?: BackupLevel;
  tenantId?: string;
  environmentId?: string;
  limit?: number;
  offset?: number;
}) {
  const backups = await prisma.backup.findMany({
    where: {
      ...(options.level && { level: options.level as PrismaBackupLevel }),
      ...(options.tenantId && { tenantId: options.tenantId }),
      ...(options.environmentId && { environmentId: options.environmentId }),
    },
    orderBy: { createdAt: 'desc' },
    take: options.limit || 50,
    skip: options.offset || 0,
    include: {
      createdBy: {
        select: { email: true, name: true },
      },
    },
  });

  return backups.map((b) => ({
    id: b.id,
    level: b.level,
    filename: b.filename,
    size: b.size,
    manifest: b.manifest as unknown as BackupManifest,
    createdAt: b.createdAt.toISOString(),
    createdBy: b.createdBy
      ? { email: b.createdBy.email, name: b.createdBy.name }
      : null,
  }));
}

export async function getBackup(backupId: string) {
  const backup = await prisma.backup.findUnique({
    where: { id: backupId },
    include: {
      createdBy: {
        select: { email: true, name: true },
      },
    },
  });

  if (!backup) {
    return null;
  }

  return {
    id: backup.id,
    level: backup.level,
    tenantId: backup.tenantId,
    environmentId: backup.environmentId,
    filename: backup.filename,
    size: backup.size,
    manifest: backup.manifest as unknown as BackupManifest,
    storageUrl: backup.storageUrl,
    createdAt: backup.createdAt.toISOString(),
    createdBy: backup.createdBy
      ? { email: backup.createdBy.email, name: backup.createdBy.name }
      : null,
  };
}

export async function deleteBackup(backupId: string) {
  // TODO: Also delete from storage
  await prisma.backup.delete({
    where: { id: backupId },
  });
}
