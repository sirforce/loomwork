# 028 - Development Environment Setup

## Dependencies
- 001-project-setup-architecture
- 020-admin-ui-architecture

## Overview

Configure the development environment with dynamic ports, Docker services, and support for running multiple instances (local dev + ngrok preview).

## Project Structure (Monorepo)

```
cms/
├── api/                      # CMS API (Fastify)
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   └── prisma/
├── admin/                    # Admin UI (Next.js)
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   └── prisma/
├── packages/                 # Shared packages
│   └── shared/              # Shared types, utils
│       └── package.json
├── docker/
│   ├── docker-compose.yml          # Main dev services
│   ├── docker-compose.preview.yml  # Preview instance
│   └── postgres/
│       └── init.sql               # Create both databases
├── scripts/
│   ├── setup.sh                   # Initial setup
│   └── seed.ts                    # Seed data
├── package.json              # Root package.json (workspaces)
├── pnpm-workspace.yaml
├── turbo.json                # Turborepo config (optional)
└── .env.example              # Root env example
```

## Root Package.json

```json
{
  "name": "cms",
  "private": true,
  "scripts": {
    "dev": "pnpm run --parallel --filter api --filter admin dev",
    "dev:api": "pnpm --filter api dev",
    "dev:admin": "pnpm --filter admin dev",
    "dev:worker": "pnpm --filter api dev:worker",
    "build": "pnpm run --filter api --filter admin build",
    "test": "pnpm run --filter api --filter admin test",
    "test:coverage": "pnpm run --filter api --filter admin test:coverage",
    "lint": "pnpm run --filter api --filter admin lint",
    "db:migrate": "pnpm run --filter api --filter admin db:migrate",
    "db:seed": "pnpm run --filter api --filter admin db:seed",
    "docker:up": "docker-compose -f docker/docker-compose.yml up -d",
    "docker:down": "docker-compose -f docker/docker-compose.yml down",
    "docker:preview": "docker-compose -f docker/docker-compose.preview.yml up -d",
    "setup": "./scripts/setup.sh"
  },
  "devDependencies": {
    "typescript": "^5.3.0"
  }
}
```

## pnpm Workspace

```yaml
# pnpm-workspace.yaml
packages:
  - 'api'
  - 'admin'
  - 'packages/*'
```

## Environment Variables

### Root .env.example

```bash
# =============================================================================
# CMS Development Environment
# =============================================================================
# Copy this file to .env and customize as needed.
# Individual apps also have their own .env.example files.

# -----------------------------------------------------------------------------
# Port Configuration
# -----------------------------------------------------------------------------
# All ports use high numbers by default to avoid conflicts with other projects.
# Override any of these in your .env file.

# CMS API
API_PORT=3800
API_HOST=0.0.0.0

# Admin UI
ADMIN_PORT=3801

# PostgreSQL - Content Database
CONTENT_DB_PORT=5480
CONTENT_DB_NAME=cms_content
CONTENT_DB_USER=cms
CONTENT_DB_PASSWORD=cms_dev_password

# PostgreSQL - Admin Database
ADMIN_DB_PORT=5481
ADMIN_DB_NAME=cms_admin
ADMIN_DB_USER=cms
ADMIN_DB_PASSWORD=cms_dev_password

# Redis
REDIS_PORT=6380

# -----------------------------------------------------------------------------
# Preview Instance (for ngrok testing)
# -----------------------------------------------------------------------------
# Use these when running a separate preview instance alongside local dev.

PREVIEW_API_PORT=3850
PREVIEW_ADMIN_PORT=3851
PREVIEW_CONTENT_DB_PORT=5490
PREVIEW_ADMIN_DB_PORT=5491
PREVIEW_REDIS_PORT=6390
```

### API .env.example

