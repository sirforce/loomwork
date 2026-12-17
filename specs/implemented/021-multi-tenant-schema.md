# 021 - Multi-Tenant Database Schema

## Dependencies
- 002-database-schema (supersedes parts of this)

## Overview

Updates the database schema to support multi-tenancy with environments. This affects both the Admin UI database and the CMS API database.

## Architecture

Two databases:
1. **Admin Database**: Users, tenants, environments, memberships, API keys
2. **CMS Database**: Content, scoped by `tenantId` + `environmentId`

## Admin Database Schema

```prisma
// admin/prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
  output   = "./generated/client"
}

datasource db {
  provider = "postgresql"
  url      = env("ADMIN_DATABASE_URL")
}

// ============================================================================
// Users & Authentication
// ============================================================================

model User {
  id              String    @id @default(cuid())
  email           String    @unique
  emailVerified   DateTime?
  name            String?
  image           String?
  passwordHash    String?   // Null if OAuth-only
  isSuperAdmin    Boolean   @default(false)
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  // BetterAuth relations
  sessions        Session[]
  accounts        Account[]

  // CMS relations
  memberships     TenantMember[]
  invitesSent     Invite[]       @relation("InviteSender")
  invitesReceived Invite[]       @relation("InviteRecipient")
  auditLogs       AuditLog[]

  @@index([email])
}

model Session {
  id           String   @id @default(cuid())
  sessionToken String   @unique
  userId       String
  expires      DateTime
  createdAt    DateTime @default(now())

  // Active context
  activeTenantId      String?
  activeEnvironmentId String?

  user        User         @relation(fields: [userId], references: [id], onDelete: Cascade)
  tenant      Tenant?      @relation(fields: [activeTenantId], references: [id])
  environment Environment? @relation(fields: [activeEnvironmentId], references: [id])

  @@index([userId])
  @@index([sessionToken])
}

model Account {
  id                String  @id @default(cuid())
  userId            String
  type              String  // "oauth" | "credentials"
  provider          String  // "google" | "credentials"
  providerAccountId String
  refresh_token     String? @db.Text
  access_token      String? @db.Text
  expires_at        Int?
  token_type        String?
  scope             String?
  id_token          String? @db.Text

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([provider, providerAccountId])
  @@index([userId])
}

model VerificationToken {
  identifier String
  token      String   @unique
  expires    DateTime

  @@unique([identifier, token])
}

// ============================================================================
// Tenants & Environments
// ============================================================================

model Tenant {
  id          String   @id @default(cuid())
  name        String
  slug        String   @unique
  description String?
  logo        String?  // URL
  settings    Json     @default("{}")
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  environments Environment[]
  members      TenantMember[]
  invites      Invite[]
  sessions     Session[]
  auditLogs    AuditLog[]

  @@index([slug])
}

model Environment {
  id        String          @id @default(cuid())
  tenantId  String
  name      String          // "Development", "Staging", "Production"
  slug      String          // "development", "staging", "production"
  type      EnvironmentType
  color     String?         // Hex color for UI
  isDefault Boolean         @default(false)
  settings  Json            @default("{}")
  createdAt DateTime        @default(now())
  updatedAt DateTime        @updatedAt

  tenant    Tenant           @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  apiKeys   ApiKey[]
  members   EnvironmentAccess[]
  sessions  Session[]

  @@unique([tenantId, slug])
  @@index([tenantId])
}

enum EnvironmentType {
  DEVELOPMENT
  STAGING
  PRODUCTION
}

// ============================================================================
// Team Membership & Permissions
// ============================================================================

model TenantMember {
  id        String     @id @default(cuid())
  userId    String
  tenantId  String
  role      TenantRole @default(VIEWER)
  createdAt DateTime   @default(now())
  updatedAt DateTime   @updatedAt

  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)

  // Per-environment role overrides
  environmentAccess EnvironmentAccess[]

  @@unique([userId, tenantId])
  @@index([tenantId])
  @@index([userId])
}

enum TenantRole {
  OWNER   // Full control, billing, can delete tenant
  ADMIN   // Manage team, settings, schemas
  EDITOR  // Create/edit content
  VIEWER  // Read-only access
}

model EnvironmentAccess {
  id         String     @id @default(cuid())
  memberId   String
  environmentId String
  role       TenantRole // Override role for this environment

  member      TenantMember @relation(fields: [memberId], references: [id], onDelete: Cascade)
  environment Environment  @relation(fields: [environmentId], references: [id], onDelete: Cascade)

  @@unique([memberId, environmentId])
  @@index([environmentId])
}

// ============================================================================
// Invitations
// ============================================================================

model Invite {
  id          String       @id @default(cuid())
  email       String
  tenantId    String
  role        TenantRole   @default(EDITOR)
  token       String       @unique
  expiresAt   DateTime
  acceptedAt  DateTime?
  createdAt   DateTime     @default(now())

  senderId    String
  recipientId String?      // Set when accepted

  tenant    Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  sender    User   @relation("InviteSender", fields: [senderId], references: [id])
  recipient User?  @relation("InviteRecipient", fields: [recipientId], references: [id])

  // Which environments they'll have access to
  environmentAccess InviteEnvironmentAccess[]

  @@index([email])
  @@index([token])
  @@index([tenantId])
}

model InviteEnvironmentAccess {
  id            String     @id @default(cuid())
  inviteId      String
  environmentId String
  role          TenantRole

  invite Invite @relation(fields: [inviteId], references: [id], onDelete: Cascade)

  @@unique([inviteId, environmentId])
}

// ============================================================================
// API Keys
// ============================================================================

model ApiKey {
  id            String    @id @default(cuid())
  name          String
  keyHash       String    @unique  // SHA-256 hash of the key
  keyPrefix     String              // First 8 chars for display
  type          ApiKeyType
  environmentId String
  lastUsedAt    DateTime?
  expiresAt     DateTime?
  createdAt     DateTime  @default(now())
  createdById   String?

  environment Environment @relation(fields: [environmentId], references: [id], onDelete: Cascade)

  @@index([keyHash])
  @@index([environmentId])
}

enum ApiKeyType {
  READ
  WRITE
}

// ============================================================================
// Audit Logging
// ============================================================================

model AuditLog {
  id          String   @id @default(cuid())
  userId      String?
  tenantId    String?
  action      String   // "user.login", "content.create", "invite.sent"
  resource    String?  // "page:abc123", "post:xyz789"
  metadata    Json?
  ipAddress   String?
  userAgent   String?
  createdAt   DateTime @default(now())

  user   User?   @relation(fields: [userId], references: [id])
  tenant Tenant? @relation(fields: [tenantId], references: [id])

  @@index([userId])
  @@index([tenantId])
  @@index([createdAt])
  @@index([action])
}
```

