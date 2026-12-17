# 007 - Media API

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 003-authentication

## Overview
Implement media management with Cloudflare R2 for storage and Imageflow for on-the-fly image transformations. This open-source approach provides cost-effective, self-hosted media handling with CDN delivery and high-performance image processing.

## Architecture

```
┌─────────────┐     ┌─────────────┐     ┌──────────────┐
│   Client    │────▶│  Imageflow  │────▶│ Cloudflare   │
│  (images)   │     │   Server    │     │     R2       │
└─────────────┘     └─────────────┘     └──────────────┘

┌─────────────┐                         ┌──────────────┐
│   Client    │────────────────────────▶│ Cloudflare   │
│(video/docs) │                         │     R2       │
└─────────────┘                         └──────────────┘

┌─────────────┐     ┌─────────────┐     ┌──────────────┐
│   CMS API   │────▶│  S3 Client  │────▶│ Cloudflare   │
│  (upload)   │     │  (AWS SDK)  │     │     R2       │
└─────────────┘     └─────────────┘     └──────────────┘
```

### Why This Stack

**Cloudflare R2**
- S3-compatible API (use standard AWS SDK)
- No egress fees (huge cost savings)
- Global edge network with automatic caching
- Built-in CDN via R2.dev domains or custom domains
- Pay only for storage and operations

**Imageflow**
- High-performance image processing (Rust-based, 17x faster than ImageMagick)
- On-the-fly transformations (resize, crop, filters)
- Querystring-based URL API (simpler than path-based)
- Better quality/file-size ratio than alternatives
- Memory-safe (Rust ownership model)
- Native Node.js bindings available
- Docker deployment ready
- Supports S3-compatible backends (R2) via HTTP loader

## Configuration

### Environment Variables

```bash
# Cloudflare R2
R2_ACCOUNT_ID=your_account_id
R2_ACCESS_KEY_ID=your_access_key
R2_SECRET_ACCESS_KEY=your_secret_key
R2_BUCKET_NAME=cms-media
R2_PUBLIC_URL=https://pub-xxx.r2.dev  # or custom domain

# Imageflow
IMAGEFLOW_URL=http://imageflow:8080
IMAGEFLOW_SECURITY_KEY=your-security-key  # For signed URLs (optional)
IMAGEFLOW_ALLOW_UNSIGNED=true  # Set false in production with security key
```

### R2 Client Configuration

```typescript
// src/config/storage.ts
import { S3Client } from '@aws-sdk/client-s3';

export function createStorageClient(): S3Client {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    },
  });
}
```

### Imageflow Configuration

Imageflow Server uses a simple TOML configuration:

```toml
# docker/imageflow/imageflow.toml
[server]
bind_address = "0.0.0.0:8080"

[security]
# Set to true in development, false in production
allow_unsigned_requests = true
# signing_key = "your-secret-key"

[sources.r2]
type = "http"
# Allowed URL prefixes for loading source images
allowed_prefixes = [
  "https://pub-xxx.r2.dev/",
  "https://your-custom-domain.com/"
]

[performance]
max_decode_width = 4096
max_decode_height = 4096
default_quality = 85
```

## API Endpoints

### Read Operations (READ token)

```
GET /v2/media/                    List media assets
GET /v2/media/{id}/               Get single media asset
GET /v2/media/{id}/transform      Get transformation URL (images only)
```

### Write Operations (WRITE token)

```
POST   /v2/media/                 Upload media
DELETE /v2/media/{id}/            Soft delete media
```

**Important**: Trailing slashes required on all endpoints.

## Request/Response Schemas

### List Media

**Request**: `GET /v2/media/?page=1&page_size=20&type=image`

**Query Parameters**:
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| page | number | 1 | Page number |
| page_size | number | 20 | Items per page (max 100) |
| type | string | - | Filter: image, video, document |
| search | string | - | Search filename |

