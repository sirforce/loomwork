# 013 - Version History

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 004-pages-api
- 005-collections-api
- 006-blog-posts-api

## Overview

Track content revisions over time, enabling comparison between versions, rollback to previous states, and audit of changes. Version retention is configurable per tenant.

## Version Model

### What Gets Versioned

| Content Type | Versioned | Notes |
|--------------|-----------|-------|
| Pages | Yes | Full field data snapshot |
| Blog Posts | Yes | Full content + metadata |
| Collection Items | Yes | Full field data snapshot |
| Page Types | No | Schema changes logged in audit |
| Collection Definitions | No | Schema changes logged in audit |
| Media | No | Immutable once uploaded |

### Version Creation Triggers

A new version is created when:
1. Content is saved (draft update)
2. Content is published
3. Content is unpublished
4. Content is restored from a previous version

## Database Schema

```prisma
model ContentVersion {
  id              String   @id @default(cuid())
  tenantId        String
  environmentId   String

  // Polymorphic reference
  contentType     ContentType  // PAGE, POST, COLLECTION_ITEM
  contentId       String       // ID of the versioned content

  // Version metadata
  versionNumber   Int          // Sequential per content item
  status          VersionStatus

  // Snapshot
  data            Json         // Full field data at this point in time
  locale          String?      // For localized content

  // Change tracking
  changeSummary   String?      // Auto-generated or user-provided
  changedFields   String[]     // List of fields that changed

  // Attribution
  createdById     String
  createdAt       DateTime     @default(now())

  // Relations
  tenant          Tenant       @relation(fields: [tenantId], references: [id])
  environment     Environment  @relation(fields: [environmentId], references: [id])
  createdBy       User         @relation(fields: [createdById], references: [id])

  @@unique([contentType, contentId, versionNumber, locale])
  @@index([tenantId, environmentId])
  @@index([contentType, contentId])
  @@index([createdAt])
}

enum ContentType {
  PAGE
  POST
  COLLECTION_ITEM
}

enum VersionStatus {
  DRAFT           // Saved but not published
  PUBLISHED       // Was the published version
  RESTORED        // Created via restore operation
  SUPERSEDED      // Previously published, replaced by newer version
}
```

### Retention Settings

```prisma
model TenantSettings {
  // ... existing fields

  versionRetention Json @default("{}")
  // {
  //   "strategy": "count" | "days" | "published_only",
  //   "maxVersions": 50,        // For "count" strategy
  //   "retentionDays": 90,      // For "days" strategy
  //   "keepPublished": true,    // Always keep published versions
  //   "keepFirst": true         // Always keep original version
  // }
}
```

## API Endpoints

### List Versions

```
GET /v2/content/{contentType}/{contentId}/versions/
```

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| locale | string | Filter by locale |
| status | string | Filter by status (draft, published) |
| page | int | Page number (default: 1) |
| page_size | int | Items per page (default: 20, max: 100) |

**Response:**
```json
{
  "data": [
    {
      "version_number": 12,
      "status": "published",
      "change_summary": "Updated hero image and CTA text",
      "changed_fields": ["hero_image", "cta_button_text"],
      "created_by": {
        "id": "usr_123",
        "name": "Jane Editor"
      },
      "created_at": "2024-01-15T10:30:00Z"
    },
    {
      "version_number": 11,
      "status": "superseded",
      "change_summary": null,
      "changed_fields": ["body_content"],
      "created_by": {
        "id": "usr_456",
        "name": "Bob Writer"
      },
      "created_at": "2024-01-14T15:22:00Z"
    }
  ],
  "meta": {
    "count": 12,
    "current_page": 1,
    "total_pages": 1
  }
}
```

### Get Specific Version

```
GET /v2/content/{contentType}/{contentId}/versions/{versionNumber}/
```

**Response:**
```json
{
  "data": {
    "version_number": 11,
    "status": "superseded",
    "locale": "en",
    "data": {
      "title": "Welcome to Our Site",
      "hero_image": "https://cdn.example.com/old-hero.jpg",
      "body_content": "<p>Previous content...</p>"
    },
    "change_summary": null,
    "changed_fields": ["body_content"],
    "created_by": {
      "id": "usr_456",
      "name": "Bob Writer"
    },
    "created_at": "2024-01-14T15:22:00Z"
  }
}
```