## CMS Database Schema Updates

Update the CMS database to scope content by tenant and environment:

```prisma
// api/prisma/schema.prisma (additions/changes)

// Add to all content tables:
model Page {
  id            String        @id @default(cuid())
  tenantId      String        // NEW
  environmentId String        // NEW
  slug          String
  pageTypeId    String?
  status        ContentStatus @default(DRAFT)
  publishedAt   DateTime?
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt
  deletedAt     DateTime?

  pageType PageType?     @relation(fields: [pageTypeId], references: [id])
  versions PageVersion[]

  // Unique per tenant+environment
  @@unique([tenantId, environmentId, slug])
  @@index([tenantId, environmentId])
  @@index([status])
}

model PageType {
  id            String   @id @default(cuid())
  tenantId      String   // NEW
  environmentId String   // NEW
  name          String
  slug          String
  schema        Json
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  pages Page[]

  @@unique([tenantId, environmentId, slug])
  @@index([tenantId, environmentId])
}

// Similar changes for:
// - Collection
// - CollectionItem
// - Post
// - Author
// - Category
// - Tag
// - Media
// - Webhook
```

## Key Relationships

```
User
  └── TenantMember (many)
        ├── Tenant
        └── EnvironmentAccess (many)
              └── Environment

Tenant
  └── Environment (many)
        └── ApiKey (many)
              ├── READ key
              └── WRITE key

Content (Pages, Posts, etc.)
  ├── tenantId
  └── environmentId
```

## Permission Resolution

```typescript
// Get effective role for user in environment
async function getEffectiveRole(
  userId: string,
  tenantId: string,
  environmentId: string
): Promise<TenantRole | null> {
  const membership = await prisma.tenantMember.findUnique({
    where: { userId_tenantId: { userId, tenantId } },
    include: {
      environmentAccess: {
        where: { environmentId },
      },
    },
  });

  if (!membership) return null;

  // Check for environment-specific override
  const envAccess = membership.environmentAccess[0];
  if (envAccess) {
    return envAccess.role;
  }

  // Fall back to tenant-level role
  return membership.role;
}
```

## Default Environment Setup

When creating a tenant, automatically create default environments:

```typescript
async function createTenant(data: CreateTenantInput): Promise<Tenant> {
  return prisma.tenant.create({
    data: {
      name: data.name,
      slug: data.slug,
      environments: {
        create: [
          {
            name: 'Development',
            slug: 'development',
            type: 'DEVELOPMENT',
            color: '#22c55e', // Green
            isDefault: true,
          },
          {
            name: 'Staging',
            slug: 'staging',
            type: 'STAGING',
            color: '#f59e0b', // Amber
          },
          {
            name: 'Production',
            slug: 'production',
            type: 'PRODUCTION',
            color: '#ef4444', // Red
          },
        ],
      },
    },
  });
}
```

## API Key Scope

API keys are scoped to environments, not tenants:

```typescript
// When creating API key
const key = generateSecureKey();
const keyHash = hashKey(key);

await prisma.apiKey.create({
  data: {
    name: 'Production Read Key',
    keyHash,
    keyPrefix: key.substring(0, 8),
    type: 'READ',
    environmentId: environment.id,
  },
});

// When authenticating request
async function authenticateApiKey(token: string) {
  const keyHash = hashKey(token);

  const apiKey = await prisma.apiKey.findUnique({
    where: { keyHash },
    include: {
      environment: {
        include: { tenant: true },
      },
    },
  });

  if (!apiKey) throw new UnauthorizedError();

  return {
    tenantId: apiKey.environment.tenant.id,
    environmentId: apiKey.environment.id,
    type: apiKey.type,
  };
}
```

## Migration Strategy

1. Create Admin database with new schema
2. Migrate CMS database:
   - Add `tenantId` and `environmentId` columns
   - Create default tenant and environment for existing data
   - Backfill existing content with default tenant/env
   - Add unique constraints

## Deliverables

1. Admin database Prisma schema
2. CMS database schema updates
3. Migration scripts
4. Permission resolution functions
5. Default environment creation
6. API key scoping

## Acceptance Criteria

- [ ] Admin database schema creates successfully
- [ ] CMS database migrated with new columns
- [ ] Users can belong to multiple tenants
- [ ] Users can have different roles per environment
- [ ] API keys scoped to specific environments
- [ ] Content isolated by tenant+environment
- [ ] Default environments created with new tenant
- [ ] Audit logs track tenant context