**Response**:
```json
{
  "meta": {
    "count": 150,
    "previous_page": null,
    "next_page": 2
  },
  "data": [
    {
      "id": "med_abc123",
      "filename": "hero-image.jpg",
      "mime_type": "image/jpeg",
      "size": 245678,
      "url": "https://pub-xxx.r2.dev/org_123/hero-image.jpg",
      "width": 1920,
      "height": 1080,
      "created_at": "2024-01-15T10:30:00Z"
    },
    {
      "id": "med_def456",
      "filename": "product-demo.mp4",
      "mime_type": "video/mp4",
      "size": 15678900,
      "url": "https://pub-xxx.r2.dev/org_123/product-demo.mp4",
      "duration": 120.5,
      "width": 1920,
      "height": 1080,
      "created_at": "2024-01-14T09:00:00Z"
    }
  ]
}
```

### Get Single Media

**Request**: `GET /v2/media/med_abc123/`

**Response**:
```json
{
  "data": {
    "id": "med_abc123",
    "filename": "hero-image.jpg",
    "mime_type": "image/jpeg",
    "size": 245678,
    "url": "https://pub-xxx.r2.dev/org_123/hero-image.jpg",
    "storage_key": "org_123/hero-image.jpg",
    "width": 1920,
    "height": 1080,
    "metadata": {
      "format": "jpeg",
      "original_filename": "hero-image.jpg"
    },
    "created_at": "2024-01-15T10:30:00Z"
  }
}
```

### Upload Media

**Request**: `POST /v2/media/`

**Option 1: Multipart form upload**
```
Content-Type: multipart/form-data

file: <binary data>
folder: "blog"  (optional)
```

**Option 2: URL upload**
```json
{
  "url": "https://external-site.com/image.jpg",
  "folder": "blog"
}
```

**Response**: `201 Created`
```json
{
  "data": {
    "id": "med_xyz789",
    "filename": "image.jpg",
    "mime_type": "image/jpeg",
    "size": 123456,
    "url": "https://pub-xxx.r2.dev/org_123/blog/image.jpg",
    "storage_key": "org_123/blog/image.jpg",
    "width": 800,
    "height": 600,
    "created_at": "2024-01-20T15:00:00Z"
  }
}
```

### Delete Media

**Request**: `DELETE /v2/media/med_xyz789/`

**Response**: `204 No Content`

## Image Transformations (Imageflow)

### Transformation Endpoint

**Request**: `GET /v2/media/med_xyz789/transform?w=300&h=200&mode=crop`

**Query Parameters**:
| Param | Type | Description |
|-------|------|-------------|
| w | number | Target width |
| h | number | Target height |
| mode | string | Resize mode: `max`, `crop`, `pad`, `stretch` |
| quality | number | JPEG/WebP quality (1-100) |
| format | string | Output format: `webp`, `jpg`, `png`, `gif` |
| bgcolor | string | Background color for padding (hex: `ffffff`) |
| flip | string | Flip: `h` (horizontal), `v` (vertical), `hv` (both) |
| sflip | string | Flip before rotation |
| rotate | number | Rotation: `90`, `180`, `270` |
| crop | string | Crop coordinates: `x1,y1,x2,y2` |

**Response**:
```json
{
  "url": "http://imageflow:8080/r2/org_123/blog/image.jpg?w=300&h=200&mode=crop"
}
```

### Imageflow URL Format

Imageflow uses intuitive querystring-based URLs:

```
http://{imageflow-host}/{source}/{path}?{transformations}
```

**Examples**:

```bash
# Resize to max 300x200 (maintain aspect ratio)
/r2/org_123/image.jpg?w=300&h=200&mode=max

# Crop to exact 300x200
/r2/org_123/image.jpg?w=300&h=200&mode=crop

# Resize width only
/r2/org_123/image.jpg?w=300

# Pad to 300x200 with white background
/r2/org_123/image.jpg?w=300&h=200&mode=pad&bgcolor=ffffff

# Convert to WebP with quality 80
/r2/org_123/image.jpg?format=webp&quality=80

# Rotate 90 degrees
/r2/org_123/image.jpg?rotate=90

# Crop specific region then resize
/r2/org_123/image.jpg?crop=100,100,500,400&w=200

# Multiple transformations
/r2/org_123/image.jpg?w=300&h=200&mode=crop&format=webp&quality=85
```

