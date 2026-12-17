# 017 - Bulk Operations

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 011-async-job-processing
- 013-version-history
- 015-content-workflow

## Overview

Enable batch operations on multiple content items simultaneously. Operations include publish, unpublish, delete, tag, update fields, export, and workflow transitions. All bulk operations are processed asynchronously with progress tracking.

## Supported Operations

| Operation | Pages | Posts | Collections | Description |
|-----------|-------|-------|-------------|-------------|
| Publish | ✓ | ✓ | ✓ | Publish multiple items |
| Unpublish | ✓ | ✓ | ✓ | Revert to draft |
| Delete | ✓ | ✓ | ✓ | Soft delete items |
| Hard Delete | ✓ | ✓ | ✓ | Permanent removal |
| Update Fields | ✓ | ✓ | ✓ | Batch field updates |
| Add Tags | ✗ | ✓ | ✗ | Add tags to posts |
| Remove Tags | ✗ | ✓ | ✗ | Remove tags from posts |
| Add Categories | ✗ | ✓ | ✗ | Add categories to posts |
| Change Author | ✗ | ✓ | ✗ | Reassign author |
| Export | ✓ | ✓ | ✓ | Export to JSON/CSV |
| Duplicate | ✓ | ✓ | ✓ | Clone items |
| Move (Locale) | ✓ | ✓ | ✗ | Copy to another locale |
| Workflow Submit | ✓ | ✓ | ✓ | Submit for review |

## Database Schema

```prisma
model BulkOperation {
  id              String   @id @default(cuid())
  tenantId        String
  environmentId   String

  // Operation details
  operation       BulkOperationType
  contentType     ContentType
  contentIds      String[]          // Items to process
  parameters      Json              // Operation-specific params

  // Progress tracking
  status          BulkOperationStatus @default(PENDING)
  totalItems      Int
  processedItems  Int              @default(0)
  successCount    Int              @default(0)
  failureCount    Int              @default(0)

  // Results
  results         Json?             // Per-item results
  errorMessage    String?           // Overall error if failed

  // Timing
  createdById     String
  createdAt       DateTime @default(now())
  startedAt       DateTime?
  completedAt     DateTime?

  // Relations
  tenant          Tenant   @relation(fields: [tenantId], references: [id])
  environment     Environment @relation(fields: [environmentId], references: [id])
  createdBy       User     @relation(fields: [createdById], references: [id])

  @@index([tenantId, environmentId])
  @@index([status])
  @@index([createdAt])
}

enum BulkOperationType {
  PUBLISH
  UNPUBLISH
  DELETE
  HARD_DELETE
  UPDATE_FIELDS
  ADD_TAGS
  REMOVE_TAGS
  ADD_CATEGORIES
  CHANGE_AUTHOR
  EXPORT
  DUPLICATE
  MOVE_LOCALE
  WORKFLOW_SUBMIT
}

enum BulkOperationStatus {
  PENDING         // Queued
  IN_PROGRESS     // Processing
  COMPLETED       // All items processed
  FAILED          // Operation failed
  CANCELLED       // User cancelled
  PARTIALLY_COMPLETED  // Some items failed
}
```

## API Endpoints

### Create Bulk Operation

```
POST /v2/bulk/
```

**Request Body (Publish):**
```json
{
  "operation": "publish",
  "content_type": "page",
  "content_ids": ["pg_123", "pg_456", "pg_789"]
}
```

**Request Body (Update Fields):**
```json
{
  "operation": "update_fields",
  "content_type": "post",
  "content_ids": ["post_123", "post_456"],
  "parameters": {
    "fields": {
      "featured": true,
      "author_id": "author_new"
    }
  }
}
```

**Request Body (Add Tags):**
```json
{
  "operation": "add_tags",
  "content_type": "post",
  "content_ids": ["post_123", "post_456", "post_789"],
  "parameters": {
    "tags": ["featured", "announcement"]
  }
}
```

**Request Body (Export):**
```json
{
  "operation": "export",
  "content_type": "page",
  "content_ids": ["pg_123", "pg_456"],
  "parameters": {
    "format": "json",
    "include_versions": false,
    "include_media": true
  }
}
```

**Request Body (Duplicate):**
```json
{
  "operation": "duplicate",
  "content_type": "page",
  "content_ids": ["pg_123"],
  "parameters": {
    "suffix": " (Copy)",
    "status": "draft"
  }
}
```

**Response:** `202 Accepted`
```json
{
  "data": {
    "id": "bulk_abc123",
    "operation": "publish",
    "content_type": "page",
    "total_items": 3,
    "status": "pending",
    "created_at": "2024-01-15T10:30:00Z"
  }
}
```

### Get Bulk Operation Status

```
GET /v2/bulk/{bulkId}/
```

