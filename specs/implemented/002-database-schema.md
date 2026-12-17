# 002 - Database Schema

## Dependencies
- 001-project-setup-architecture (Prisma setup)

## Overview
Design the PostgreSQL database schema to support all CMS content types, multi-tenancy, localization, and the reference system between content.

## Schema Design Principles

1. **Multi-tenancy**: All content is scoped to an Organization
2. **Soft deletes**: Content is marked deleted, not removed
3. **Audit trails**: Track created/updated timestamps and actors
4. **JSON flexibility**: Use JSONB for dynamic field schemas
5. **Localization**: Support per-locale content versions

## Core Tables

### Organizations and Auth

```prisma
model Organization {
  id        String   @id @default(cuid())
  name      String
  slug      String   @unique
  settings  Json     @default("{}")  // Locales, default locale, etc.
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  // Relations
  users      User[]
  apiTokens  ApiToken[]
  pageTypes  PageType[]
  pages      Page[]
  collections Collection[]
  collectionItems CollectionItem[]
  posts      Post[]
  authors    Author[]
  categories Category[]
  tags       Tag[]
  media      Media[]
  webhooks   Webhook[]

  @@index([slug])
}

model User {
  id             String   @id @default(cuid())
  email          String
  passwordHash   String
  firstName      String?
  lastName       String?
  role           UserRole @default(EDITOR)
  organizationId String
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id])

  @@unique([email, organizationId])
  @@index([organizationId])
}

enum UserRole {
  OWNER
  ADMIN
  EDITOR
  VIEWER
}

model ApiToken {
  id             String    @id @default(cuid())
  name           String
  token          String    @unique  // Hashed
  tokenPrefix    String              // First 8 chars for identification
  type           TokenType
  organizationId String
  lastUsedAt     DateTime?
  expiresAt      DateTime?
  createdAt      DateTime  @default(now())

  organization Organization @relation(fields: [organizationId], references: [id])

  @@index([token])
  @@index([organizationId])
}

enum TokenType {
  READ    // Public content delivery
  WRITE   // Admin operations
}
```

### Pages

```prisma
model PageType {
  id             String   @id @default(cuid())
  name           String
  slug           String
  schema         Json     // Field definitions
  organizationId String
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id])
  pages        Page[]

  @@unique([slug, organizationId])
  @@index([organizationId])
}

model Page {
  id             String       @id @default(cuid())
  slug           String
  pageTypeId     String?      // Null for Single Pages
  status         ContentStatus @default(DRAFT)
  publishedAt    DateTime?
  organizationId String
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt
  deletedAt      DateTime?    // Soft delete

  organization Organization @relation(fields: [organizationId], references: [id])
  pageType     PageType?    @relation(fields: [pageTypeId], references: [id])
  versions     PageVersion[]

  @@unique([slug, organizationId])
  @@index([organizationId, pageTypeId])
  @@index([status])
  @@index([deletedAt])
}

model PageVersion {
  id        String   @id @default(cuid())
  pageId    String
  locale    String   @default("en")
  title     String
  fields    Json     // Dynamic field content
  isDraft   Boolean  @default(true)
  createdAt DateTime @default(now())

  page Page @relation(fields: [pageId], references: [id], onDelete: Cascade)

  @@index([pageId, locale, isDraft])
}

enum ContentStatus {
  DRAFT
  PUBLISHED
  SCHEDULED
}
```

### Collections

```prisma
model Collection {
  id             String   @id @default(cuid())
  name           String
  key            String   // API key for retrieval
  schema         Json     // Field definitions
  organizationId String
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organization Organization      @relation(fields: [organizationId], references: [id])
  items        CollectionItem[]

  @@unique([key, organizationId])
  @@index([organizationId])
}

model CollectionItem {
  id             String       @id @default(cuid())
  collectionId   String
  status         ContentStatus @default(DRAFT)
  publishedAt    DateTime?
  organizationId String
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt
  deletedAt      DateTime?

  collection   Collection            @relation(fields: [collectionId], references: [id])
  organization Organization          @relation(fields: [organizationId], references: [id])
  versions     CollectionItemVersion[]

  @@index([collectionId, status])
  @@index([organizationId])
  @@index([deletedAt])
}

model CollectionItemVersion {
  id               String   @id @default(cuid())
  collectionItemId String
  locale           String   @default("en")
  fields           Json     // Dynamic field content
  isDraft          Boolean  @default(true)
  createdAt        DateTime @default(now())

  collectionItem CollectionItem @relation(fields: [collectionItemId], references: [id], onDelete: Cascade)

  @@index([collectionItemId, locale, isDraft])
}
```

### Blog Posts