### Resize Modes

| Mode | Description |
|------|-------------|
| `max` | Fit within bounds, maintain aspect ratio (default) |
| `crop` | Fill exact dimensions, crop overflow |
| `pad` | Fit within bounds, pad to exact dimensions |
| `stretch` | Stretch to exact dimensions (distorts) |

### Common Transformations

```bash
# Thumbnail (150x150, cropped)
?w=150&h=150&mode=crop

# Hero image (1200px wide, maintain aspect)
?w=1200

# Card image (400x300, cropped, WebP)
?w=400&h=300&mode=crop&format=webp&quality=85

# Profile avatar (100x100, cropped, circular via CSS)
?w=100&h=100&mode=crop

# Retina display (2x resolution)
?w=600&h=400&mode=crop  # For 300x200 display size
```

## Storage Service

```typescript
// src/modules/media/storage.service.ts

import { S3Client, PutObjectCommand, DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';

export class StorageService {
  private client: S3Client;
  private bucket: string;
  private publicUrl: string;

  constructor() {
    this.client = createStorageClient();
    this.bucket = process.env.R2_BUCKET_NAME!;
    this.publicUrl = process.env.R2_PUBLIC_URL!;
  }

  async upload(
    key: string,
    body: Buffer,
    contentType: string
  ): Promise<{ url: string; key: string }> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      })
    );

    return {
      url: `${this.publicUrl}/${key}`,
      key,
    };
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
  }

  async getMetadata(key: string): Promise<{ size: number; contentType: string }> {
    const response = await this.client.send(
      new HeadObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );

    return {
      size: response.ContentLength || 0,
      contentType: response.ContentType || 'application/octet-stream',
    };
  }

  getPublicUrl(key: string): string {
    return `${this.publicUrl}/${key}`;
  }
}
```

## Imageflow Service

```typescript
// src/modules/media/imageflow.service.ts

import crypto from 'crypto';

export interface ImageflowOptions {
  width?: number;
  height?: number;
  mode?: 'max' | 'crop' | 'pad' | 'stretch';
  quality?: number;
  format?: 'webp' | 'jpg' | 'png' | 'gif';
  bgcolor?: string;
  flip?: 'h' | 'v' | 'hv';
  rotate?: 90 | 180 | 270;
  crop?: { x1: number; y1: number; x2: number; y2: number };
}

export class ImageflowService {
  private baseUrl: string;
  private securityKey?: string;
  private allowUnsigned: boolean;

  constructor() {
    this.baseUrl = process.env.IMAGEFLOW_URL!;
    this.securityKey = process.env.IMAGEFLOW_SECURITY_KEY;
    this.allowUnsigned = process.env.IMAGEFLOW_ALLOW_UNSIGNED === 'true';
  }

  generateUrl(imageUrl: string, options: ImageflowOptions): string {
    const params = new URLSearchParams();

    // Dimensions
    if (options.width) params.set('w', options.width.toString());
    if (options.height) params.set('h', options.height.toString());

    // Resize mode
    if (options.mode) params.set('mode', options.mode);

    // Quality
    if (options.quality) params.set('quality', options.quality.toString());

    // Format
    if (options.format) params.set('format', options.format);

    // Background color (for padding)
    if (options.bgcolor) params.set('bgcolor', options.bgcolor);

    // Flip
    if (options.flip) params.set('flip', options.flip);

    // Rotate
    if (options.rotate) params.set('rotate', options.rotate.toString());

    // Crop region
    if (options.crop) {
      const { x1, y1, x2, y2 } = options.crop;
      params.set('crop', `${x1},${y1},${x2},${y2}`);
    }

    // Build the URL
    const queryString = params.toString();
    const path = this.extractPath(imageUrl);

    let url = `${this.baseUrl}/${path}`;
    if (queryString) {
      url += `?${queryString}`;
    }

    // Add signature if required
    if (!this.allowUnsigned && this.securityKey) {
      url = this.signUrl(url);
    }

    return url;
  }

  private extractPath(imageUrl: string): string {
    // Extract path from full R2 URL
    // e.g., https://pub-xxx.r2.dev/org_123/image.jpg -> r2/org_123/image.jpg
    const url = new URL(imageUrl);
    return `r2${url.pathname}`;
  }

  private signUrl(url: string): string {
    if (!this.securityKey) {
      throw new Error('Security key required for signed URLs');
    }

    // Imageflow uses HMAC-SHA256 for signing
    const hmac = crypto.createHmac('sha256', this.securityKey);
    hmac.update(url);
    const signature = hmac.digest('base64url');

    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}s=${signature}`;
  }
}
```

## Media Service

```typescript
// src/modules/media/media.service.ts

