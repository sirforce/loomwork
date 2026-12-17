# 010 - Admin Dashboard API

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 003-authentication

## Overview
Implement admin-only endpoints for managing organizations, users, API tokens, page types, collection schemas, authors, and system settings. These endpoints require JWT authentication.

## API Routes Structure

All admin routes are prefixed with `/v2/admin/` and require JWT authentication.

```
/v2/admin/
├── auth/              # Authentication (login, logout, password)
├── organization/      # Organization settings
├── users/            # User management
├── tokens/           # API token management
├── page-types/       # Page type schema management
├── collections/      # Collection schema management
├── authors/          # Author management
└── webhooks/         # Webhook configuration (covered in 008)
```

## Authentication Endpoints

### Login

**Request**: `POST /v2/admin/auth/login`

```json
{
  "email": "jane@example.com",
  "password": "securepassword123"
}
```

**Response**: `200 OK`
```json
{
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIs...",
    "token_type": "Bearer",
    "expires_in": 604800,
    "user": {
      "id": "usr_abc123",
      "email": "jane@example.com",
      "first_name": "Jane",
      "last_name": "Smith",
      "role": "OWNER"
    },
    "organization": {
      "id": "org_xyz789",
      "name": "Acme Corp",
      "slug": "acme-corp"
    }
  }
}
```

### Get Current User

**Request**: `GET /v2/admin/auth/me`

**Response**:
```json
{
  "data": {
    "id": "usr_abc123",
    "email": "jane@example.com",
    "first_name": "Jane",
    "last_name": "Smith",
    "role": "OWNER",
    "organization": {
      "id": "org_xyz789",
      "name": "Acme Corp",
      "slug": "acme-corp"
    }
  }
}
```

### Change Password

**Request**: `POST /v2/admin/auth/password`

```json
{
  "current_password": "oldpassword",
  "new_password": "newSecurePassword123"
}
```

**Response**: `204 No Content`

## Organization Management

### Get Organization

**Request**: `GET /v2/admin/organization`

**Response**:
```json
{
  "data": {
    "id": "org_xyz789",
    "name": "Acme Corp",
    "slug": "acme-corp",
    "settings": {
      "locales": ["en", "es", "fr"],
      "default_locale": "en",
      "blog_base_url": "https://example.com/blog",
      "blog_title": "Acme Blog",
      "timezone": "America/New_York"
    },
    "created_at": "2023-01-15T10:00:00Z"
  }
}
```

### Update Organization

**Request**: `PATCH /v2/admin/organization`

```json
{
  "name": "Acme Corporation",
  "settings": {
    "blog_title": "Acme Tech Blog",
    "timezone": "America/Los_Angeles"
  }
}
```

**Response**: `200 OK` with updated organization

**Note**: `locales` can only be added, never removed (per spec).

## User Management

Requires OWNER or ADMIN role.

### List Users

**Request**: `GET /v2/admin/users`

**Response**:
```json
{
  "data": [
    {
      "id": "usr_abc123",
      "email": "jane@example.com",
      "first_name": "Jane",
      "last_name": "Smith",
      "role": "OWNER",
      "created_at": "2023-01-15T10:00:00Z",
      "last_login_at": "2024-01-20T09:00:00Z"
    },
    {
      "id": "usr_def456",
      "email": "john@example.com",
      "first_name": "John",
      "last_name": "Doe",
      "role": "EDITOR",
      "created_at": "2023-06-01T14:00:00Z",
      "last_login_at": "2024-01-19T16:30:00Z"
    }
  ]
}
```

### Invite User

**Request**: `POST /v2/admin/users/invite`

```json
{
  "email": "newuser@example.com",
  "first_name": "New",
  "last_name": "User",
  "role": "EDITOR"
}
```

**Response**: `201 Created`

Sends invitation email with temporary password or magic link.

### Update User

**Request**: `PATCH /v2/admin/users/usr_def456`

```json
{
  "role": "ADMIN"
}
```

**Response**: `200 OK`

### Remove User

**Request**: `DELETE /v2/admin/users/usr_def456`

**Response**: `204 No Content`

**Note**: Cannot remove the OWNER.

## API Token Management

### List Tokens

**Request**: `GET /v2/admin/tokens`

**Response**:
```json
{
  "data": [
    {
      "id": "tok_abc123",
      "name": "Production Read Token",
      "type": "READ",
      "prefix": "cms_read",
      "last_used_at": "2024-01-20T15:00:00Z",
      "created_at": "2023-01-15T10:00:00Z"
    },
    {
      "id": "tok_def456",
      "name": "CI/CD Write Token",
      "type": "WRITE",
      "prefix": "cms_write",
      "last_used_at": "2024-01-19T12:00:00Z",
      "expires_at": "2025-01-15T00:00:00Z",
      "created_at": "2023-06-01T14:00:00Z"
    }
  ]
}
```

### Create Token

**Request**: `POST /v2/admin/tokens`

```json
{
  "name": "Mobile App Token",
  "type": "READ",
  "expires_at": "2025-12-31T23:59:59Z"
}
```

**Response**: `201 Created`
```json
{
  "data": {
    "id": "tok_ghi789",
    "name": "Mobile App Token",
    "type": "READ",
    "token": "cms_read_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6",
    "created_at": "2024-01-20T16:00:00Z"
  }
}
```

**Important**: The full `token` is only returned once at creation. Store it securely.

### Revoke Token

**Request**: `DELETE /v2/admin/tokens/tok_ghi789`

**Response**: `204 No Content`

## Page Type Management

### List Page Types

**Request**: `GET /v2/admin/page-types`