### Compare Versions

```
GET /v2/content/{contentType}/{contentId}/versions/compare/
```

**Query Parameters:**
| Param | Type | Required | Description |
|-------|------|----------|-------------|
| from | int | Yes | Base version number |
| to | int | Yes | Target version number |
| locale | string | No | Locale to compare |

**Response:**
```json
{
  "data": {
    "from_version": 10,
    "to_version": 12,
    "changes": [
      {
        "field": "title",
        "type": "modified",
        "from": "Welcome to Our Site",
        "to": "Welcome to Acme Corp"
      },
      {
        "field": "hero_image",
        "type": "modified",
        "from": "https://cdn.example.com/old-hero.jpg",
        "to": "https://cdn.example.com/new-hero.jpg"
      },
      {
        "field": "sidebar_cta",
        "type": "added",
        "from": null,
        "to": { "text": "Sign Up", "url": "/signup" }
      },
      {
        "field": "legacy_banner",
        "type": "removed",
        "from": { "enabled": true, "message": "Old promo" },
        "to": null
      }
    ],
    "summary": {
      "added": 1,
      "modified": 2,
      "removed": 1
    }
  }
}
```

### Restore Version

```
POST /v2/content/{contentType}/{contentId}/versions/{versionNumber}/restore/
```

**Request Body:**
```json
{
  "restore_as": "draft",  // "draft" or "published"
  "change_summary": "Restored from version 10 due to content error"
}
```

**Response:** `202 Accepted`
```json
{
  "job_id": "job_abc123",
  "status": "pending",
  "message": "Restore queued"
}
```

**Behavior:**
- Creates a NEW version with the data from the restored version
- Original version remains unchanged
- If `restore_as: "published"`, immediately publishes
- Triggers version creation with status `RESTORED`

## Admin UI Integration

### Version History Panel

```
┌─────────────────────────────────────────────────────────────────┐
│ Page: Homepage                                    [Versions ▾]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Version History                                                 │
│ ───────────────────────────────────────────────────────────────│
│                                                                 │
│ ● v12 (Current)           Published    Jane Editor    2h ago   │
│   "Updated hero image and CTA text"                            │
│   Changed: hero_image, cta_button_text                         │
│                                                                 │
│ ○ v11                     Superseded   Bob Writer   Yesterday  │
│   Changed: body_content                                        │
│   [View] [Compare to Current] [Restore]                        │
│                                                                 │
│ ○ v10                     Superseded   Jane Editor   3 days    │
│   "Major content refresh"                                      │
│   Changed: title, hero_image, body_content, sidebar            │
│   [View] [Compare to Current] [Restore]                        │
│                                                                 │
│ ○ v1                      Published    Bob Writer   Jan 1      │
│   "Initial version"                                            │
│   [View] [Compare to Current] [Restore]                        │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│ Showing 4 of 12 versions                    [Load More]        │
└─────────────────────────────────────────────────────────────────┘
```

### Version Comparison View

```
┌─────────────────────────────────────────────────────────────────┐
│ Comparing v10 → v12                              [Close]        │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ [v10 ▾] ──────────────────────► [v12 ▾]                        │
│                                                                 │
│ ┌─────────────────────────┬─────────────────────────┐          │
│ │ title                   │ title                   │          │
│ │ Welcome to Our Site     │ Welcome to Acme Corp    │          │
│ └─────────────────────────┴─────────────────────────┘          │
│                                                                 │
│ ┌─────────────────────────┬─────────────────────────┐          │
│ │ hero_image              │ hero_image              │          │
│ │ [old-hero.jpg]          │ [new-hero.jpg]          │          │
│ └─────────────────────────┴─────────────────────────┘          │
│                                                                 │
│ ┌─────────────────────────┬─────────────────────────┐          │
│ │ sidebar_cta             │ sidebar_cta             │          │
│ │ (not set)               │ + { text: "Sign Up" }   │          │
│ └─────────────────────────┴─────────────────────────┘          │
│                                                                 │
│ Summary: 2 modified, 1 added, 1 removed                        │
│                                                                 │
│ [Restore v10 as Draft]                                         │
└─────────────────────────────────────────────────────────────────┘
```

## Retention Job

### Cleanup Worker

