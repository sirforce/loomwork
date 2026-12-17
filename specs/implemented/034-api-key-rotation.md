# 034 - API Key Rotation

## Dependencies
- 003-authentication
- 021-multi-tenant-schema
- 026-api-key-management
- 027-audit-logging

## Overview

Implement primary/secondary API key pairs with rotation support, enabling zero-downtime key transitions. Secondary keys are time-limited and auto-expire if not promoted. Tenant and platform administrators can manage keys programmatically via API.

## Key Pair Model

### Concepts

- **Primary Key**: Active production key, fully functional
- **Secondary Key**: Transition key, time-limited, same permissions as primary
- **Rotation**: Promote secondary to primary, invalidate old primary
- **Grace Period**: Time secondary key remains valid (configurable)

### Lifecycle

```
1. Create Environment → Primary key generated
2. Generate Secondary → Secondary key created (time-limited)
3. Deploy Secondary → Application uses secondary key
4. Rotate → Secondary becomes primary, old primary invalidated
5. (Optional) New Secondary → Generate new secondary for next rotation
```

## Database Schema

```prisma
model ApiKey {
  id              String   @id @default(cuid())
  tenantId        String
  environmentId   String

  // Key details
  name            String
  keyHash         String   @unique    // SHA-256 hash of the key
  keyPrefix       String              // First 8 chars for identification
  keyType         ApiKeyType          // READ or WRITE
  keyRole         ApiKeyRole          // PRIMARY or SECONDARY

  // Secondary key specifics
  promotedFromId  String?             // If promoted, reference to previous
  expiresAt       DateTime?           // Auto-expiry for secondary keys
  gracePeriodDays Int       @default(7)

  // Status
  status          ApiKeyStatus @default(ACTIVE)
  lastUsedAt      DateTime?
  usageCount      Int       @default(0)

  // Metadata
  createdById     String
  createdAt       DateTime  @default(now())
  revokedAt       DateTime?
  revokedById     String?
  revokeReason    String?

  // Relations
  tenant          Tenant    @relation(fields: [tenantId], references: [id])
  environment     Environment @relation(fields: [environmentId], references: [id])
  createdBy       User      @relation("CreatedApiKeys", fields: [createdById], references: [id])
  revokedBy       User?     @relation("RevokedApiKeys", fields: [revokedById], references: [id])
  promotedFrom    ApiKey?   @relation("KeyPromotion", fields: [promotedFromId], references: [id])
  promotedTo      ApiKey?   @relation("KeyPromotion")

  @@index([tenantId, environmentId])
  @@index([keyHash])
  @@index([status])
  @@index([expiresAt])
}

enum ApiKeyType {
  READ
  WRITE
}

enum ApiKeyRole {
  PRIMARY
  SECONDARY
}

enum ApiKeyStatus {
  ACTIVE
  EXPIRED
  REVOKED
  ROTATED       // Old primary after rotation
}
```

## API Endpoints

### Key Management API

All endpoints require authentication as Tenant Admin/Owner or Platform Admin.

#### List Keys

```
GET /api/v1/keys/
```

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| environment_id | string | Filter by environment |
| type | string | Filter by READ or WRITE |
| role | string | Filter by PRIMARY or SECONDARY |
| status | string | Filter by status |

**Response:**
```json
{
  "data": [
    {
      "id": "key_abc123",
      "name": "Production Read Key",
      "prefix": "cms_rd_ab",
      "type": "read",
      "role": "primary",
      "status": "active",
      "environment": {
        "id": "env_prod",
        "name": "Production",
        "slug": "production"
      },
      "last_used_at": "2024-01-15T10:30:00Z",
      "usage_count": 15420,
      "created_at": "2024-01-01T00:00:00Z"
    },
    {
      "id": "key_def456",
      "name": "Production Read Key (Secondary)",
      "prefix": "cms_rd_de",
      "type": "read",
      "role": "secondary",
      "status": "active",
      "environment": {
        "id": "env_prod",
        "name": "Production",
        "slug": "production"
      },
      "expires_at": "2024-01-22T00:00:00Z",
      "grace_period_days": 7,
      "last_used_at": "2024-01-15T09:00:00Z",
      "usage_count": 50,
      "created_at": "2024-01-15T00:00:00Z"
    }
  ]
}
```

#### Create Key

```
POST /api/v1/keys/
```

**Request Body:**
```json
{
  "environment_id": "env_prod",
  "name": "Production Read Key",
  "type": "read"
}
```