**Response**:
```json
{
  "data": [
    {
      "id": "pt_abc123",
      "name": "Case Studies",
      "slug": "case-studies",
      "schema": {
        "fields": [
          { "key": "title", "type": "short_text", "required": true },
          { "key": "client", "type": "short_text", "required": true },
          { "key": "hero_image", "type": "media", "required": false },
          { "key": "content", "type": "wysiwyg", "required": true },
          { "key": "related_pages", "type": "reference", "reference_type": "page", "multiple": true }
        ]
      },
      "page_count": 15,
      "created_at": "2023-03-01T10:00:00Z"
    }
  ]
}
```

### Create Page Type

**Request**: `POST /v2/admin/page-types`

```json
{
  "name": "Product Pages",
  "slug": "products",
  "schema": {
    "fields": [
      { "key": "title", "type": "short_text", "required": true },
      { "key": "description", "type": "wysiwyg", "required": true },
      { "key": "price", "type": "number", "required": false },
      { "key": "images", "type": "media", "multiple": true }
    ]
  }
}
```

**Response**: `201 Created`

### Update Page Type

**Request**: `PATCH /v2/admin/page-types/pt_abc123`

```json
{
  "name": "Customer Case Studies",
  "schema": {
    "fields": [
      // ... updated fields
    ]
  }
}
```

**Note**: Changing schema may affect existing pages. Validate compatibility.

### Delete Page Type

**Request**: `DELETE /v2/admin/page-types/pt_abc123`

**Response**: `204 No Content`

**Note**: Cannot delete if pages exist. Move/delete pages first.

## Collection Schema Management

### List Collections

**Request**: `GET /v2/admin/collections`

**Response**:
```json
{
  "data": [
    {
      "id": "col_abc123",
      "name": "Team Members",
      "key": "team-members",
      "schema": {
        "fields": [
          { "key": "name", "type": "short_text", "required": true },
          { "key": "role", "type": "short_text", "required": true },
          { "key": "bio", "type": "long_text", "required": false },
          { "key": "profile_image", "type": "media", "required": false },
          { "key": "department", "type": "reference", "reference_type": "collection", "collection_key": "departments" }
        ]
      },
      "item_count": 25,
      "created_at": "2023-02-15T09:00:00Z"
    }
  ]
}
```

### Create Collection

**Request**: `POST /v2/admin/collections`

```json
{
  "name": "Products",
  "key": "products",
  "schema": {
    "fields": [
      { "key": "name", "type": "short_text", "required": true },
      { "key": "sku", "type": "short_text", "required": true },
      { "key": "price", "type": "number", "required": true },
      { "key": "description", "type": "wysiwyg", "required": false }
    ]
  }
}
```

### Update/Delete Collection

Similar to Page Types.

## Author Management

### List Authors

**Request**: `GET /v2/admin/authors`

### Create Author

**Request**: `POST /v2/admin/authors`

```json
{
  "first_name": "Jane",
  "last_name": "Smith",
  "email": "jane@example.com",
  "slug": "jane-smith",
  "bio": "Jane is the CEO...",
  "title": "CEO",
  "profile_image": "https://example.com/jane.jpg",
  "linkedin_url": "https://linkedin.com/in/janesmith",
  "twitter_handle": "janesmith"
}
```

### Update/Delete Author

**Note**: Cannot delete author with published posts.

## Field Type Schema

Reference for field definitions:

```typescript
interface FieldDefinition {
  key: string;                    // Field identifier
  type: FieldType;               // Field type
  required?: boolean;            // Is field required
  default?: unknown;             // Default value
  multiple?: boolean;            // Array of values
  reference_type?: 'page' | 'collection';  // For reference fields
  collection_key?: string;       // Target collection
  page_type?: string;            // Target page type
  options?: string[];            // For dropdown fields
  min?: number;                  // Min value/length
  max?: number;                  // Max value/length
}

type FieldType =
  | 'short_text'
  | 'long_text'
  | 'wysiwyg'
  | 'number'
  | 'date'
  | 'dropdown'
  | 'boolean'
  | 'media'
  | 'reference'
  | 'component'        // Pages only
  | 'component_picker' // Pages only
  | 'repeater';        // Pages only
```

## Role Permissions

| Action | OWNER | ADMIN | EDITOR | VIEWER |
|--------|-------|-------|--------|--------|
| Manage users | ✓ | ✓ | ✗ | ✗ |
| Manage tokens | ✓ | ✓ | ✗ | ✗ |
| Manage schemas | ✓ | ✓ | ✗ | ✗ |
| Create content | ✓ | ✓ | ✓ | ✗ |
| Edit content | ✓ | ✓ | ✓ | ✗ |
| Delete content | ✓ | ✓ | ✓ | ✗ |
| View content | ✓ | ✓ | ✓ | ✓ |
| Org settings | ✓ | ✓ | ✗ | ✗ |
| Transfer ownership | ✓ | ✗ | ✗ | ✗ |

## Deliverables

1. Auth routes (login, logout, password)
2. Organization routes
3. User management routes
4. Token management routes
5. Page type schema routes
6. Collection schema routes
7. Author management routes
8. Role-based access control
9. Test suite

## Acceptance Criteria

- [ ] Login returns JWT token
- [ ] JWT required for all admin routes
- [ ] Role permissions enforced
- [ ] Organization settings updatable
- [ ] Users can be invited and removed
- [ ] API tokens created/revoked
- [ ] Full token only shown at creation
- [ ] Page types support all field types
- [ ] Collections support non-component fields
- [ ] Schema changes validated for compatibility
- [ ] Cannot delete schemas with content
- [ ] Cannot delete author with posts
- [ ] OWNER cannot be removed