```bash
# =============================================================================
# CMS API Configuration
# =============================================================================

# -----------------------------------------------------------------------------
# Server
# -----------------------------------------------------------------------------
API_PORT=3800
API_HOST=0.0.0.0
NODE_ENV=development
LOG_LEVEL=debug

# -----------------------------------------------------------------------------
# Databases
# -----------------------------------------------------------------------------
# Content database (pages, posts, collections, media)
DATABASE_URL=postgresql://cms:cms_dev_password@localhost:5480/cms_content

# Admin database (for API key validation)
ADMIN_DATABASE_URL=postgresql://cms:cms_dev_password@localhost:5481/cms_admin

# Redis (job queues, caching)
REDIS_URL=redis://localhost:6380

# -----------------------------------------------------------------------------
# Media Storage - Cloudinary
# -----------------------------------------------------------------------------
# TODO: Create a Cloudinary account at https://cloudinary.com
# Get credentials from Dashboard > Settings > Access Keys

CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_API_KEY=your-api-key
CLOUDINARY_API_SECRET=your-api-secret

# -----------------------------------------------------------------------------
# CORS
# -----------------------------------------------------------------------------
# Comma-separated list of allowed origins
CORS_ORIGINS=http://localhost:3801,http://localhost:3851

# -----------------------------------------------------------------------------
# Rate Limiting
# -----------------------------------------------------------------------------
RATE_LIMIT_MAX=1000
RATE_LIMIT_WINDOW_MS=60000
```

### Admin .env.example

```bash
# =============================================================================
# Admin UI Configuration
# =============================================================================

# -----------------------------------------------------------------------------
# Server
# -----------------------------------------------------------------------------
PORT=3801
NEXT_PUBLIC_APP_URL=http://localhost:3801

# -----------------------------------------------------------------------------
# Database
# -----------------------------------------------------------------------------
DATABASE_URL=postgresql://cms:cms_dev_password@localhost:5481/cms_admin

# -----------------------------------------------------------------------------
# CMS API
# -----------------------------------------------------------------------------
CMS_API_URL=http://localhost:3800

# -----------------------------------------------------------------------------
# Authentication - BetterAuth
# -----------------------------------------------------------------------------
# Generate secret: openssl rand -base64 32
BETTER_AUTH_SECRET=your-secret-key-here-generate-with-openssl

# TODO: Set up Google OAuth
# 1. Go to https://console.cloud.google.com
# 2. Create a new project or select existing
# 3. Enable Google+ API
# 4. Create OAuth 2.0 credentials
# 5. Add authorized redirect URI: http://localhost:3801/api/auth/callback/google

GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret

# -----------------------------------------------------------------------------
# Email - Resend
# -----------------------------------------------------------------------------
# TODO: Create a Resend account at https://resend.com
# Get API key from Dashboard > API Keys

RESEND_API_KEY=re_your_api_key_here
EMAIL_FROM=CMS <noreply@yourdomain.com>

# For development without Resend, emails are logged to console
EMAIL_PROVIDER=console  # Set to 'resend' in production

# -----------------------------------------------------------------------------
# Feature Flags
# -----------------------------------------------------------------------------
ENABLE_GOOGLE_AUTH=false  # Set to true once Google OAuth is configured
```

## Docker Configuration

### Main docker-compose.yml

```yaml
# docker/docker-compose.yml

version: '3.8'

services:
  postgres-content:
    image: postgres:15-alpine
    container_name: cms-postgres-content
    restart: unless-stopped
    ports:
      - "${CONTENT_DB_PORT:-5480}:5432"
    environment:
      POSTGRES_DB: ${CONTENT_DB_NAME:-cms_content}
      POSTGRES_USER: ${CONTENT_DB_USER:-cms}
      POSTGRES_PASSWORD: ${CONTENT_DB_PASSWORD:-cms_dev_password}
    volumes:
      - cms-content-data:/var/lib/postgresql/data
      - ./postgres/init-content.sql:/docker-entrypoint-initdb.d/init.sql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U cms -d cms_content"]
      interval: 10s
      timeout: 5s
      retries: 5

  postgres-admin:
    image: postgres:15-alpine
    container_name: cms-postgres-admin
    restart: unless-stopped
    ports:
      - "${ADMIN_DB_PORT:-5481}:5432"
    environment:
      POSTGRES_DB: ${ADMIN_DB_NAME:-cms_admin}
      POSTGRES_USER: ${ADMIN_DB_USER:-cms}
      POSTGRES_PASSWORD: ${ADMIN_DB_PASSWORD:-cms_dev_password}
    volumes:
      - cms-admin-data:/var/lib/postgresql/data
      - ./postgres/init-admin.sql:/docker-entrypoint-initdb.d/init.sql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U cms -d cms_admin"]
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    container_name: cms-redis
    restart: unless-stopped
    ports:
      - "${REDIS_PORT:-6380}:6379"
    volumes:
      - cms-redis-data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  cms-content-data:
  cms-admin-data:
  cms-redis-data:

networks:
  default:
    name: cms-network
```