Creates a PRIMARY key. First key of each type per environment is always primary.

**Response:**
```json
{
  "data": {
    "id": "key_abc123",
    "name": "Production Read Key",
    "prefix": "cms_rd_ab",
    "type": "read",
    "role": "primary",
    "key": "cms_rd_abc123xyz789...",
    "status": "active",
    "created_at": "2024-01-15T10:30:00Z"
  },
  "warning": "This is the only time the full key will be displayed. Store it securely."
}
```

#### Generate Secondary Key

```
POST /api/v1/keys/{keyId}/secondary/
```

**Request Body:**
```json
{
  "grace_period_days": 14,
  "name": "Production Read Key (Rotation Jan 2024)"
}
```

**Response:**
```json
{
  "data": {
    "id": "key_def456",
    "name": "Production Read Key (Rotation Jan 2024)",
    "prefix": "cms_rd_de",
    "type": "read",
    "role": "secondary",
    "key": "cms_rd_def456abc...",
    "status": "active",
    "expires_at": "2024-01-29T10:30:00Z",
    "grace_period_days": 14,
    "primary_key_id": "key_abc123",
    "created_at": "2024-01-15T10:30:00Z"
  },
  "warning": "This is the only time the full key will be displayed. Store it securely."
}
```

#### Rotate Keys

```
POST /api/v1/keys/{primaryKeyId}/rotate/
```

Promotes the secondary key to primary and invalidates the old primary.

**Request Body:**
```json
{
  "revoke_old_immediately": false,
  "old_key_grace_hours": 24
}
```

**Response:**
```json
{
  "data": {
    "new_primary": {
      "id": "key_def456",
      "role": "primary",
      "status": "active"
    },
    "old_primary": {
      "id": "key_abc123",
      "role": "primary",
      "status": "rotated",
      "valid_until": "2024-01-16T10:30:00Z"
    }
  },
  "message": "Rotation complete. Old key valid for 24 more hours."
}
```

#### Extend Secondary Key

```
POST /api/v1/keys/{secondaryKeyId}/extend/
```

**Request Body:**
```json
{
  "additional_days": 7
}
```

**Response:**
```json
{
  "data": {
    "id": "key_def456",
    "expires_at": "2024-02-05T10:30:00Z",
    "extended_by_days": 7
  }
}
```

#### Revoke Key

```
DELETE /api/v1/keys/{keyId}/
```

**Request Body:**
```json
{
  "reason": "Compromised - exposed in public repository"
}
```

**Response:**
```json
{
  "data": {
    "id": "key_abc123",
    "status": "revoked",
    "revoked_at": "2024-01-15T10:30:00Z",
    "reason": "Compromised - exposed in public repository"
  }
}
```

#### Set Key (Platform Admin Only)

```
PUT /api/v1/keys/set/
```

Allows platform administrators to explicitly set an API key value for an environment. This is useful for:
- Migrating from another CMS with existing API keys
- Setting known keys for testing environments
- Disaster recovery scenarios
- Synchronizing keys across multiple deployments

**Request Body:**
```json
{
  "tenant_id": "tenant_abc123",
  "environment_id": "env_prod",
  "type": "read",
  "key": "cms_rd_custom_key_value_here_abc123xyz",
  "name": "Migrated Production Read Key",
  "replace_existing": true,
  "reason": "Migration from legacy CMS"
}
```

| Field | Required | Description |
|-------|----------|-------------|
| tenant_id | Yes | Target tenant ID |
| environment_id | Yes | Target environment ID |
| type | Yes | `read` or `write` |
| key | Yes | Full key value (must match format `cms_{rd|wr}_*`) |
| name | No | Display name for the key |
| replace_existing | No | If true, revokes existing primary key of same type (default: false) |
| reason | Yes | Audit reason for setting the key |

**Response:**
```json
{
  "data": {
    "id": "key_new123",
    "name": "Migrated Production Read Key",
    "prefix": "cms_rd_cu",
    "type": "read",
    "role": "primary",
    "status": "active",
    "tenant_id": "tenant_abc123",
    "environment_id": "env_prod",
    "created_at": "2024-01-15T10:30:00Z",
    "replaced_key_id": "key_old456"
  },
  "warning": "This key was set by platform admin. Ensure the key value is stored securely."
}
```

**Validation Rules:**
- Key must match format: `cms_rd_` or `cms_wr_` prefix + 32+ alphanumeric characters
- Key must not already exist in the system (to prevent duplicates)
- If `replace_existing: false` and a primary key exists, returns 409 Conflict

