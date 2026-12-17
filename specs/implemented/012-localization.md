# 012 - Localization

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 004-pages-api
- 005-collections-api
- 006-blog-posts-api

## Overview
Implement multi-locale support for content. Organizations can configure multiple locales, and content can have different versions for each locale.

## Key Concepts

### Locale Configuration
- Locales are configured at the organization level
- Once added, locales **cannot be removed** (per spec)
- One locale is designated as the default
- Locale codes follow ISO format (e.g., `en`, `es`, `fr`, `de`, `zh-CN`)

### Content Versioning
- Each content item can have versions per locale
- Locales are independent (can publish `en` without `es`)
- Default locale used when requested locale unavailable

## Organization Settings

```typescript
interface OrganizationSettings {
  locales: string[];           // ["en", "es", "fr"]
  default_locale: string;      // "en"
  // ... other settings
}
```

### Add Locale (Append Only)

```typescript
// src/modules/organizations/organizations.service.ts

async function addLocale(orgId: string, locale: string): Promise<void> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
  });

  const settings = org.settings as OrganizationSettings;

  if (settings.locales.includes(locale)) {
    throw new ValidationError('Locale already exists');
  }

  // Validate locale code format
  if (!isValidLocaleCode(locale)) {
    throw new ValidationError('Invalid locale code');
  }

  await prisma.organization.update({
    where: { id: orgId },
    data: {
      settings: {
        ...settings,
        locales: [...settings.locales, locale],
      },
    },
  });
}
```

## Content Storage

### Version Tables

Content versions are stored per locale:

```prisma
model PageVersion {
  id        String   @id @default(cuid())
  pageId    String
  locale    String   @default("en")  // Locale code
  title     String
  fields    Json
  isDraft   Boolean  @default(true)
  createdAt DateTime @default(now())

  page Page @relation(fields: [pageId], references: [id])

  @@index([pageId, locale, isDraft])
}
```

### Version Resolution

```typescript
// Get the appropriate version for a locale
async function getContentVersion(
  contentId: string,
  locale: string,
  preview: boolean,
  defaultLocale: string
): Promise<Version | null> {
  // 1. Try requested locale
  let version = await prisma.pageVersion.findFirst({
    where: {
      pageId: contentId,
      locale: locale,
      isDraft: preview ? undefined : false,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (version) return version;

  // 2. Fall back to default locale
  if (locale !== defaultLocale) {
    version = await prisma.pageVersion.findFirst({
      where: {
        pageId: contentId,
        locale: defaultLocale,
        isDraft: preview ? undefined : false,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  return version;
}
```

## API Integration

### Query Parameter

All read endpoints accept `locale` parameter:

```
GET /v2/pages/landing-pages/?locale=es
GET /v2/posts/?locale=fr
GET /v2/content/team-members/?locale=de
```

### Response Locale Field

Responses include the actual locale returned:

```json
{
  "data": {
    "slug": "about-us",
    "locale": "es",
    "fields": {
      "title": "Sobre Nosotros",
      "content": "<p>Contenido en español...</p>"
    }
  }
}
```

### Fallback Indicator

When falling back to default locale:

```json
{
  "data": {
    "slug": "about-us",
    "locale": "en",
    "locale_fallback": true,
    "requested_locale": "es",
    "fields": {
      "title": "About Us"
    }
  }
}
```

## Write API Localization

### Single Locale (Non-localized Org)

```json
{
  "slug": "about-us",
  "fields": {
    "title": "About Us",
    "content": "<p>Content here</p>"
  }
}
```

### Multi-Locale (Localized Org)

```json
{
  "slug": "about-us",
  "fields": {
    "en": {
      "title": "About Us",
      "content": "<p>English content</p>"
    },
    "es": {
      "title": "Sobre Nosotros",
      "content": "<p>Contenido en español</p>"
    }
  }
}
```

### Partial Locale Update

Update only specific locales:

```json
{
  "fields": {
    "es": {
      "title": "Nuevo Título"
    }
  }
}
```

Only the Spanish title is updated. Other locales unchanged.

## Service Implementation