### Preview docker-compose.preview.yml

```yaml
# docker/docker-compose.preview.yml
# Separate instance for ngrok/preview testing

version: '3.8'

services:
  postgres-content-preview:
    image: postgres:15-alpine
    container_name: cms-postgres-content-preview
    restart: unless-stopped
    ports:
      - "${PREVIEW_CONTENT_DB_PORT:-5490}:5432"
    environment:
      POSTGRES_DB: cms_content_preview
      POSTGRES_USER: cms
      POSTGRES_PASSWORD: cms_preview_password
    volumes:
      - cms-content-preview-data:/var/lib/postgresql/data

  postgres-admin-preview:
    image: postgres:15-alpine
    container_name: cms-postgres-admin-preview
    restart: unless-stopped
    ports:
      - "${PREVIEW_ADMIN_DB_PORT:-5491}:5432"
    environment:
      POSTGRES_DB: cms_admin_preview
      POSTGRES_USER: cms
      POSTGRES_PASSWORD: cms_preview_password
    volumes:
      - cms-admin-preview-data:/var/lib/postgresql/data

  redis-preview:
    image: redis:7-alpine
    container_name: cms-redis-preview
    restart: unless-stopped
    ports:
      - "${PREVIEW_REDIS_PORT:-6390}:6379"
    volumes:
      - cms-redis-preview-data:/data

volumes:
  cms-content-preview-data:
  cms-admin-preview-data:
  cms-redis-preview-data:

networks:
  default:
    name: cms-preview-network
```

## Setup Script

```bash
#!/bin/bash
# scripts/setup.sh

set -e

echo "🚀 CMS Development Setup"
echo "========================"

# Check for required tools
command -v node >/dev/null 2>&1 || { echo "❌ Node.js is required"; exit 1; }
command -v pnpm >/dev/null 2>&1 || { echo "❌ pnpm is required. Install: npm install -g pnpm"; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "❌ Docker is required"; exit 1; }

# Copy env files if they don't exist
echo "📝 Setting up environment files..."

if [ ! -f .env ]; then
  cp .env.example .env
  echo "   Created .env from .env.example"
fi

if [ ! -f api/.env.local ]; then
  cp api/.env.example api/.env.local
  echo "   Created api/.env.local from api/.env.example"
fi

if [ ! -f admin/.env.local ]; then
  cp admin/.env.example admin/.env.local
  echo "   Created admin/.env.local from admin/.env.example"
fi

# Generate BetterAuth secret if not set
if grep -q "your-secret-key-here" admin/.env.local; then
  SECRET=$(openssl rand -base64 32)
  if [[ "$OSTYPE" == "darwin"* ]]; then
    sed -i '' "s/your-secret-key-here-generate-with-openssl/$SECRET/" admin/.env.local
  else
    sed -i "s/your-secret-key-here-generate-with-openssl/$SECRET/" admin/.env.local
  fi
  echo "   Generated BetterAuth secret"
fi

# Install dependencies
echo "📦 Installing dependencies..."
pnpm install

# Start Docker services
echo "🐳 Starting Docker services..."
pnpm docker:up

# Wait for databases to be ready
echo "⏳ Waiting for databases..."
sleep 5

# Run migrations
echo "🗃️  Running database migrations..."
pnpm db:migrate

# Seed data (optional)
read -p "🌱 Seed development data? (y/N) " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
  pnpm db:seed
fi

echo ""
echo "✅ Setup complete!"
echo ""
echo "Next steps:"
echo "  1. Configure credentials in api/.env.local and admin/.env.local"
echo "     - Cloudinary (for media uploads)"
echo "     - Google OAuth (optional, for social login)"
echo "     - Resend (for emails)"
echo ""
echo "  2. Create a super admin:"
echo "     pnpm --filter admin admin:create"
echo ""
echo "  3. Start development:"
echo "     pnpm dev"
echo ""
echo "  4. Open:"
echo "     - API: http://localhost:\${API_PORT:-3800}"
echo "     - Admin: http://localhost:\${ADMIN_PORT:-3801}"
```

