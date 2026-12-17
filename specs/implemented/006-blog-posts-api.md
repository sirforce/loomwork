# 006 - Blog Posts API

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 003-authentication

## Overview
Implement the Blog Posts content type with its predefined schema, built-in categorization, tagging, author management, and full-text search.

## Key Characteristics

- **Fixed schema**: Unlike Pages/Collections, Blog Posts have a predefined field structure
- **Built-in taxonomy**: Categories and tags are first-class features
- **Author system**: Dedicated author profiles with social links
- **SEO features**: Meta fields, RSS feeds, sitemaps out of the box
- **Chronological**: Sorted by publication date by default

## API Endpoints

### Read Operations (READ token)

```
GET /v2/posts/                    List all posts
GET /v2/posts/{slug}/             Get single post (trailing slash required!)
GET /v2/posts/search/             Search posts

GET /v2/authors/                  List all authors
GET /v2/authors/{slug}/           Get single author

GET /v2/categories/               List all categories
GET /v2/categories/{slug}/        Get single category

GET /v2/tags/                     List all tags
GET /v2/tags/{slug}/              Get single tag
```

### Write Operations (WRITE token)

```
POST   /v2/posts/                 Create post
PATCH  /v2/posts/{slug}/          Update post (partial)
DELETE /v2/posts/{slug}/          Soft delete post
```

**Important**: Trailing slashes are required on all endpoints.

## Request/Response Schemas

### List Posts

**Request**: `GET /v2/posts/?page=1&page_size=10&exclude_body=true`

**Query Parameters**:
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| page | number | 1 | Page number |
| page_size | number | 10 | Items per page (max 100) |
| exclude_body | boolean | false | Exclude body content (performance) |
| author_slug | string | - | Filter by author |
| category_slug | string | - | Filter by category |
| tag_slug | string | - | Filter by tag |
| locale | string | default | Content locale |
| preview | boolean | false | Include drafts |

**Response**:
```json
{
  "meta": {
    "count": 50,
    "previous_page": null,
    "next_page": 2
  },
  "data": [
    {
      "slug": "introducing-our-new-feature",
      "title": "Introducing Our New Feature",
      "status": "published",
      "created": "2024-01-10T08:00:00Z",
      "published": "2024-01-15T09:00:00Z",
      "updated": "2024-01-16T14:30:00Z",
      "summary": "We're excited to announce...",
      "featured_image": "https://cdn.example.com/blog/new-feature.jpg",
      "featured_image_alt": "Screenshot of new feature",
      "seo_title": "New Feature Announcement | Our Blog",
      "meta_description": "Learn about our latest feature...",
      "author": {
        "slug": "jane-smith",
        "first_name": "Jane",
        "last_name": "Smith",
        "profile_image": "https://cdn.example.com/team/jane.jpg"
      },
      "categories": [
        { "name": "Product Updates", "slug": "product-updates" }
      ],
      "tags": [
        { "name": "Features", "slug": "features" },
        { "name": "Announcements", "slug": "announcements" }
      ]
    }
  ]
}
```

### Get Single Post

**Request**: `GET /v2/posts/introducing-our-new-feature/`

**Response**:
```json
{
  "meta": {
    "next_post": {
      "slug": "another-post",
      "title": "Another Post Title",
      "featured_image": "..."
    },
    "previous_post": {
      "slug": "older-post",
      "title": "Older Post Title",
      "featured_image": "..."
    }
  },
  "data": {
    "slug": "introducing-our-new-feature",
    "title": "Introducing Our New Feature",
    "body": "<p>Full HTML content of the blog post...</p>",
    "status": "published",
    "created": "2024-01-10T08:00:00Z",
    "published": "2024-01-15T09:00:00Z",
    "updated": "2024-01-16T14:30:00Z",
    "summary": "We're excited to announce...",
    "featured_image": "https://cdn.example.com/blog/new-feature.jpg",
    "featured_image_alt": "Screenshot of new feature",
    "seo_title": "New Feature Announcement | Our Blog",
    "meta_description": "Learn about our latest feature...",
    "author": {
      "slug": "jane-smith",
      "first_name": "Jane",
      "last_name": "Smith",
      "email": "jane@example.com",
      "bio": "Jane is the CEO and founder...",
      "title": "CEO",
      "profile_image": "https://cdn.example.com/team/jane.jpg",
      "linkedin_url": "https://linkedin.com/in/janesmith",
      "twitter_handle": "janesmith"
    },
    "categories": [
      { "name": "Product Updates", "slug": "product-updates" }
    ],
    "tags": [
      { "name": "Features", "slug": "features" },
      { "name": "Announcements", "slug": "announcements" }
    ]
  }
}
```

### Search Posts

**Request**: `GET /v2/posts/search/?query=feature+announcement`

**Response**:
```json
{
  "meta": {
    "count": 5
  },
  "data": [
    {
      "slug": "introducing-our-new-feature",
      "title": "Introducing Our New Feature",
      "summary": "We're excited to announce...",
      "published": "2024-01-15T09:00:00Z",
      "author": { "slug": "jane-smith", "first_name": "Jane", "last_name": "Smith" }
    }
  ]
}
```

### Create Post

**Request**: `POST /v2/posts/`

```json
{
  "title": "My New Blog Post",
  "slug": "my-new-blog-post",
  "body": "<p>This is the content...</p>",
  "status": "draft",
  "summary": "A brief summary...",
  "featured_image": "https://external.com/image.jpg",
  "featured_image_alt": "Image description",
  "seo_title": "My New Blog Post | Our Blog",
  "meta_description": "SEO description here",
  "author": "jane-smith",
  "categories": ["product-updates", "announcements"],
  "tags": ["features", "new-tag"]
}
```