```typescript
// src/modules/pages/pages.service.ts

async function createPage(
  orgId: string,
  data: CreatePageInput
): Promise<void> {
  const org = await getOrganization(orgId);
  const settings = org.settings as OrganizationSettings;
  const isLocalized = settings.locales.length > 1;

  // Create base page
  const page = await prisma.page.create({
    data: {
      slug: data.slug,
      pageTypeId: data.pageType,
      organizationId: orgId,
      status: data.status === 'published' ? 'PUBLISHED' : 'DRAFT',
    },
  });

  if (isLocalized && isLocalizedFields(data.fields)) {
    // Create version for each provided locale
    for (const [locale, fields] of Object.entries(data.fields)) {
      if (!settings.locales.includes(locale)) {
        throw new ValidationError(`Invalid locale: ${locale}`);
      }

      await createVersion(page.id, locale, fields, data.status);
    }
  } else {
    // Single locale - use default
    await createVersion(
      page.id,
      settings.default_locale,
      data.fields,
      data.status
    );
  }
}

function isLocalizedFields(fields: unknown): fields is Record<string, object> {
  if (typeof fields !== 'object' || fields === null) return false;
  const keys = Object.keys(fields);
  // Check if keys look like locale codes
  return keys.every(key => /^[a-z]{2}(-[A-Z]{2})?$/.test(key));
}
```

## Locale-Specific Features

### Reference Resolution

References respect locale:

```typescript
async function resolveReference(
  ref: Reference,
  locale: string,
  levels: number
): Promise<object> {
  if (levels <= 0) return ref.uri;

  const content = await getContent(ref.type, ref.id, locale);
  return {
    ...content,
    // Recursively resolve nested references
    ...await resolveNestedReferences(content, locale, levels - 1),
  };
}
```

### Search

Search can be locale-specific:

```sql
-- Locale-specific search index
CREATE INDEX pages_search_en_idx ON "PageVersion"
USING GIN (to_tsvector('english', title || ' ' || fields::text))
WHERE locale = 'en';

CREATE INDEX pages_search_es_idx ON "PageVersion"
USING GIN (to_tsvector('spanish', title || ' ' || fields::text))
WHERE locale = 'es';
```

### Feeds

Feeds include locale parameter:

```
GET /v2/feeds/rss/?locale=es
```

Returns posts in specified locale with fallback.

## Admin Endpoints

### Get Available Locales

```
GET /v2/admin/organization/locales
```

```json
{
  "data": {
    "locales": ["en", "es", "fr"],
    "default_locale": "en"
  }
}
```

### Add Locale

```
POST /v2/admin/organization/locales
```

```json
{
  "locale": "de"
}
```

### Set Default Locale

```
PATCH /v2/admin/organization/locales/default
```

```json
{
  "locale": "es"
}
```

### Content Locale Status

Get translation status for content:

```
GET /v2/admin/pages/about-us/locales
```

```json
{
  "data": {
    "slug": "about-us",
    "locales": {
      "en": {
        "status": "published",
        "updated_at": "2024-01-20T10:00:00Z"
      },
      "es": {
        "status": "draft",
        "updated_at": "2024-01-19T15:00:00Z"
      },
      "fr": {
        "status": "missing"
      }
    }
  }
}
```

## Deliverables

1. Organization locale management
2. Version-per-locale storage
3. Locale query parameter handling
4. Fallback logic implementation
5. Multi-locale write API
6. Locale-specific search indexes
7. Admin locale endpoints
8. Translation status API
9. Test suite for localization

## Acceptance Criteria

- [ ] Locales configured at organization level
- [ ] New locales can be added
- [ ] Locales cannot be removed
- [ ] Default locale configurable
- [ ] Content stored per locale
- [ ] `locale` param returns specific locale
- [ ] Missing locale falls back to default
- [ ] Fallback indicated in response
- [ ] Write API accepts locale-nested fields
- [ ] Partial locale updates work
- [ ] References resolve in requested locale
- [ ] Search respects locale
- [ ] Feeds support locale parameter
- [ ] Admin can view translation status