**Error Responses:**

```json
// 400 - Invalid key format
{
  "error": "validation_error",
  "message": "Key must match format: cms_{rd|wr}_{32+ alphanumeric chars}"
}

// 409 - Key already exists
{
  "error": "conflict",
  "message": "A primary read key already exists for this environment. Set replace_existing: true to replace it."
}

// 409 - Duplicate key
{
  "error": "conflict",
  "message": "This key value already exists in the system"
}
```

### Key Validation

When validating an API key:

```typescript
async function validateApiKey(keyValue: string): Promise<ApiKeyContext | null> {
  const keyHash = hashKey(keyValue);

  const key = await prisma.apiKey.findUnique({
    where: { keyHash },
    include: {
      tenant: true,
      environment: true,
    },
  });

  if (!key) return null;

  // Check status
  if (key.status === 'REVOKED') {
    throw new UnauthorizedError('API key has been revoked');
  }

  if (key.status === 'ROTATED') {
    // Check if still in grace period
    if (key.revokedAt && new Date() > key.revokedAt) {
      throw new UnauthorizedError('API key has been rotated and is no longer valid');
    }
  }

  // Check expiry for secondary keys
  if (key.keyRole === 'SECONDARY' && key.expiresAt) {
    if (new Date() > key.expiresAt) {
      // Mark as expired
      await prisma.apiKey.update({
        where: { id: key.id },
        data: { status: 'EXPIRED' },
      });
      throw new UnauthorizedError('Secondary API key has expired');
    }
  }

  // Update usage stats
  await prisma.apiKey.update({
    where: { id: key.id },
    data: {
      lastUsedAt: new Date(),
      usageCount: { increment: 1 },
    },
  });

  return {
    keyId: key.id,
    keyType: key.keyType,
    keyRole: key.keyRole,
    tenantId: key.tenantId,
    environmentId: key.environmentId,
    tenant: key.tenant,
    environment: key.environment,
  };
}
```

## Key Generation

### Format

```
cms_{type}_{random}

Type prefixes:
- rd = Read key
- wr = Write key

Examples:
- cms_rd_abc123xyz789def456...  (Read key)
- cms_wr_xyz789abc123def456...  (Write key)
```

### Generation

```typescript
function generateApiKey(type: ApiKeyType): { key: string; hash: string; prefix: string } {
  const typePrefix = type === 'READ' ? 'rd' : 'wr';
  const random = crypto.randomBytes(32).toString('base64url');
  const key = `cms_${typePrefix}_${random}`;
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  const prefix = key.substring(0, 10);

  return { key, hash, prefix };
}
```

## Expiration Worker

```typescript
// src/workers/key-expiration.worker.ts

async function processExpiredKeys() {
  // Find and expire secondary keys past their expiration
  const expiredSecondary = await prisma.apiKey.updateMany({
    where: {
      keyRole: 'SECONDARY',
      status: 'ACTIVE',
      expiresAt: { lt: new Date() },
    },
    data: {
      status: 'EXPIRED',
    },
  });

  if (expiredSecondary.count > 0) {
    logger.info(`Expired ${expiredSecondary.count} secondary keys`);
  }

  // Find and fully invalidate rotated keys past grace period
  const expiredRotated = await prisma.apiKey.updateMany({
    where: {
      status: 'ROTATED',
      revokedAt: { lt: new Date() },
    },
    data: {
      status: 'REVOKED',
    },
  });

  if (expiredRotated.count > 0) {
    logger.info(`Invalidated ${expiredRotated.count} rotated keys`);
  }
}

// Run every hour
keyExpirationQueue.add('process', {}, {
  repeat: { cron: '0 * * * *' },
});
```

## Admin UI Integration

### Key Management Panel

