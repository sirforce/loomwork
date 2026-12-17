# 032 - Backup & Restore

## Dependencies
- 021-multi-tenant-schema
- 027-audit-logging

## Overview

Comprehensive backup and restore system operating at three levels: Environment, Tenant, and Platform. Backups include integrity verification via checksums and version compatibility checking.

## Backup Levels

| Level | Scope | Who Can Use | Restores |
|-------|-------|-------------|----------|
| Environment | Single environment's content | Owner, Admin | Overwrites that environment |
| Tenant | All environments for a tenant | Owner | Overwrites entire tenant |
| Platform | Entire system | Super Admin | Overwrites everything OR selective |

## Backup File Format

### Structure

```
backup-{level}-{identifier}-{timestamp}.cms.zip
├── manifest.json           # Metadata, checksums, version
├── content/               # Content data (JSON)
│   ├── pages.json
│   ├── posts.json
│   ├── collections.json
│   └── media-metadata.json
├── admin/                 # Admin data (if tenant/platform level)
│   ├── users.json
│   ├── memberships.json
│   ├── api-keys.json      # Key metadata only, not secrets
│   └── settings.json
├── audit/                 # Audit logs (optional)
│   └── audit-logs.json
└── media/                 # Media files (optional, can be large)
    ├── images/
    └── documents/
```

### Manifest Schema

```typescript
interface BackupManifest {
  // Identity
  id: string;                    // Unique backup ID
  version: string;               // Platform version (semver)
  format: string;                // Backup format version

  // Scope
  level: 'environment' | 'tenant' | 'platform';
  tenantId?: string;
  tenantSlug?: string;
  environmentId?: string;
  environmentSlug?: string;

  // Timestamps
  createdAt: string;             // ISO 8601
  createdBy: {
    id: string;
    email: string;
    type: 'user' | 'system';
  };

  // Content summary
  counts: {
    pages: number;
    posts: number;
    collectionItems: number;
    media: number;
    users?: number;              // Tenant/platform level
    tenants?: number;            // Platform level only
    auditLogs?: number;
  };

  // Integrity
  checksums: {
    manifest: string;            // SHA-256 of manifest (excluding this field)
    content: string;             // SHA-256 of content/ directory
    admin?: string;              // SHA-256 of admin/ directory
    media?: string;              // SHA-256 of media/ directory
    total: string;               // SHA-256 of entire backup
  };

  // Options
  options: {
    includeMedia: boolean;
    includeAuditLogs: boolean;
    mediaStorageType: 'inline' | 'urls-only';
  };
}
```

## API Endpoints

### Environment Level

```
POST /api/tenants/:tenantId/environments/:envId/backup
     Create backup

GET  /api/tenants/:tenantId/environments/:envId/backups
     List backups

GET  /api/tenants/:tenantId/environments/:envId/backups/:backupId
     Get backup details

GET  /api/tenants/:tenantId/environments/:envId/backups/:backupId/download
     Download backup file

POST /api/tenants/:tenantId/environments/:envId/restore
     Restore from backup
```

### Tenant Level

```
POST /api/tenants/:tenantId/backup
GET  /api/tenants/:tenantId/backups
GET  /api/tenants/:tenantId/backups/:backupId
GET  /api/tenants/:tenantId/backups/:backupId/download
POST /api/tenants/:tenantId/restore
```

### Platform Level (Super Admin)

```
POST /api/admin/backup
GET  /api/admin/backups
GET  /api/admin/backups/:backupId
GET  /api/admin/backups/:backupId/download
POST /api/admin/restore
POST /api/admin/restore/selective    # Selective restore
```

## Backup Service

