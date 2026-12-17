# 005 - Collections API

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 003-authentication
- 004-pages-api (shares reference resolution)

## Overview
Implement Collections - lightweight, customizable schemas for structured data. Collections are simpler than Pages (no components, no repeaters) and are identified by numeric IDs rather than slugs.

## Key Differences from Pages

| Feature | Pages | Collections |
|---------|-------|-------------|
| Components | Yes | No |
| Repeaters | Yes | No |
| Identification | Slug | Numeric ID |
| Use Case | Complex layouts | Reference data |
| Form integrations | Yes | No |

## API Endpoints

### Read Operations (READ token)

```
GET /v2/content/{collection_key}/             List collection items
```

### Write Operations (WRITE token)

```
POST   /v2/content/                           Create collection item
PUT    /v2/content/{collection_key}/{item_id}/ Full update
PATCH  /v2/content/{collection_key}/{item_id}/ Partial update
DELETE /v2/content/{collection_key}/{item_id}/ Soft delete
```

**Important**: Trailing slashes are required on all endpoints.

## Request/Response Schemas

### List Collection Items

**Request**: `GET /v2/content/team-members/?page=1&page_size=10&locale=en&levels=2`

**Query Parameters**:
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| page | number | 1 | Page number |
| page_size | number | 10 | Items per page (max 100) |
| locale | string | default | Content locale |
| levels | number | 2 | Reference depth (1-5) |
| preview | boolean | false | Include drafts |
| keys | string | - | Filter by multiple collection keys |
| fields.* | string | - | Field filters |
| order | string | - | Sort field |

**Response**:
```json
{
  "meta": {
    "count": 15,
    "previous_page": null,
    "next_page": 2
  },
  "data": {
    "team-members": [
      {
        "meta": {
          "id": 123
        },
        "name": "Jane Smith",
        "role": "CEO",
        "bio": "Jane founded the company in 2020...",
        "profile_image": "https://cdn.example.com/team/jane.jpg",
        "department": {
          "meta": { "id": 456 },
          "name": "Executive",
          "description": "Company leadership"
        },
        "linkedin": "https://linkedin.com/in/janesmith"
      },
      {
        "meta": {
          "id": 124
        },
        "name": "John Doe",
        "role": "CTO",
        "bio": "John leads our engineering team...",
        "profile_image": "https://cdn.example.com/team/john.jpg",
        "department": {
          "meta": { "id": 456 },
          "name": "Executive",
          "description": "Company leadership"
        }
      }
    ]
  }
}
```

### Multiple Collections Query

**Request**: `GET /v2/content/?keys=team-members,departments&levels=1`

Retrieves items from multiple collections in a single request.

**Response**:
```json
{
  "data": {
    "team-members": [...],
    "departments": [...]
  }
}
```

### Create Collection Item

**Request**: `POST /v2/content/`

```json
{
  "key": "team-members",
  "status": "published",
  "fields": {
    "name": "New Employee",
    "role": "Engineer",
    "bio": "Joined the team recently...",
    "profile_image": "https://external.com/photo.jpg",
    "department": 456
  }
}
```

**Multi-locale version**:
```json
{
  "key": "team-members",
  "status": "published",
  "fields": {
    "en": {
      "name": "New Employee",
      "bio": "English bio..."
    },
    "es": {
      "name": "Nuevo Empleado",
      "bio": "Spanish bio..."
    }
  }
}
```

**Response**: `202 Accepted`
```json
{
  "status": "accepted",
  "message": "Collection item creation queued for processing"
}
```

### Update Collection Item (PUT - Full Replace)

**Request**: `PUT /v2/content/team-members/123/`

```json
{
  "status": "published",
  "fields": {
    "name": "Jane Smith",
    "role": "CEO & Founder",
    "bio": "Updated bio...",
    "profile_image": "https://cdn.example.com/team/jane-new.jpg",
    "department": 456,
    "linkedin": "https://linkedin.com/in/janesmith"
  }
}
```

**Note**: PUT replaces entire item. Omitted fields become null/empty.