```
┌─────────────────────────────────────────────────────────────────┐
│ API Keys - Production                          [+ Generate Key] │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Read Keys                                                       │
│ ───────────────────────────────────────────────────────────────│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 🔑 Production Read Key                           PRIMARY    ││
│ │ Prefix: cms_rd_ab...                                        ││
│ │ Created: Jan 1, 2024 • Last used: 2 min ago                 ││
│ │ Usage: 15,420 requests                                      ││
│ │                                                             ││
│ │ [Generate Secondary]  [View Usage]  [Revoke]                ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 🔑 Production Read Key (Rotation)             SECONDARY    ││
│ │ Prefix: cms_rd_de...                                        ││
│ │ Created: Jan 15, 2024 • Last used: 1 hour ago              ││
│ │ ⏱️ Expires: Jan 22, 2024 (7 days)                           ││
│ │                                                             ││
│ │ [Promote to Primary]  [Extend]  [Revoke]                    ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ Write Keys                                                      │
│ ───────────────────────────────────────────────────────────────│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 🔑 Production Write Key                          PRIMARY    ││
│ │ Prefix: cms_wr_gh...                                        ││
│ │ Created: Jan 1, 2024 • Last used: Yesterday                 ││
│ │ Usage: 342 requests                                         ││
│ │                                                             ││
│ │ [Generate Secondary]  [View Usage]  [Revoke]                ││
│ └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### Rotation Flow

```
┌─────────────────────────────────────────────────────────────────┐
│ Rotate API Key                                         [×]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ You are about to rotate:                                        │
│ 🔑 Production Read Key (cms_rd_ab...)                          │
│                                                                 │
│ This will:                                                      │
│ ✓ Promote secondary key (cms_rd_de...) to primary              │
│ ✓ Invalidate current primary key                               │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Grace Period for Old Key                                        │
│                                                                 │
│ ( ) Revoke immediately - old key stops working now             │
│ (•) Grace period - old key valid for: [24 hours ▾]            │
│                                                                 │
│ ⚠️ Warning: Ensure all applications have been updated to use   │
│    the secondary key before rotating.                           │
│                                                                 │
│                                 [Cancel]  [Rotate Keys]        │
└─────────────────────────────────────────────────────────────────┘
```

### Key Creation Response

```
┌─────────────────────────────────────────────────────────────────┐
│ Secondary Key Generated                                [×]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ⚠️ Copy this key now - it won't be shown again!                │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ cms_rd_def456abc123xyz789qrs012tuv345wxy678zab901...       ││
│ │                                                   [Copy]    ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ Details:                                                        │
│ • Type: Read                                                    │
│ • Role: Secondary                                               │
│ • Expires: Jan 22, 2024 (7 days)                               │
│                                                                 │
│ Next Steps:                                                     │
│ 1. Update your application to use this key                     │
│ 2. Verify the application works correctly                      │
│ 3. Rotate to promote this key to primary                       │
│                                                                 │
│                                        [I've Copied the Key]   │
└─────────────────────────────────────────────────────────────────┘
```

### Platform Admin: Set Key Override

Platform administrators see an additional option to explicitly set API keys for any tenant/environment.

```
┌─────────────────────────────────────────────────────────────────┐
│ Set API Key (Platform Admin)                           [×]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ⚠️ This allows setting a specific key value for an environment. │
│    Use for migrations or disaster recovery only.                │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Target                                                          │
│                                                                 │
│ Tenant:      [Acme Corp ▾]                                     │
│ Environment: [Production ▾]                                    │
│ Key Type:    (•) Read  ( ) Write                               │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Key Value                                                       │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ cms_rd_                                                     ││
│ └─────────────────────────────────────────────────────────────┘│
│ Must start with cms_rd_ (read) or cms_wr_ (write)              │
│ Minimum 40 characters total                                     │
│                                                                 │
│ Display Name (optional)                                         │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Migrated Production Key                                     ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ ⚠️ This environment already has a primary read key:            │
│    cms_rd_ab... (created Jan 1, 2024)                          │
│                                                                 │
│ ☑ Replace existing key (will be revoked)                       │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Reason (required for audit)                                     │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Migration from a previous CMS instance                    ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│                                     [Cancel]  [Set API Key]    │
└─────────────────────────────────────────────────────────────────┘
```

#### Platform Admin Key Management View

Platform admins see a global key management view across all tenants:

```
┌─────────────────────────────────────────────────────────────────┐
│ Platform: API Key Management                     [+ Set Key]   │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Filter: [All Tenants ▾] [All Environments ▾] [All Types ▾]    │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Acme Corp / Production                                      ││
│ │ ─────────────────────────────────────────────────────────── ││
│ │ 📖 Read:  cms_rd_ab... PRIMARY   Last used: 2 min ago      ││
│ │ 📝 Write: cms_wr_xy... PRIMARY   Last used: 1 hour ago     ││
│ │                                                             ││
│ │                          [View Details]  [Set Key]          ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Acme Corp / Development                                     ││
│ │ ─────────────────────────────────────────────────────────── ││
│ │ 📖 Read:  cms_rd_de... PRIMARY   Last used: Yesterday      ││
│ │ 📝 Write: cms_wr_fg... PRIMARY   Last used: 3 days ago     ││
│ │          cms_wr_hi... SECONDARY  Expires: Jan 22           ││
│ │                                                             ││
│ │                          [View Details]  [Set Key]          ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ TechStartup Inc / Production                                ││
│ │ ─────────────────────────────────────────────────────────── ││
│ │ 📖 Read:  (none)                                            ││
│ │ 📝 Write: (none)                                            ││
│ │                                                             ││
│ │                          [View Details]  [Set Key]          ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ Showing 3 of 15 environments                    [Load More]    │
└─────────────────────────────────────────────────────────────────┘
```

## Audit Events

All key operations are logged:

```typescript
const keyAuditEvents = {
  'key.created': 'API key created',
  'key.secondary.generated': 'Secondary key generated',
  'key.rotated': 'API key rotated',
  'key.extended': 'Secondary key extended',
  'key.revoked': 'API key revoked',
  'key.expired': 'API key expired automatically',
  'key.used.after_rotation': 'Rotated key used during grace period',
  'key.set_by_admin': 'API key explicitly set by platform admin',
  'key.replaced_by_admin': 'API key replaced by platform admin',
};
```

## Notifications

### Secondary Key Expiring

```
Subject: [CMS] Secondary API key expiring soon

Hi,

Your secondary API key for Production environment is expiring in 2 days.

Key: cms_rd_de... (Production Read Key - Secondary)
Expires: Jan 22, 2024

If you haven't completed your rotation:
- [Extend the key](https://admin.example.com/settings/api-keys)
- [Complete the rotation](https://admin.example.com/settings/api-keys)

If you no longer need this key, you can ignore this message.
```

### Key Rotated

```
Subject: [CMS] API key rotated successfully

Hi,

An API key rotation was completed:

Environment: Production
Key Type: Read
Old Key: cms_rd_ab... (now invalid)
New Key: cms_rd_de... (now primary)

Performed by: Jane Admin
Time: Jan 15, 2024 10:30 AM EST

If you didn't perform this action, please contact support immediately.
```

## Permissions

| Action | Platform Admin | Tenant Owner | Tenant Admin | Editor | Viewer |
|--------|----------------|--------------|--------------|--------|--------|
| List keys | ✓ All tenants | ✓ Tenant | ✓ Tenant | ✗ | ✗ |
| Create key | ✓ | ✓ | ✓ | ✗ | ✗ |
| Generate secondary | ✓ | ✓ | ✓ | ✗ | ✗ |
| Rotate | ✓ | ✓ | ✓ | ✗ | ✗ |
| Extend | ✓ | ✓ | ✓ | ✗ | ✗ |
| Revoke | ✓ | ✓ | ✓ | ✗ | ✗ |
| View usage | ✓ | ✓ | ✓ | ✗ | ✗ |
| **Set key (override)** | **✓** | **✗** | **✗** | **✗** | **✗** |

> **Note**: The "Set key" action is restricted to Platform Admins only because it allows setting arbitrary key values, which is a privileged operation needed only for migrations and disaster recovery.

## Deliverables

1. Updated ApiKey database model with role support
2. Secondary key generation endpoint
3. Key rotation endpoint
4. Key extension endpoint
5. Key expiration worker
6. Updated key validation logic
7. Admin UI key management updates
8. Rotation flow UI
9. Expiration notifications
10. Audit logging for all key operations
11. **Platform admin key set endpoint**
12. **Platform admin key management UI**
13. Test suite

## Acceptance Criteria

- [ ] Primary keys work indefinitely until revoked
- [ ] Secondary keys auto-expire after grace period
- [ ] Rotation promotes secondary to primary atomically
- [ ] Old primary has configurable grace period after rotation
- [ ] Both primary and secondary work simultaneously
- [ ] Expired keys return 401 with clear message
- [ ] Revoked keys return 401 immediately
- [ ] Email notifications sent before expiration
- [ ] All operations logged in audit trail
- [ ] API allows programmatic key management
- [ ] UI shows key status and expiration clearly
- [ ] Platform admin can set explicit key values for any environment
- [ ] Platform admin can replace existing keys with custom values
- [ ] Key format validation enforced on set operation
- [ ] Duplicate key values rejected across entire platform
- [ ] Set key operation requires audit reason
- [ ] Platform admin UI shows cross-tenant key overview