```typescript
// src/services/backup.service.ts

import { createHash } from 'crypto';
import archiver from 'archiver';
import { Readable } from 'stream';

interface BackupOptions {
  includeMedia?: boolean;        // Default: false (URLs only)
  includeAuditLogs?: boolean;    // Default: false
  mediaStorageType?: 'inline' | 'urls-only';
}

export class BackupService {
  private platformVersion = process.env.npm_package_version || '1.0.0';
  private formatVersion = '1.0';

  // =========================================================================
  // Environment Backup
  // =========================================================================

  async createEnvironmentBackup(
    tenantId: string,
    environmentId: string,
    userId: string,
    options: BackupOptions = {}
  ): Promise<BackupResult> {
    const environment = await prisma.environment.findUnique({
      where: { id: environmentId },
      include: { tenant: true },
    });

    if (!environment || environment.tenantId !== tenantId) {
      throw new NotFoundError('Environment not found');
    }

    // Collect content data
    const [pages, posts, collectionItems, media] = await Promise.all([
      this.exportPages(tenantId, environmentId),
      this.exportPosts(tenantId, environmentId),
      this.exportCollectionItems(tenantId, environmentId),
      this.exportMedia(tenantId, environmentId, options.mediaStorageType),
    ]);

    let auditLogs = null;
    if (options.includeAuditLogs) {
      auditLogs = await this.exportAuditLogs(tenantId, environmentId);
    }

    // Create manifest
    const manifest: BackupManifest = {
      id: generateId(),
      version: this.platformVersion,
      format: this.formatVersion,
      level: 'environment',
      tenantId,
      tenantSlug: environment.tenant.slug,
      environmentId,
      environmentSlug: environment.slug,
      createdAt: new Date().toISOString(),
      createdBy: {
        id: userId,
        email: await this.getUserEmail(userId),
        type: 'user',
      },
      counts: {
        pages: pages.length,
        posts: posts.length,
        collectionItems: collectionItems.length,
        media: media.length,
        auditLogs: auditLogs?.length,
      },
      options: {
        includeMedia: options.includeMedia || false,
        includeAuditLogs: options.includeAuditLogs || false,
        mediaStorageType: options.mediaStorageType || 'urls-only',
      },
      checksums: {
        manifest: '', // Calculated after
        content: '',
        total: '',
      },
    };

    // Create backup archive
    const archive = await this.createArchive({
      manifest,
      content: { pages, posts, collectionItems, media },
      audit: auditLogs ? { auditLogs } : null,
      mediaFiles: options.includeMedia ? await this.downloadMedia(media) : null,
    });

    // Calculate checksums
    manifest.checksums = await this.calculateChecksums(archive);

    // Store backup record
    const backup = await prisma.backup.create({
      data: {
        id: manifest.id,
        level: 'ENVIRONMENT',
        tenantId,
        environmentId,
        filename: `backup-env-${environment.slug}-${Date.now()}.cms.zip`,
        size: archive.size,
        manifest: manifest as any,
        createdById: userId,
      },
    });

    // Upload to storage (S3/Cloudinary/local)
    await this.uploadBackup(backup.id, archive);

    // Audit log
    await auditService.log({
      action: 'backup.environment.created',
      category: 'SYSTEM',
      resourceType: 'backup',
      resourceId: backup.id,
      metadata: { environmentId, counts: manifest.counts },
    }, await getAuditContext());

    return {
      id: backup.id,
      filename: backup.filename,
      size: backup.size,
      manifest,
    };
  }

  // =========================================================================
  // Tenant Backup
  // =========================================================================

  async createTenantBackup(
    tenantId: string,
    userId: string,
    options: BackupOptions = {}
  ): Promise<BackupResult> {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { environments: true },
    });

    if (!tenant) {
      throw new NotFoundError('Tenant not found');
    }

    // Collect all environment data
    const environments = await Promise.all(
      tenant.environments.map(async (env) => ({
        id: env.id,
        slug: env.slug,
        type: env.type,
        data: {
          pages: await this.exportPages(tenantId, env.id),
          posts: await this.exportPosts(tenantId, env.id),
          collectionItems: await this.exportCollectionItems(tenantId, env.id),
          media: await this.exportMedia(tenantId, env.id, options.mediaStorageType),
        },
      }))
    );

    // Collect admin data
    const adminData = {
      tenant: this.sanitizeTenant(tenant),
      environments: tenant.environments.map(e => this.sanitizeEnvironment(e)),
      members: await this.exportMembers(tenantId),
      apiKeys: await this.exportApiKeyMetadata(tenantId),
      settings: tenant.settings,
      branding: tenant.branding,
    };

    // Create manifest with totals
    const manifest: BackupManifest = {
      id: generateId(),
      version: this.platformVersion,
      format: this.formatVersion,
      level: 'tenant',
      tenantId,
      tenantSlug: tenant.slug,
      createdAt: new Date().toISOString(),
      createdBy: {
        id: userId,
        email: await this.getUserEmail(userId),
        type: 'user',
      },
      counts: {
        pages: environments.reduce((sum, e) => sum + e.data.pages.length, 0),
        posts: environments.reduce((sum, e) => sum + e.data.posts.length, 0),
        collectionItems: environments.reduce((sum, e) => sum + e.data.collectionItems.length, 0),
        media: environments.reduce((sum, e) => sum + e.data.media.length, 0),
        users: adminData.members.length,
      },
      options: {
        includeMedia: options.includeMedia || false,
        includeAuditLogs: options.includeAuditLogs || false,
        mediaStorageType: options.mediaStorageType || 'urls-only',
      },
      checksums: { manifest: '', content: '', admin: '', total: '' },
    };

    // Create archive
    const archive = await this.createTenantArchive({
      manifest,
      environments,
      admin: adminData,
    });

    manifest.checksums = await this.calculateChecksums(archive);

    // Store and return
    const backup = await prisma.backup.create({
      data: {
        id: manifest.id,
        level: 'TENANT',
        tenantId,
        filename: `backup-tenant-${tenant.slug}-${Date.now()}.cms.zip`,
        size: archive.size,
        manifest: manifest as any,
        createdById: userId,
      },
    });

    await this.uploadBackup(backup.id, archive);

    return { id: backup.id, filename: backup.filename, size: backup.size, manifest };
  }

  // =========================================================================
  // Platform Backup
  // =========================================================================

  async createPlatformBackup(
    userId: string,
    options: BackupOptions = {}
  ): Promise<BackupResult> {
    // Verify super admin
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user?.isSuperAdmin) {
      throw new ForbiddenError('Super admin required');
    }

    // Get all tenants
    const tenants = await prisma.tenant.findMany({
      include: { environments: true },
    });

    // Collect all data
    const tenantBackups = await Promise.all(
      tenants.map(async (tenant) => ({
        tenant: this.sanitizeTenant(tenant),
        environments: await Promise.all(
          tenant.environments.map(async (env) => ({
            environment: this.sanitizeEnvironment(env),
            data: {
              pages: await this.exportPages(tenant.id, env.id),
              posts: await this.exportPosts(tenant.id, env.id),
              collectionItems: await this.exportCollectionItems(tenant.id, env.id),
              media: await this.exportMedia(tenant.id, env.id, options.mediaStorageType),
            },
          }))
        ),
        members: await this.exportMembers(tenant.id),
      }))
    );

    // Platform admin data
    const platformData = {
      users: await this.exportAllUsers(),
      superAdmins: await this.exportSuperAdmins(),
    };

    const manifest: BackupManifest = {
      id: generateId(),
      version: this.platformVersion,
      format: this.formatVersion,
      level: 'platform',
      createdAt: new Date().toISOString(),
      createdBy: { id: userId, email: user.email!, type: 'user' },
      counts: {
        tenants: tenants.length,
        pages: tenantBackups.reduce((sum, t) =>
          sum + t.environments.reduce((s, e) => s + e.data.pages.length, 0), 0),
        posts: tenantBackups.reduce((sum, t) =>
          sum + t.environments.reduce((s, e) => s + e.data.posts.length, 0), 0),
        collectionItems: tenantBackups.reduce((sum, t) =>
          sum + t.environments.reduce((s, e) => s + e.data.collectionItems.length, 0), 0),
        media: tenantBackups.reduce((sum, t) =>
          sum + t.environments.reduce((s, e) => s + e.data.media.length, 0), 0),
        users: platformData.users.length,
      },
      options: { ...options },
      checksums: { manifest: '', content: '', admin: '', total: '' },
    };

    // Create archive and store
    const archive = await this.createPlatformArchive({
      manifest,
      tenants: tenantBackups,
      platform: platformData,
    });

    manifest.checksums = await this.calculateChecksums(archive);

    const backup = await prisma.backup.create({
      data: {
        id: manifest.id,
        level: 'PLATFORM',
        filename: `backup-platform-${Date.now()}.cms.zip`,
        size: archive.size,
        manifest: manifest as any,
        createdById: userId,
      },
    });

    await this.uploadBackup(backup.id, archive);

    return { id: backup.id, filename: backup.filename, size: backup.size, manifest };
  }

  // =========================================================================
  // Checksum Calculation
  // =========================================================================

  private async calculateChecksums(archive: Buffer): Promise<BackupManifest['checksums']> {
    // Extract and hash individual sections
    const extracted = await this.extractArchive(archive);

    const contentHash = createHash('sha256')
      .update(JSON.stringify(extracted.content))
      .digest('hex');

    const adminHash = extracted.admin
      ? createHash('sha256').update(JSON.stringify(extracted.admin)).digest('hex')
      : undefined;

    const mediaHash = extracted.media
      ? createHash('sha256').update(extracted.media).digest('hex')
      : undefined;

    const totalHash = createHash('sha256')
      .update(archive)
      .digest('hex');

    // Manifest hash (excluding checksums field)
    const manifestForHash = { ...extracted.manifest, checksums: {} };
    const manifestHash = createHash('sha256')
      .update(JSON.stringify(manifestForHash))
      .digest('hex');

    return {
      manifest: manifestHash,
      content: contentHash,
      admin: adminHash,
      media: mediaHash,
      total: totalHash,
    };
  }
}
```