```prisma
model Post {
  id             String        @id @default(cuid())
  slug           String
  status         ContentStatus @default(DRAFT)
  publishedAt    DateTime?
  authorId       String
  organizationId String
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt
  deletedAt      DateTime?

  organization Organization  @relation(fields: [organizationId], references: [id])
  author       Author        @relation(fields: [authorId], references: [id])
  versions     PostVersion[]
  categories   PostCategory[]
  tags         PostTag[]

  @@unique([slug, organizationId])
  @@index([organizationId, status, publishedAt])
  @@index([authorId])
  @@index([deletedAt])
}

model PostVersion {
  id             String   @id @default(cuid())
  postId         String
  locale         String   @default("en")
  title          String
  body           String   // HTML content
  summary        String?
  featuredImage  String?  // Media URL
  seoTitle       String?
  seoDescription String?
  isDraft        Boolean  @default(true)
  createdAt      DateTime @default(now())

  post Post @relation(fields: [postId], references: [id], onDelete: Cascade)

  @@index([postId, locale, isDraft])
}

model Author {
  id             String   @id @default(cuid())
  slug           String
  firstName      String
  lastName       String
  email          String?
  bio            String?
  profileImage   String?
  title          String?  // Job title
  linkedin       String?
  twitter        String?
  facebook       String?
  instagram      String?
  pinterest      String?
  organizationId String
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id])
  posts        Post[]

  @@unique([slug, organizationId])
  @@index([organizationId])
}

model Category {
  id             String   @id @default(cuid())
  name           String
  slug           String
  organizationId String
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organization Organization   @relation(fields: [organizationId], references: [id])
  posts        PostCategory[]

  @@unique([slug, organizationId])
  @@index([organizationId])
}

model Tag {
  id             String   @id @default(cuid())
  name           String
  slug           String
  organizationId String
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id])
  posts        PostTag[]

  @@unique([slug, organizationId])
  @@index([organizationId])
}

model PostCategory {
  postId     String
  categoryId String

  post     Post     @relation(fields: [postId], references: [id], onDelete: Cascade)
  category Category @relation(fields: [categoryId], references: [id], onDelete: Cascade)

  @@id([postId, categoryId])
}

model PostTag {
  postId String
  tagId  String

  post Post @relation(fields: [postId], references: [id], onDelete: Cascade)
  tag  Tag  @relation(fields: [tagId], references: [id], onDelete: Cascade)

  @@id([postId, tagId])
}
```

### Media

```prisma
model Media {
  id             String    @id @default(cuid())
  filename       String
  mimeType       String
  size           Int       // Bytes
  url            String    // Cloudinary URL
  publicId       String    // Cloudinary public ID
  width          Int?      // For images
  height         Int?      // For images
  duration       Float?    // For videos (seconds)
  metadata       Json?     // Additional metadata
  organizationId String
  createdAt      DateTime  @default(now())
  deletedAt      DateTime?

  organization Organization @relation(fields: [organizationId], references: [id])

  @@index([organizationId, createdAt])
  @@index([publicId])
  @@index([deletedAt])
}
```

### Webhooks

```prisma
model Webhook {
  id             String        @id @default(cuid())
  name           String
  url            String
  events         WebhookEvent[]
  secret         String?       // For signature verification
  isActive       Boolean       @default(true)
  organizationId String
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt

  organization Organization     @relation(fields: [organizationId], references: [id])
  deliveries   WebhookDelivery[]

  @@index([organizationId, isActive])
}

model WebhookDelivery {
  id           String   @id @default(cuid())
  webhookId    String
  event        String
  payload      Json
  statusCode   Int?
  response     String?
  attempts     Int      @default(0)
  deliveredAt  DateTime?
  createdAt    DateTime @default(now())

  webhook Webhook @relation(fields: [webhookId], references: [id], onDelete: Cascade)

  @@index([webhookId, createdAt])
}

enum WebhookEvent {
  PAGE_PUBLISHED
  PAGE_DRAFT
  PAGE_UNPUBLISHED
  PAGE_DELETED
  PAGE_ALL
  POST_PUBLISHED
  POST_DRAFT
  POST_DELETED
  POST_ALL
  COLLECTION_ITEM_PUBLISHED
  COLLECTION_ITEM_DRAFT
  COLLECTION_ITEM_UNPUBLISHED
  COLLECTION_ITEM_DELETED
  COLLECTION_ITEM_ALL
  MEDIA_VIDEO_UPLOADED
}
```

## Indexes for Performance

Key indexes are included in the schema above. Additional composite indexes for common queries:

```sql
-- Full-text search on posts
CREATE INDEX posts_search_idx ON "PostVersion"
USING GIN (to_tsvector('english', title || ' ' || COALESCE(summary, '') || ' ' || body));

-- Full-text search on pages
CREATE INDEX pages_search_idx ON "PageVersion"
USING GIN (to_tsvector('english', title || ' ' || fields::text));
```

## Deliverables

1. Complete Prisma schema file
2. Initial migration
3. Seed script for development data
4. Database utility functions (soft delete, versioning helpers)

## Acceptance Criteria

- [ ] `pnpm prisma migrate dev` creates all tables
- [ ] `pnpm prisma db seed` populates test data
- [ ] Foreign key constraints enforce data integrity
- [ ] Indexes support efficient queries for all endpoints
- [ ] JSONB fields support arbitrary field schemas