```typescript
// src/workers/version-cleanup.worker.ts

interface VersionRetentionConfig {
  strategy: 'count' | 'days' | 'published_only';
  maxVersions?: number;
  retentionDays?: number;
  keepPublished: boolean;
  keepFirst: boolean;
}

async function cleanupVersions(tenantId: string, config: VersionRetentionConfig) {
  const contents = await prisma.contentVersion.groupBy({
    by: ['contentType', 'contentId'],
    where: { tenantId },
  });

  for (const content of contents) {
    const versions = await prisma.contentVersion.findMany({
      where: {
        tenantId,
        contentType: content.contentType,
        contentId: content.contentId,
      },
      orderBy: { versionNumber: 'desc' },
    });

    const toDelete: string[] = [];

    for (let i = 0; i < versions.length; i++) {
      const version = versions[i];
      const isFirst = i === versions.length - 1;
      const isCurrent = i === 0;
      const isPublished = version.status === 'PUBLISHED';

      // Never delete current version
      if (isCurrent) continue;

      // Keep first if configured
      if (config.keepFirst && isFirst) continue;

      // Keep published if configured
      if (config.keepPublished && isPublished) continue;

      // Apply retention strategy
      if (config.strategy === 'count' && i >= config.maxVersions!) {
        toDelete.push(version.id);
      } else if (config.strategy === 'days') {
        const cutoff = subDays(new Date(), config.retentionDays!);
        if (version.createdAt < cutoff) {
          toDelete.push(version.id);
        }
      } else if (config.strategy === 'published_only' && !isPublished) {
        toDelete.push(version.id);
      }
    }

    if (toDelete.length > 0) {
      await prisma.contentVersion.deleteMany({
        where: { id: { in: toDelete } },
      });
    }
  }
}
```

### Scheduled Cleanup

```typescript
// Run daily at 3 AM
versionCleanupQueue.add(
  'cleanup',
  {},
  {
    repeat: { cron: '0 3 * * *' },
  }
);
```

## Change Detection

### Automatic Field Diff

```typescript
function detectChanges(
  oldData: Record<string, any>,
  newData: Record<string, any>
): { changedFields: string[]; changeSummary: string } {
  const changedFields: string[] = [];

  const allKeys = new Set([...Object.keys(oldData), ...Object.keys(newData)]);

  for (const key of allKeys) {
    if (!deepEqual(oldData[key], newData[key])) {
      changedFields.push(key);
    }
  }

  // Generate summary
  const changeSummary = changedFields.length > 0
    ? `Updated ${changedFields.slice(0, 3).join(', ')}${changedFields.length > 3 ? ` and ${changedFields.length - 3} more` : ''}`
    : 'No changes';

  return { changedFields, changeSummary };
}
```

## Integration with Other Specs

### 014-content-scheduling
- Scheduled publish creates a version with status `PUBLISHED`
- Scheduled unpublish creates a version with status `DRAFT`

### 015-content-workflow
- Workflow state transitions can be tracked via versions
- Version can include workflow state in metadata

### 016-preview-urls
- Preview URLs can target specific versions
- Enables "preview this version" before restore

## Permissions

| Action | Owner | Admin | Editor | Viewer |
|--------|-------|-------|--------|--------|
| View version history | ✓ | ✓ | ✓ | ✓ |
| View version data | ✓ | ✓ | ✓ | ✓ |
| Compare versions | ✓ | ✓ | ✓ | ✓ |
| Restore version | ✓ | ✓ | ✓ | ✗ |
| Configure retention | ✓ | ✓ | ✗ | ✗ |

## Deliverables

1. ContentVersion database model and migrations
2. Version creation on content save/publish
3. List versions API endpoint
4. Get version API endpoint
5. Compare versions API endpoint
6. Restore version API endpoint
7. Version history panel in Admin UI
8. Version comparison view in Admin UI
9. Retention configuration settings
10. Cleanup worker job
11. Test suite

## Acceptance Criteria

- [ ] Every content save creates a new version
- [ ] Versions are immutable once created
- [ ] Version comparison shows field-level diffs
- [ ] Restore creates new version (doesn't modify history)
- [ ] Retention cleanup runs on schedule
- [ ] Published versions can be preserved regardless of retention
- [ ] First version can be preserved regardless of retention
- [ ] Localized content versions tracked per locale
- [ ] Audit log captures restore operations
- [ ] Admin UI shows version history with timeline