**Response:**
```json
{
  "data": {
    "id": "bulk_abc123",
    "operation": "publish",
    "content_type": "page",
    "total_items": 3,
    "processed_items": 2,
    "success_count": 2,
    "failure_count": 0,
    "status": "in_progress",
    "progress_percent": 66,
    "created_at": "2024-01-15T10:30:00Z",
    "started_at": "2024-01-15T10:30:01Z",
    "results": [
      {
        "content_id": "pg_123",
        "status": "success"
      },
      {
        "content_id": "pg_456",
        "status": "success"
      },
      {
        "content_id": "pg_789",
        "status": "pending"
      }
    ]
  }
}
```

**Completed Response:**
```json
{
  "data": {
    "id": "bulk_abc123",
    "operation": "publish",
    "content_type": "page",
    "total_items": 3,
    "processed_items": 3,
    "success_count": 2,
    "failure_count": 1,
    "status": "partially_completed",
    "progress_percent": 100,
    "created_at": "2024-01-15T10:30:00Z",
    "started_at": "2024-01-15T10:30:01Z",
    "completed_at": "2024-01-15T10:30:15Z",
    "results": [
      {
        "content_id": "pg_123",
        "status": "success"
      },
      {
        "content_id": "pg_456",
        "status": "success"
      },
      {
        "content_id": "pg_789",
        "status": "failed",
        "error": "Workflow requires approval before publishing"
      }
    ]
  }
}
```

### List Bulk Operations

```
GET /v2/bulk/
```

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| status | string | Filter by status |
| operation | string | Filter by operation type |
| content_type | string | Filter by content type |
| page | int | Page number |
| page_size | int | Items per page |

### Cancel Bulk Operation

```
POST /v2/bulk/{bulkId}/cancel/
```

Only works for `PENDING` or `IN_PROGRESS` operations.

**Response:**
```json
{
  "data": {
    "id": "bulk_abc123",
    "status": "cancelled",
    "processed_items": 2,
    "message": "Operation cancelled. 2 items were processed before cancellation."
  }
}
```

### Get Export Download

For export operations, retrieve the generated file:

```
GET /v2/bulk/{bulkId}/download/
```

**Response:** File download (JSON or CSV)

## Bulk Operation Worker

```typescript
// src/workers/bulk-operation.worker.ts

import { Worker, Job } from 'bullmq';

const bulkWorker = new Worker('bulk-operations', async (job: Job) => {
  const { bulkOperationId } = job.data;

  const operation = await prisma.bulkOperation.findUnique({
    where: { id: bulkOperationId },
  });

  if (!operation || operation.status === 'CANCELLED') {
    return;
  }

  // Mark as in progress
  await prisma.bulkOperation.update({
    where: { id: bulkOperationId },
    data: {
      status: 'IN_PROGRESS',
      startedAt: new Date(),
    },
  });

  const results: BulkResult[] = [];
  let successCount = 0;
  let failureCount = 0;

  for (let i = 0; i < operation.contentIds.length; i++) {
    // Check for cancellation
    const current = await prisma.bulkOperation.findUnique({
      where: { id: bulkOperationId },
      select: { status: true },
    });

    if (current?.status === 'CANCELLED') {
      break;
    }

    const contentId = operation.contentIds[i];

    try {
      await processItem(operation, contentId);
      results.push({ content_id: contentId, status: 'success' });
      successCount++;
    } catch (error) {
      results.push({
        content_id: contentId,
        status: 'failed',
        error: error.message,
      });
      failureCount++;
    }

    // Update progress
    await prisma.bulkOperation.update({
      where: { id: bulkOperationId },
      data: {
        processedItems: i + 1,
        successCount,
        failureCount,
        results,
      },
    });

    // Report progress to job
    await job.updateProgress((i + 1) / operation.contentIds.length * 100);
  }

  // Determine final status
  const finalStatus = failureCount === 0
    ? 'COMPLETED'
    : successCount === 0
      ? 'FAILED'
      : 'PARTIALLY_COMPLETED';

  await prisma.bulkOperation.update({
    where: { id: bulkOperationId },
    data: {
      status: finalStatus,
      completedAt: new Date(),
    },
  });
}, { connection: redis });

async function processItem(
  operation: BulkOperation,
  contentId: string
): Promise<void> {
  const params = operation.parameters as Record<string, any>;

  switch (operation.operation) {
    case 'PUBLISH':
      await publishContent(operation.contentType, contentId);
      break;

    case 'UNPUBLISH':
      await unpublishContent(operation.contentType, contentId);
      break;

    case 'DELETE':
      await softDeleteContent(operation.contentType, contentId);
      break;

    case 'HARD_DELETE':
      await hardDeleteContent(operation.contentType, contentId);
      break;

    case 'UPDATE_FIELDS':
      await updateContentFields(operation.contentType, contentId, params.fields);
      break;

    case 'ADD_TAGS':
      await addTagsToPost(contentId, params.tags);
      break;

    case 'REMOVE_TAGS':
      await removeTagsFromPost(contentId, params.tags);
      break;

    case 'ADD_CATEGORIES':
      await addCategoriesToPost(contentId, params.categories);
      break;

    case 'CHANGE_AUTHOR':
      await changePostAuthor(contentId, params.author_id);
      break;

    case 'DUPLICATE':
      await duplicateContent(operation.contentType, contentId, params);
      break;

    case 'MOVE_LOCALE':
      await moveToLocale(operation.contentType, contentId, params.target_locale);
      break;

    case 'WORKFLOW_SUBMIT':
      await submitForReview(operation.contentType, contentId);
      break;

    default:
      throw new Error(`Unknown operation: ${operation.operation}`);
  }
}
```