export class MediaService {
  private storage: StorageService;
  private imageflow: ImageflowService;

  async upload(
    orgId: string,
    file: Buffer,
    filename: string,
    options: UploadOptions
  ): Promise<MediaDetail> {
    const key = this.generateKey(orgId, filename, options.folder);
    const mimeType = this.getMimeType(filename);

    // Upload to R2
    const { url } = await this.storage.upload(key, file, mimeType);

    // Get image dimensions if applicable
    const dimensions = await this.getImageDimensions(file, mimeType);

    // Save to database
    return prisma.media.create({
      data: {
        organizationId: orgId,
        filename,
        mimeType,
        size: file.length,
        url,
        storageKey: key,
        width: dimensions?.width,
        height: dimensions?.height,
      },
    });
  }

  async uploadFromUrl(
    orgId: string,
    sourceUrl: string,
    options: UploadOptions
  ): Promise<MediaDetail> {
    // Fetch the file
    const response = await fetch(sourceUrl);
    const buffer = Buffer.from(await response.arrayBuffer());
    const filename = this.extractFilename(sourceUrl);

    return this.upload(orgId, buffer, filename, options);
  }

  async getTransformationUrl(
    orgId: string,
    mediaId: string,
    options: ImageflowOptions
  ): Promise<{ url: string }> {
    const media = await this.get(orgId, mediaId);

    if (!media.mimeType.startsWith('image/')) {
      throw new Error('Transformations only available for images');
    }

    const url = this.imageflow.generateUrl(media.url, options);
    return { url };
  }

  async delete(orgId: string, mediaId: string): Promise<void> {
    const media = await prisma.media.findFirst({
      where: { id: mediaId, organizationId: orgId, deletedAt: null },
    });

    if (!media) throw new NotFoundError('Media not found');

    // Soft delete in DB
    await prisma.media.update({
      where: { id: mediaId },
      data: { deletedAt: new Date() },
    });

    // Note: Keep file in R2 for cache/CDN purposes
    // A cleanup job can permanently delete old files later
  }

  private generateKey(orgId: string, filename: string, folder?: string): string {
    const uuid = crypto.randomUUID();
    const ext = filename.split('.').pop();
    const safeName = `${uuid}.${ext}`;

    if (folder) {
      return `${orgId}/${folder}/${safeName}`;
    }
    return `${orgId}/${safeName}`;
  }
}
```

## Docker Configuration

### docker-compose.yml additions

```yaml
services:
  imageflow:
    image: imazen/imageflow_server:latest
    ports:
      - "${IMAGEFLOW_PORT:-8080}:8080"
    environment:
      - RUST_LOG=info
    volumes:
      - ./docker/imageflow/imageflow.toml:/home/imageflow/imageflow.toml:ro
    command: ["start", "--config", "/home/imageflow/imageflow.toml"]
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8080/health"]
      interval: 30s
      timeout: 10s
      retries: 3
