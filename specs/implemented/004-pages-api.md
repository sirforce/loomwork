# 004 - Pages API

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 003-authentication

## Overview
Implement the Pages content type with support for Page Types, Single Pages, Components, localization, and the reference system. Pages are the most feature-rich content type.

## Concepts

### Page Types
Templates that define field schemas. Pages of the same type share structure.

### Single Pages
Unique pages without a type (e.g., Homepage, About). Retrieved using `*` wildcard.

### Components
Reusable content blocks (individual or picker arrays). **Note**: Component schemas are managed via admin dashboard, not API.

### Fields
Dynamic JSON structure defined by Page Type schema.

## API Endpoints

### Read Operations (READ token or query param)

```
GET /v2/pages/{page_type}/                    List pages by type (* for Single Pages)
GET /v2/pages/{page_type}/{page_slug}/        Get single page
GET /v2/pages/search/                         Search pages
```

### Write Operations (WRITE token required)

```
POST   /v2/pages/                             Create page
PATCH  /v2/pages/{page_type}/{page_slug}/     Update page (partial)
PUT    /v2/pages/{page_type}/{page_slug}/     Update page (also partial per spec)
DELETE /v2/pages/{page_type}/{page_slug}/     Soft delete page
```

**Important**: Trailing slashes are required on all endpoints.

## Request/Response Schemas

### List Pages

**Request**: `GET /v2/pages/case-studies/?page=1&page_size=10&locale=en&levels=2`

**Query Parameters**:
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| page | number | 1 | Page number |
| page_size | number | 10 | Items per page (max 100) |
| locale | string | default | Content locale |
| levels | number | 2 | Reference depth (1-5) |
| preview | boolean | false | Include drafts |
| fields.* | string | - | Field filters (e.g., `fields.category=tech`) |
| order | string | - | Sort field (e.g., `-published`, `fields.date`) |

**Response**:
```json
{
  "meta": {
    "count": 25,
    "previous_page": null,
    "next_page": 2
  },
  "data": [
    {
      "slug": "acme-case-study",
      "page_type": "case-studies",
      "status": "published",
      "published": "2024-01-15T10:30:00Z",
      "updated": "2024-01-20T14:00:00Z",
      "fields": {
        "title": "Acme Corp Case Study",
        "hero_image": "https://cdn.example.com/images/acme-hero.jpg",
        "client": "Acme Corporation",
        "industry": "Technology",
        "content": "<p>Full case study content...</p>",
        "related_pages": [
          {
            "slug": "another-case-study",
            "fields": { "title": "Another Study" }
          }
        ]
      }
    }
  ]
}
```

### Get Single Page

**Request**: `GET /v2/pages/*/homepage/?levels=3`

**Response**:
```json
{
  "data": {
    "slug": "homepage",
    "page_type": null,
    "status": "published",
    "published": "2024-01-01T00:00:00Z",
    "updated": "2024-02-01T12:00:00Z",
    "fields": {
      "title": "Welcome to Our Site",
      "hero": {
        "headline": "Build Amazing Things",
        "subheadline": "With our platform",
        "cta_text": "Get Started",
        "cta_url": "/signup"
      },
      "sections": [
        {
          "feature_block": {
            "title": "Feature 1",
            "description": "Description here",
            "icon": "https://cdn.example.com/icons/feature1.svg"
          }
        },
        {
          "testimonial": {
            "quote": "Amazing product!",
            "author": "Jane Doe",
            "company": "Tech Co"
          }
        }
      ]
    }
  }
}
```

### Create Page

**Request**: `POST /v2/pages/`

```json
{
  "page_type": "case-studies",
  "slug": "new-case-study",
  "status": "draft",
  "fields": {
    "title": "New Case Study",
    "hero_image": "https://external.com/image.jpg",
    "client": "New Client",
    "content": "<p>Content here</p>"
  }
}
```

**Response**: `202 Accepted`
```json
{
  "status": "accepted",
  "message": "Page creation queued for processing"
}
```

### Update Page (PATCH)