### Export Worker

```typescript
// src/workers/bulk-export.worker.ts

async function processExport(operation: BulkOperation): Promise<string> {
  const params = operation.parameters as ExportParams;
  const items: any[] = [];

  for (const contentId of operation.contentIds) {
    const content = await getFullContent(operation.contentType, contentId);

    if (params.include_versions) {
      content.versions = await getVersionHistory(operation.contentType, contentId);
    }

    items.push(content);
  }

  // Generate file
  let fileContent: string;
  let mimeType: string;
  let extension: string;

  if (params.format === 'json') {
    fileContent = JSON.stringify({ data: items, exported_at: new Date() }, null, 2);
    mimeType = 'application/json';
    extension = 'json';
  } else {
    fileContent = convertToCSV(items);
    mimeType = 'text/csv';
    extension = 'csv';
  }

  // Upload to storage
  const filename = `export-${operation.id}.${extension}`;
  const url = await uploadToStorage(filename, fileContent, mimeType);

  // Update operation with download URL
  await prisma.bulkOperation.update({
    where: { id: operation.id },
    data: {
      results: { download_url: url, expires_at: addDays(new Date(), 7) },
    },
  });

  return url;
}
```

## Admin UI Integration

### Multi-Select in Content List

```
┌─────────────────────────────────────────────────────────────────┐
│ Pages                                      [+ New Page]         │
├─────────────────────────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ ☑ 3 selected                                                ││
│ │ [Publish] [Unpublish] [Delete] [Export] [More ▾]           ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ☑ □ Title              Type           Status      Updated      │
│ ─────────────────────────────────────────────────────────────── │
│ ☑ ☑ Homepage           Landing        Draft       2h ago       │
│ ☑ ☑ About Us           Standard       Published   Yesterday    │
│ ☑ ☑ Contact            Standard       Draft       3 days ago   │
│ □ □ Products           Landing        Published   1 week ago   │
│ □ □ Blog               Standard       Published   2 weeks ago  │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│ Select: [All] [None] [Published] [Drafts]                       │
└─────────────────────────────────────────────────────────────────┘
```

### Bulk Action Dialog

```
┌─────────────────────────────────────────────────────────────────┐
│ Publish 3 Pages                                        [×]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ You are about to publish the following pages:                   │
│                                                                 │
│ • Homepage                                                      │
│ • About Us                                                      │
│ • Contact                                                       │
│                                                                 │
│ ⚠️ 1 item requires workflow approval before publishing:        │
│    • Homepage (currently in Editorial Review)                   │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ ☐ Skip items that require approval                             │
│                                                                 │
│                              [Cancel]  [Publish 2 Pages]       │
└─────────────────────────────────────────────────────────────────┘
```

### Bulk Operation Progress

```
┌─────────────────────────────────────────────────────────────────┐
│ Publishing Pages...                                    [×]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Progress: 2 of 3 completed                                      │
│                                                                 │
│ ████████████████████░░░░░░░░░░  66%                            │
│                                                                 │
│ ✓ Homepage                      Published                       │
│ ✓ About Us                      Published                       │
│ ⏳ Contact                       Processing...                   │
│                                                                 │
│                                            [Cancel Operation]   │
└─────────────────────────────────────────────────────────────────┘
```

### Bulk Operation Complete

```
┌─────────────────────────────────────────────────────────────────┐
│ Operation Complete                                     [×]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ✅ 2 of 3 pages published successfully                          │
│                                                                 │
│ Results:                                                        │
│                                                                 │
│ ✓ Homepage                      Published                       │
│ ✓ About Us                      Published                       │
│ ✗ Contact                       Failed: Workflow approval       │
│                                 required                        │
│                                                                 │
│                                                [Done]           │
└─────────────────────────────────────────────────────────────────┘
```

### Bulk Update Fields Dialog