**Response**: `202 Accepted`

### Update Collection Item (PATCH - Partial)

**Request**: `PATCH /v2/content/team-members/123/`

```json
{
  "fields": {
    "role": "CEO & Co-Founder"
  }
}
```

**Note**: Only specified fields are updated. Others remain unchanged.

**Response**: `202 Accepted`

### Delete Collection Item

**Request**: `DELETE /v2/content/team-members/123/`

**Note**: No request body allowed.

**Response**: `204 No Content`

## Reference Fields

### Collection-to-Collection
Use numeric ID:
```json
{
  "department": 456,
  "related_items": [789, 101, 102]
}
```

### Collection-to-Page
Use page slug:
```json
{
  "featured_page": "case-study-acme",
  "related_pages": ["guide-1", "guide-2"]
}
```

### Clearing References
```json
{
  "department": "",           // or null
  "related_items": [],        // or null
  "featured_page": null
}
```

## Reference Levels

Same as Pages API:

**Level 1** (minimal):
```json
{
  "meta": { "id": 123 },
  "name": "Jane Smith",
  "department": ["/v2/content/?keys=departments[_id=456]"]
}
```

**Level 2+** (expanded):
```json
{
  "meta": { "id": 123 },
  "name": "Jane Smith",
  "department": {
    "meta": { "id": 456 },
    "name": "Executive",
    "description": "Company leadership"
  }
}
```

## Field Types

Collections support all field types except:
- `component` (Pages only)
- `component_picker` (Pages only)
- `repeater` (Pages only)

Supported types:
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
| reference | number/string | Collection ID or Page slug |

## Filtering and Sorting

### Field Filtering
```
GET /v2/content/team-members/?fields.department=456
GET /v2/content/products/?fields.price[gte]=100&fields.price[lte]=500
GET /v2/content/team-members/?fields.role=Engineer
```

### Sorting
```
GET /v2/content/team-members/?order=name           # Ascending
GET /v2/content/team-members/?order=-created       # Descending
GET /v2/content/products/?order=fields.price       # By field
```

## Service Layer

```typescript
// src/modules/collections/collections.service.ts

export class CollectionsService {
  async list(
    orgId: string,
    collectionKeys: string[],
    options: ListOptions
  ): Promise<CollectionResult>;

  async create(
    orgId: string,
    collectionKey: string,
    data: CreateItemInput
  ): Promise<void>;

  async update(
    orgId: string,
    collectionKey: string,
    itemId: number,
    data: UpdateItemInput,
    mode: 'PUT' | 'PATCH'
  ): Promise<void>;

  async delete(
    orgId: string,
    collectionKey: string,
    itemId: number
  ): Promise<void>;
}
```

## ID Generation

Collection items use sequential numeric IDs per organization:

```sql
-- Each org has its own sequence
CREATE SEQUENCE org_{org_id}_collection_item_seq;
```

Or use a counter in the Organization record:
```typescript
const id = await prisma.organization.update({
  where: { id: orgId },
  data: { collectionItemCounter: { increment: 1 } },
  select: { collectionItemCounter: true },
});
```

## Deliverables

1. Collection routes with validation
2. Collection service with CRUD operations
3. Multi-collection query support
4. Reference resolution (reuse from Pages)
5. PUT vs PATCH update semantics
6. Numeric ID generation
7. Async job processing
8. Test suite

## Acceptance Criteria

- [ ] List items from single collection
- [ ] Query multiple collections with `keys` param
- [ ] Pagination works correctly
- [ ] Field filtering supports various operators
- [ ] Sorting works (ascending/descending/by field)
- [ ] Preview mode returns drafts
- [ ] Create item with flat or locale-nested fields
- [ ] PUT replaces entire item
- [ ] PATCH updates only specified fields
- [ ] Reference fields resolve at appropriate levels
- [ ] Clearing references works with "", [], null
- [ ] Delete returns 204 with no body requirement
- [ ] Trailing slashes required
- [ ] Write operations return 202 Accepted
- [ ] Items have unique numeric IDs