## Restore Service

```typescript
// src/services/restore.service.ts

interface RestoreValidation {
  valid: boolean;
  warnings: string[];
  errors: string[];
  checksumValid: boolean;
  versionCompatible: boolean;
  manifest: BackupManifest;
}

interface RestoreOptions {
  validateOnly?: boolean;         // Just validate, don't restore
  force?: boolean;                // Restore even with warnings
  skipChecksumValidation?: boolean;
}

export class RestoreService {
  private currentVersion = process.env.npm_package_version || '1.0.0';

  // =========================================================================
  // Validation
  // =========================================================================

  async validateBackup(file: Buffer): Promise<RestoreValidation> {
    const warnings: string[] = [];
    const errors: string[] = [];

    // Extract manifest
    const extracted = await this.extractArchive(file);
    const manifest = extracted.manifest as BackupManifest;

    // Verify checksums
    const calculatedChecksums = await backupService.calculateChecksums(file);
    const checksumValid = calculatedChecksums.total === manifest.checksums.total;

    if (!checksumValid) {
      errors.push(
        `Checksum mismatch: file may be corrupted or altered. ` +
        `Expected: ${manifest.checksums.total}, Got: ${calculatedChecksums.total}`
      );
    }

    // Check version compatibility
    const versionCompatible = this.isVersionCompatible(manifest.version);

    if (!versionCompatible) {
      if (semver.gt(manifest.version, this.currentVersion)) {
        errors.push(
          `Backup was created with a newer version (${manifest.version}). ` +
          `Current version is ${this.currentVersion}. ` +
          `Please upgrade the platform before restoring.`
        );
      } else {
        warnings.push(
          `Backup was created with an older version (${manifest.version}). ` +
          `Some data may not restore correctly. Current version: ${this.currentVersion}`
        );
      }
    }

    // Validate structure
    if (!manifest.id || !manifest.level || !manifest.createdAt) {
      errors.push('Invalid manifest: missing required fields');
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

  private isVersionCompatible(backupVersion: string): boolean {
    // Backup version must be <= current version
    // Minor version differences are OK, major version must match
    const backup = semver.parse(backupVersion);
    const current = semver.parse(this.currentVersion);

    if (!backup || !current) return false;

    // Same major version and backup <= current
    return backup.major === current.major &&
           semver.lte(backupVersion, this.currentVersion);
  }

  // =========================================================================
  // Environment Restore
  // =========================================================================

  async restoreEnvironment(
    tenantId: string,
    environmentId: string,
    file: Buffer,
    userId: string,
    options: RestoreOptions = {}
  ): Promise<RestoreResult> {
    // Validate
    const validation = await this.validateBackup(file);

    if (!validation.valid && !options.force) {
      return {
        success: false,
        validation,
        message: 'Backup validation failed. Use force=true to override.',
      };
    }

    if (options.validateOnly) {
      return { success: true, validation, message: 'Validation passed' };
    }

    // Verify level
    if (validation.manifest.level !== 'environment') {
      throw new BadRequestError('This is not an environment-level backup');
    }

    const extracted = await this.extractArchive(file);

    // Begin transaction
    await prisma.$transaction(async (tx) => {
      // 1. Delete existing content
      await Promise.all([
        cmsDb.page.deleteMany({ where: { tenantId, environmentId } }),
        cmsDb.post.deleteMany({ where: { tenantId, environmentId } }),
        cmsDb.collectionItem.deleteMany({ where: { tenantId, environmentId } }),
        cmsDb.media.deleteMany({ where: { tenantId, environmentId } }),
      ]);

      // 2. Restore content
      await this.restorePages(extracted.content.pages, tenantId, environmentId);
      await this.restorePosts(extracted.content.posts, tenantId, environmentId);
      await this.restoreCollectionItems(extracted.content.collectionItems, tenantId, environmentId);
      await this.restoreMedia(extracted.content.media, tenantId, environmentId);
    });

    // Audit log
    await auditService.log({
      action: 'backup.environment.restored',
      category: 'SYSTEM',
      resourceType: 'environment',
      resourceId: environmentId,
      metadata: {
        backupId: validation.manifest.id,
        counts: validation.manifest.counts,
        warnings: validation.warnings,
      },
    }, await getAuditContext());

    return {
      success: true,
      validation,
      message: `Restored ${validation.manifest.counts.pages} pages, ` +
               `${validation.manifest.counts.posts} posts, ` +
               `${validation.manifest.counts.collectionItems} collection items`,
    };
  }

  // =========================================================================
  // Tenant Restore
  // =========================================================================

  async restoreTenant(
    tenantId: string,
    file: Buffer,
    userId: string,
    options: RestoreOptions = {}
  ): Promise<RestoreResult> {
    const validation = await this.validateBackup(file);

    if (!validation.valid && !options.force) {
      return { success: false, validation, message: 'Validation failed' };
    }

    if (validation.manifest.level !== 'tenant') {
      throw new BadRequestError('This is not a tenant-level backup');
    }

    const extracted = await this.extractArchive(file);

    // Restore all environments
    await prisma.$transaction(async (tx) => {
      for (const envData of extracted.environments) {
        const environment = await tx.environment.findFirst({
          where: { tenantId, slug: envData.slug },
        });

        if (environment) {
          // Delete and restore
          await this.clearEnvironmentContent(tenantId, environment.id);
          await this.restoreEnvironmentContent(envData.data, tenantId, environment.id);
        } else {
          // Create environment if it doesn't exist
          const newEnv = await tx.environment.create({
            data: {
              tenantId,
              name: envData.name,
              slug: envData.slug,
              type: envData.type,
            },
          });
          await this.restoreEnvironmentContent(envData.data, tenantId, newEnv.id);
        }
      }

      // Restore tenant settings
      if (extracted.admin?.settings) {
        await tx.tenant.update({
          where: { id: tenantId },
          data: {
            settings: extracted.admin.settings,
            branding: extracted.admin.branding,
          },
        });
      }
    });

    return { success: true, validation, message: 'Tenant restored successfully' };
  }

  // =========================================================================
  // Platform Restore (Full or Selective)
  // =========================================================================

  async restorePlatform(
    file: Buffer,
    userId: string,
    options: RestoreOptions & { selective?: SelectiveRestoreOptions } = {}
  ): Promise<RestoreResult> {
    const validation = await this.validateBackup(file);

    if (!validation.valid && !options.force) {
      return { success: false, validation, message: 'Validation failed' };
    }

    if (validation.manifest.level !== 'platform') {
      throw new BadRequestError('This is not a platform-level backup');
    }

    const extracted = await this.extractArchive(file);

    if (options.selective) {
      return this.restoreSelective(extracted, options.selective, userId);
    }

    // Full platform restore - DANGEROUS!
    await prisma.$transaction(async (tx) => {
      // Clear everything
      await this.clearAllContent();
      await this.clearAllAdminData();

      // Restore all tenants
      for (const tenantData of extracted.tenants) {
        const tenant = await tx.tenant.create({
          data: {
            id: tenantData.tenant.id,
            name: tenantData.tenant.name,
            slug: tenantData.tenant.slug,
            settings: tenantData.tenant.settings,
            branding: tenantData.tenant.branding,
          },
        });

        for (const envData of tenantData.environments) {
          const env = await tx.environment.create({
            data: {
              tenantId: tenant.id,
              name: envData.environment.name,
              slug: envData.environment.slug,
              type: envData.environment.type,
            },
          });

          await this.restoreEnvironmentContent(envData.data, tenant.id, env.id);
        }

        // Restore members
        for (const member of tenantData.members) {
          await tx.tenantMember.create({
            data: { ...member, tenantId: tenant.id },
          });
        }
      }

      // Restore users and super admins
      for (const user of extracted.platform.users) {
        await tx.user.upsert({
          where: { id: user.id },
          create: user,
          update: user,
        });
      }
    });

    return { success: true, validation, message: 'Platform restored successfully' };
  }

  async restoreSelective(
    extracted: ExtractedBackup,
    options: SelectiveRestoreOptions,
    userId: string
  ): Promise<RestoreResult> {
    const results: string[] = [];

    // Restore specific tenants
    if (options.tenantIds?.length) {
      for (const tenantId of options.tenantIds) {
        const tenantData = extracted.tenants.find(t => t.tenant.id === tenantId);
        if (tenantData) {
          await this.restoreTenantData(tenantData);
          results.push(`Restored tenant: ${tenantData.tenant.name}`);
        }
      }
    }

    // Restore specific environments
    if (options.environmentIds?.length) {
      for (const envId of options.environmentIds) {
        for (const tenantData of extracted.tenants) {
          const envData = tenantData.environments.find(e => e.environment.id === envId);
          if (envData) {
            await this.restoreEnvironmentContent(
              envData.data,
              tenantData.tenant.id,
              envId
            );
            results.push(`Restored environment: ${envData.environment.name}`);
          }
        }
      }
    }

    return {
      success: true,
      validation: await this.validateBackup(/* file */),
      message: results.join('; '),
    };
  }
}

interface SelectiveRestoreOptions {
  tenantIds?: string[];
  environmentIds?: string[];
}
```