```

### Imageflow Configuration File

```toml
# docker/imageflow/imageflow.toml

[server]
bind_address = "0.0.0.0:8080"

[security]
# Development: allow all requests
allow_unsigned_requests = true
# Production: require signed URLs
# allow_unsigned_requests = false
# signing_key = "${IMAGEFLOW_SECURITY_KEY}"

[sources.r2]
type = "http"
# R2 public URL prefixes that can be loaded
allowed_prefixes = [
  "https://pub-", # R2.dev domains
]
# Add custom domain if configured
# allowed_prefixes = ["https://media.yourdomain.com/"]

[cache]
# Enable result caching
enabled = true
# Cache transformed images for 1 hour
ttl_seconds = 3600
```

## Database Schema Update

The existing Media model needs a `storageKey` field:

```prisma
model Media {
  id             String    @id @default(cuid())
  filename       String
  mimeType       String
  size           Int       // Bytes
  url            String    // R2 public URL
  storageKey     String    // R2 object key for deletion
  width          Int?      // For images
  height         Int?      // For images
  duration       Float?    // For videos (seconds)
  metadata       Json?     // Additional metadata
  organizationId String
  createdAt      DateTime  @default(now())
  deletedAt      DateTime?

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId, createdAt])
  @@index([storageKey])
  @@index([deletedAt])
}
```

## File Type Restrictions

| Type | Allowed Extensions | Max Size |
|------|-------------------|----------|
| Image | jpg, jpeg, png, gif, webp, svg, avif | 10 MB |
| Video | mp4, webm, mov, avi | 100 MB |
| Document | pdf, doc, docx | 25 MB |

Configurable per organization in settings.

## Deliverables

1. Storage service with R2 integration (AWS SDK)
2. Imageflow service for transformation URL generation
3. Media routes with validation
4. File upload handler (multipart)
5. URL upload handler
6. Docker compose update for Imageflow
7. Database schema update (add storageKey)
8. Test suite with mocked S3/Imageflow

## Acceptance Criteria

- [ ] Upload file via multipart form to R2
- [ ] Upload from external URL to R2
- [ ] List media with pagination
- [ ] Filter media by type
- [ ] Search media by filename
- [ ] Delete media (soft delete)
- [ ] Images stored in R2 with public URL
- [ ] Videos/documents stored in R2
- [ ] Imageflow transformation URL generation works
- [ ] Resize modes (max, crop, pad, stretch) work
- [ ] Quality and format transformations work
- [ ] File type validation enforced
- [ ] File size limits enforced
- [ ] Imageflow runs in Docker for local dev

## Why Imageflow Over Thumbor

| Factor | Thumbor | Imageflow |
|--------|---------|-----------|
| **Performance** | Python/PIL | Rust (17x faster) |
| **URL Format** | Path-based | Querystring (simpler) |
| **Memory Safety** | Python GC | Rust ownership |
| **Output Quality** | Good | Better (smaller files) |
| **Configuration** | Python config | Simple TOML |

## Cost Comparison

### Cloudinary (Free tier: 25GB bandwidth/month)
- Storage: $0.05/GB
- Bandwidth: $0.05/GB
- Transformations: $2.00/1000

### Cloudflare R2 + Imageflow
- Storage: $0.015/GB/month
- Bandwidth: **$0 egress**
- Operations: $4.50/million Class A, $0.36/million Class B
- Imageflow: Self-hosted (compute cost only)

**Example: 100GB storage, 500GB bandwidth, 100k transformations/month**
- Cloudinary: ~$30 storage + ~$25 bandwidth + ~$200 transforms = **~$255/month**
- R2 + Imageflow: ~$1.50 storage + ~$0 bandwidth + ~$5 compute = **~$7/month**