**Request**: `PATCH /v2/pages/case-studies/acme-case-study/`

```json
{
  "status": "published",
  "fields": {
    "title": "Updated Title"
  }
}
```

**Notes**:
- Omitted fields retain current values
- Component picker fields require full array replacement
- `title` and `slug` are immutable after creation

**Response**: `202 Accepted`

### Delete Page

**Request**: `DELETE /v2/pages/case-studies/acme-case-study/`

**Response**: `204 No Content`

## Field Types

The schema supports these field types (configured in Page Type):

| Type | JSON Value | Description |
|------|------------|-------------|
| short_text | string | Single line text |
| long_text | string | Multi-line text |
| wysiwyg | string | HTML content |
| number | number | Numeric value |
| date | string (ISO) | Date value |
| dropdown | string | Enum selection |
| boolean | boolean | True/false |
| media | string (URL) | Image/file URL |
| reference | object/array | Page or Collection ref |
| component | object | Single component |
| component_picker | array | Array of components |
| repeater | array | Repeating field group |

## Reference Resolution

The `levels` parameter controls reference depth:

- **Level 1**: Returns URI references only
- **Level 2** (default): Expands first-level references
- **Level 3-5**: Deeper expansion

```typescript
// Level 1
"related_pages": ["/v2/pages/case-studies/other-study/"]

// Level 2
"related_pages": [
  {
    "slug": "other-study",
    "fields": { "title": "Other Study", "summary": "..." }
  }
]
```

## Component Handling

### Individual Components
Single structured block, supports partial updates:

```json
{
  "fields": {
    "hero": {
      "headline": "Updated headline only"
    }
  }
}
```

### Component Picker
Array of mixed component types, requires full replacement:

```json
{
  "fields": {
    "sections": [
      { "feature_block": { "title": "Feature", "description": "..." } },
      { "cta_block": { "text": "Sign Up", "url": "/signup" } }
    ]
  }
}
```

## Media Handling

When a field with `media` type receives an external URL:
1. Download the media
2. Upload to Cloudinary
3. Store Cloudinary URL in field

## Search Implementation

`GET /v2/pages/search/?query=case+study&page_type=case-studies`

- Full-text search across `title` and `fields` content
- Results sorted by relevance
- Supports `page_type` filter (or `*` for all)
- Pagination via `page` and `page_size`

Uses PostgreSQL `tsvector` for indexing.

## Service Layer

```typescript
// src/modules/pages/pages.service.ts

export class PagesService {
  async list(orgId: string, pageType: string, options: ListOptions): Promise<PaginatedResult<Page>>;
  async get(orgId: string, pageType: string, slug: string, options: GetOptions): Promise<Page>;
  async search(orgId: string, query: string, options: SearchOptions): Promise<PaginatedResult<Page>>;
  async create(orgId: string, data: CreatePageInput): Promise<void>;
  async update(orgId: string, pageType: string, slug: string, data: UpdatePageInput): Promise<void>;
  async delete(orgId: string, pageType: string, slug: string): Promise<void>;
}
```

## Async Processing

Write operations return `202 Accepted` and process asynchronously:

1. Validate request immediately
2. Queue job for processing
3. Process: validate schema, download media, resolve references
4. Update database
5. Trigger webhooks

## Deliverables

1. Page routes with validation
2. Page service with CRUD operations
3. Reference resolution system
4. Component handling
5. Search implementation
6. Media download/upload integration
7. Async job processing
8. Comprehensive test suite

## Acceptance Criteria

- [ ] List pages by type with pagination
- [ ] Get single page with reference expansion
- [ ] Wildcard `*` retrieves Single Pages
- [ ] Field filtering works (`fields.category=tech`)
- [ ] Sorting works (ascending/descending)
- [ ] Preview mode returns drafts
- [ ] Create page validates against schema
- [ ] Update preserves omitted fields
- [ ] Component picker requires full replacement
- [ ] External media URLs are uploaded to Cloudinary
- [ ] Search returns relevant results
- [ ] Trailing slashes are required
- [ ] Write operations return 202 Accepted