```
┌─────────────────────────────────────────────────────────────────┐
│ Update 5 Posts                                         [×]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Select fields to update:                                        │
│                                                                 │
│ ☑ Author                                                        │
│   [Jane Editor ▾]                                              │
│                                                                 │
│ ☑ Featured                                                      │
│   (•) Yes  ( ) No                                              │
│                                                                 │
│ ☐ Categories                                                    │
│   [Select categories...]                                        │
│                                                                 │
│ ☑ Tags                                                          │
│   [announcement] [featured] [×]  [Add tag...]                  │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ These changes will be applied to:                               │
│ • Post 1, Post 2, Post 3, Post 4, Post 5                       │
│                                                                 │
│                              [Cancel]  [Update 5 Posts]        │
└─────────────────────────────────────────────────────────────────┘
```

## Selection Helpers

### Smart Selection

```typescript
// src/hooks/use-bulk-selection.ts

export function useBulkSelection<T extends { id: string; status: string }>(
  items: T[]
) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const selectAll = () => {
    setSelected(new Set(items.map(i => i.id)));
  };

  const selectNone = () => {
    setSelected(new Set());
  };

  const selectByStatus = (status: string) => {
    setSelected(new Set(items.filter(i => i.status === status).map(i => i.id)));
  };

  const toggleItem = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelected(next);
  };

  const isAllSelected = selected.size === items.length;
  const isNoneSelected = selected.size === 0;
  const selectedItems = items.filter(i => selected.has(i.id));

  return {
    selected,
    selectedItems,
    selectAll,
    selectNone,
    selectByStatus,
    toggleItem,
    isAllSelected,
    isNoneSelected,
  };
}
```

## Validation

### Pre-Operation Checks

```typescript
async function validateBulkOperation(
  operation: BulkOperationType,
  contentType: ContentType,
  contentIds: string[],
  userId: string
): Promise<ValidationResult> {
  const errors: ValidationError[] = [];
  const warnings: ValidationWarning[] = [];
  const validIds: string[] = [];

  for (const contentId of contentIds) {
    const content = await getContent(contentType, contentId);

    if (!content) {
      errors.push({
        contentId,
        message: 'Content not found',
      });
      continue;
    }

    // Check permissions
    const canPerform = await checkPermission(userId, operation, content);
    if (!canPerform) {
      errors.push({
        contentId,
        message: 'Permission denied',
      });
      continue;
    }

    // Operation-specific validation
    switch (operation) {
      case 'PUBLISH':
        if (content.status === 'published') {
          warnings.push({
            contentId,
            message: 'Already published',
          });
        }
        if (content.workflowStatus === 'IN_PROGRESS') {
          warnings.push({
            contentId,
            message: 'Requires workflow approval',
            canSkip: true,
          });
        }
        break;

      case 'DELETE':
        if (content.status === 'published') {
          warnings.push({
            contentId,
            message: 'Will unpublish before deleting',
          });
        }
        break;

      case 'HARD_DELETE':
        warnings.push({
          contentId,
          message: 'Cannot be undone',
        });
        break;
    }

    validIds.push(contentId);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    validIds,
    skipIds: contentIds.filter(id => !validIds.includes(id)),
  };
}
```

## Rate Limits

| Operation | Max Items | Notes |
|-----------|-----------|-------|
| Publish | 100 | Per request |
| Unpublish | 100 | Per request |
| Delete | 50 | Per request |
| Hard Delete | 25 | Per request |
| Update Fields | 100 | Per request |
| Export | 500 | Per request |
| Duplicate | 50 | Per request |

## Permissions

| Action | Owner | Admin | Editor | Viewer |
|--------|-------|-------|--------|--------|
| Bulk publish | ✓ | ✓ | ✓ | ✗ |
| Bulk unpublish | ✓ | ✓ | ✓ | ✗ |
| Bulk delete | ✓ | ✓ | ✓ | ✗ |
| Bulk hard delete | ✓ | ✓ | ✗ | ✗ |
| Bulk update fields | ✓ | ✓ | ✓ | ✗ |
| Bulk export | ✓ | ✓ | ✓ | ✓ |
| Bulk duplicate | ✓ | ✓ | ✓ | ✗ |

## Deliverables

1. BulkOperation database model
2. Bulk operation API endpoints
3. Bulk operation worker
4. Export worker with file generation
5. Multi-select UI components
6. Bulk action dialogs
7. Progress tracking UI
8. Pre-operation validation
9. Selection helpers
10. Test suite

## Acceptance Criteria

- [ ] Can select multiple items in content list
- [ ] Bulk publish works for eligible items
- [ ] Bulk unpublish reverts to draft
- [ ] Bulk delete soft-deletes items
- [ ] Bulk update modifies specified fields
- [ ] Export generates downloadable file
- [ ] Progress updates in real-time
- [ ] Can cancel in-progress operations
- [ ] Failed items don't block others
- [ ] Results show per-item status
- [ ] Validation warns about issues before starting
- [ ] Rate limits enforced
- [ ] Audit log captures bulk operations