**Notes**:
- `author` can be email or slug (must exist)
- `categories` and `tags` are auto-created if they don't exist
- `featured_image` external URL is uploaded to Cloudinary
- Scheduling is NOT supported via API

**Response**: `202 Accepted`

### Update Post

**Request**: `PATCH /v2/posts/my-new-blog-post/`

```json
{
  "title": "Updated Title",
  "status": "published",
  "categories": ["product-updates"]
}
```

**Notes**:
- Only specified fields are updated
- `slug` cannot be changed after creation
- `upload_images_to_media_library=true` in query to process body images

**Response**: `202 Accepted`

### Delete Post

**Request**: `DELETE /v2/posts/my-new-blog-post/`

**Response**: `204 No Content`

## Blog Metadata Endpoints

### Authors

**List**: `GET /v2/authors/?include=recent_posts`

```json
{
  "data": [
    {
      "slug": "jane-smith",
      "first_name": "Jane",
      "last_name": "Smith",
      "email": "jane@example.com",
      "bio": "...",
      "title": "CEO",
      "profile_image": "...",
      "linkedin_url": "...",
      "facebook_url": "...",
      "twitter_handle": "...",
      "instagram_handle": "...",
      "pinterest_url": "...",
      "recent_posts": [
        { "slug": "...", "title": "...", "published": "..." }
      ]
    }
  ]
}
```

**Get Single**: `GET /v2/authors/jane-smith/?include=recent_posts`

### Categories

**List**: `GET /v2/categories/?include=recent_posts`

```json
{
  "data": [
    {
      "name": "Product Updates",
      "slug": "product-updates",
      "recent_posts": [...]
    }
  ]
}
```

**Get Single**: `GET /v2/categories/product-updates/?include=recent_posts`

### Tags

**List**: `GET /v2/tags/?include=recent_posts`

```json
{
  "data": [
    {
      "name": "Features",
      "slug": "features",
      "recent_posts": [...]
    }
  ]
}
```

**Get Single**: `GET /v2/tags/features/?include=recent_posts`

## Fixed Schema Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| slug | string | Yes | URL identifier (immutable) |
| title | string | Yes | Post title |
| body | string | No | HTML content |
| status | enum | No | draft, published (default: draft) |
| summary | string | No | Excerpt for previews |
| featured_image | string | No | Image URL |
| featured_image_alt | string | No | Image alt text |
| seo_title | string | No | Custom SEO title |
| meta_description | string | No | SEO meta description |
| author | string | No | Author slug/email |
| categories | string[] | No | Category slugs |
| tags | string[] | No | Tag slugs |

## Full-Text Search

PostgreSQL full-text search on:
- `title` (highest weight)
- `summary` (medium weight)
- `body` (lower weight)

```sql
CREATE INDEX posts_search_idx ON "PostVersion"
USING GIN (
  setweight(to_tsvector('english', title), 'A') ||
  setweight(to_tsvector('english', COALESCE(summary, '')), 'B') ||
  setweight(to_tsvector('english', body), 'C')
);
```

## Service Layer

```typescript
// src/modules/posts/posts.service.ts

export class PostsService {
  async list(orgId: string, options: ListPostsOptions): Promise<PaginatedResult<Post>>;
  async get(orgId: string, slug: string): Promise<PostWithNavigation>;
  async search(orgId: string, query: string, options: SearchOptions): Promise<PaginatedResult<Post>>;
  async create(orgId: string, data: CreatePostInput): Promise<void>;
  async update(orgId: string, slug: string, data: UpdatePostInput): Promise<void>;
  async delete(orgId: string, slug: string): Promise<void>;
}

// src/modules/posts/authors.service.ts
export class AuthorsService {
  async list(orgId: string, options: ListOptions): Promise<Author[]>;
  async get(orgId: string, slug: string, options: GetOptions): Promise<Author>;
}

// Similar for CategoriesService, TagsService
```

## Auto-Creation of Categories/Tags

When creating/updating posts, non-existent categories and tags are created:

```typescript
async function ensureTaxonomy(
  orgId: string,
  slugs: string[],
  type: 'category' | 'tag'
): Promise<void> {
  for (const slug of slugs) {
    await prisma[type].upsert({
      where: { slug_organizationId: { slug, organizationId: orgId } },
      create: {
        slug,
        name: slugToName(slug), // Convert "product-updates" to "Product Updates"
        organizationId: orgId,
      },
      update: {},
    });
  }
}
```

## Deliverables

1. Post routes with validation
2. Post service with CRUD operations
3. Author/Category/Tag services
4. Full-text search implementation
5. Navigation (next/prev post)
6. Auto-creation of categories/tags
7. Media upload integration
8. `include=recent_posts` expansion
9. Test suite

## Acceptance Criteria

- [ ] List posts with pagination
- [ ] Filter posts by author/category/tag
- [ ] `exclude_body=true` omits body content
- [ ] Get single post includes navigation
- [ ] Trailing slash required on single post
- [ ] Search returns relevance-sorted results
- [ ] Create post validates required fields
- [ ] Author must exist before post creation
- [ ] Categories/tags auto-created if missing
- [ ] External images uploaded to Cloudinary
- [ ] Update preserves omitted fields
- [ ] Slug immutable after creation
- [ ] Delete performs soft delete
- [ ] Author endpoints with recent_posts
- [ ] Category endpoints with recent_posts
- [ ] Tag endpoints with recent_posts
- [ ] Preview mode shows drafts