## UI Components

### Backup Management Page

```
/settings/backups (Environment level)
/t/{tenant}/settings/backups (Tenant level)
/admin/backups (Platform level)

┌─────────────────────────────────────────────────────────────────┐
│ Backups                                        [Create Backup]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ backup-env-production-1705764600.cms.zip                    │ │
│ │ Created: Jan 20, 2024 3:30 PM by jane@example.com          │ │
│ │ Size: 12.4 MB │ Pages: 52 │ Posts: 78 │ Media: 234         │ │
│ │                                                             │ │
│ │ [Download]  [Restore]  [Delete]                             │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ backup-env-production-1705678200.cms.zip                    │ │
│ │ Created: Jan 19, 2024 10:00 AM by system (scheduled)       │ │
│ │ Size: 12.1 MB │ Pages: 50 │ Posts: 76 │ Media: 230         │ │
│ │                                                             │ │
│ │ [Download]  [Restore]  [Delete]                             │ │
│ └─────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

### Restore Confirmation Dialog

```typescript
// src/components/backup/restore-dialog.tsx

export function RestoreDialog({ backup, onRestore }: Props) {
  const [validation, setValidation] = useState<RestoreValidation | null>(null);
  const [file, setFile] = useState<File | null>(null);

  async function handleFileSelect(file: File) {
    setFile(file);
    const buffer = await file.arrayBuffer();
    const result = await validateBackup(new Uint8Array(buffer));
    setValidation(result);
  }

  return (
    <Dialog>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Restore from Backup</DialogTitle>
          <DialogDescription>
            This will overwrite all existing content in this environment.
          </DialogDescription>
        </DialogHeader>

        {/* File upload or select existing */}
        <div className="space-y-4">
          <div>
            <Label>Backup File</Label>
            <Input
              type="file"
              accept=".zip,.cms.zip"
              onChange={(e) => handleFileSelect(e.target.files?.[0])}
            />
          </div>

          {validation && (
            <div className="space-y-4">
              {/* Checksum Status */}
              <div className={cn(
                "flex items-center gap-2 p-3 rounded-lg",
                validation.checksumValid ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
              )}>
                {validation.checksumValid ? (
                  <CheckCircle className="h-5 w-5" />
                ) : (
                  <XCircle className="h-5 w-5" />
                )}
                <span>
                  {validation.checksumValid
                    ? "Checksum verified - file is intact"
                    : "Checksum mismatch - file may be corrupted!"}
                </span>
              </div>

              {/* Version Compatibility */}
              <div className={cn(
                "flex items-center gap-2 p-3 rounded-lg",
                validation.versionCompatible ? "bg-green-50 text-green-800" : "bg-yellow-50 text-yellow-800"
              )}>
                {validation.versionCompatible ? (
                  <CheckCircle className="h-5 w-5" />
                ) : (
                  <AlertTriangle className="h-5 w-5" />
                )}
                <span>
                  Backup version: {validation.manifest.version}
                  {!validation.versionCompatible && (
                    <span className="block text-sm">
                      May not be fully compatible with current version
                    </span>
                  )}
                </span>
              </div>

              {/* Warnings */}
              {validation.warnings.length > 0 && (
                <Alert variant="warning">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Warnings</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc pl-4">
                      {validation.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}

              {/* Errors */}
              {validation.errors.length > 0 && (
                <Alert variant="destructive">
                  <XCircle className="h-4 w-4" />
                  <AlertTitle>Errors</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc pl-4">
                      {validation.errors.map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}

              {/* Content Summary */}
              <div className="border rounded-lg p-4">
                <h4 className="font-medium mb-2">Backup Contents</h4>
                <div className="grid grid-cols-4 gap-4 text-sm">
                  <div>
                    <span className="text-muted-foreground">Pages</span>
                    <p className="font-medium">{validation.manifest.counts.pages}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Posts</span>
                    <p className="font-medium">{validation.manifest.counts.posts}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Collections</span>
                    <p className="font-medium">{validation.manifest.counts.collectionItems}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Media</span>
                    <p className="font-medium">{validation.manifest.counts.media}</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => onRestore(file, { force: validation?.errors.length > 0 })}
            disabled={!validation || (validation.errors.length > 0 && !forceEnabled)}
          >
            Restore Backup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

## Database Schema

```prisma
model Backup {
  id            String      @id @default(cuid())
  level         BackupLevel
  tenantId      String?
  environmentId String?
  filename      String
  size          Int         // Bytes
  manifest      Json
  storageUrl    String?     // URL if stored externally
  createdById   String?
  createdAt     DateTime    @default(now())
  expiresAt     DateTime?   // Auto-delete after this date

  tenant      Tenant?      @relation(fields: [tenantId], references: [id])
  environment Environment? @relation(fields: [environmentId], references: [id])
  createdBy   User?        @relation(fields: [createdById], references: [id])

  @@index([tenantId])
  @@index([environmentId])
  @@index([createdAt])
}

enum BackupLevel {
  ENVIRONMENT
  TENANT
  PLATFORM
}
```

## Deliverables

1. Backup service (create for all levels)
2. Restore service (restore for all levels)
3. Checksum calculation and verification
4. Version compatibility checking
5. Backup list UI for each level
6. Restore dialog with validation display
7. Selective restore for platform level
8. Scheduled backup job (optional)
9. Backup storage integration
10. Test suite

## Acceptance Criteria

- [ ] Environment backup captures all content
- [ ] Tenant backup captures all environments + settings
- [ ] Platform backup captures everything
- [ ] SHA-256 checksum calculated and stored
- [ ] Checksum verified on restore
- [ ] Warning shown for checksum mismatch
- [ ] Version stored in manifest
- [ ] Incompatible version shows error/warning
- [ ] Environment restore overwrites only that env
- [ ] Tenant restore doesn't affect other tenants
- [ ] Platform restore can be full or selective
- [ ] Backup files downloadable
- [ ] Restore from uploaded file works
- [ ] Audit log captures backup/restore events