## API Package Scripts

```json
{
  "name": "api",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "dev:worker": "tsx watch src/worker.ts",
    "build": "tsup src/index.ts src/worker.ts --format cjs,esm --dts",
    "start": "node dist/index.js",
    "start:worker": "node dist/worker.js",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:coverage": "vitest run --coverage",
    "lint": "eslint src --ext .ts",
    "lint:fix": "eslint src --ext .ts --fix",
    "typecheck": "tsc --noEmit",
    "db:migrate": "prisma migrate dev",
    "db:migrate:prod": "prisma migrate deploy",
    "db:seed": "tsx prisma/seed.ts",
    "db:studio": "prisma studio"
  }
}
```

## Admin Package Scripts

```json
{
  "name": "admin",
  "scripts": {
    "dev": "next dev --port ${PORT:-3801}",
    "build": "next build",
    "start": "next start --port ${PORT:-3801}",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:coverage": "vitest run --coverage",
    "test:e2e": "playwright test",
    "lint": "next lint",
    "typecheck": "tsc --noEmit",
    "db:migrate": "prisma migrate dev",
    "db:migrate:prod": "prisma migrate deploy",
    "db:seed": "tsx prisma/seed.ts",
    "db:studio": "prisma studio",
    "admin:create": "tsx scripts/create-admin.ts"
  }
}
```

## Port Checking Utility

```typescript
// packages/shared/src/utils/port.ts

import { createServer } from 'net';

export async function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close();
      resolve(true);
    });
    server.listen(port);
  });
}

export async function findAvailablePort(startPort: number): Promise<number> {
  let port = startPort;
  while (!(await isPortAvailable(port))) {
    port++;
    if (port > startPort + 100) {
      throw new Error(`No available port found in range ${startPort}-${port}`);
    }
  }
  return port;
}
```

## ngrok Workflow

### Running Preview with ngrok

```bash
# Terminal 1: Local development
pnpm dev

# Terminal 2: Start preview Docker services
pnpm docker:preview

# Terminal 3: Start preview API
API_PORT=3850 \
DATABASE_URL=postgresql://cms:cms_preview_password@localhost:5490/cms_content_preview \
ADMIN_DATABASE_URL=postgresql://cms:cms_preview_password@localhost:5491/cms_admin_preview \
REDIS_URL=redis://localhost:6390 \
pnpm --filter api dev

# Terminal 4: Start preview Admin (optional)
PORT=3851 \
DATABASE_URL=postgresql://cms:cms_preview_password@localhost:5491/cms_admin_preview \
CMS_API_URL=http://localhost:3850 \
pnpm --filter admin dev

# Terminal 5: ngrok
ngrok http 3850  # For API
# or
ngrok http 3851  # For Admin UI
```

### Preview Scripts (Optional)

```json
{
  "scripts": {
    "preview:docker": "docker-compose -f docker/docker-compose.preview.yml up -d",
    "preview:api": "dotenv -e .env.preview -- pnpm --filter api dev",
    "preview:admin": "dotenv -e .env.preview -- pnpm --filter admin dev"
  }
}
```

## Deliverables

1. Monorepo structure with pnpm workspaces
2. Root package.json with workspace scripts
3. Environment example files for all services
4. Docker Compose configurations (dev + preview)
5. Setup script for first-time setup
6. Port configuration via environment variables
7. Documentation in CLAUDE.md

## Acceptance Criteria

- [ ] `pnpm install` installs all workspace dependencies
- [ ] `pnpm setup` runs full first-time setup
- [ ] `pnpm dev` starts API and Admin in parallel
- [ ] `API_PORT=3900 pnpm dev:api` starts on custom port
- [ ] `pnpm docker:up` starts all Docker services
- [ ] `pnpm docker:preview` starts separate preview instance
- [ ] No port conflicts with default configuration
- [ ] Preview instance runs independently of dev instance
- [ ] All credentials documented as TODOs in .env.example
- [ ] Setup script generates secrets automatically
