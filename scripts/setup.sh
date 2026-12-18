#!/bin/bash

set -e

echo ""
echo "========================================"
echo "  CMS Development Setup"
echo "========================================"
echo ""

# Check for required tools
echo "Checking prerequisites..."

if ! command -v node &> /dev/null; then
    echo "  [ERROR] Node.js is required but not installed"
    exit 1
fi
echo "  [OK] Node.js $(node -v)"

if ! command -v pnpm &> /dev/null; then
    echo "  [ERROR] pnpm is required. Install: npm install -g pnpm"
    exit 1
fi
echo "  [OK] pnpm $(pnpm -v)"

if ! command -v docker &> /dev/null; then
    echo "  [WARN] Docker is not installed. Database services will need to be set up manually."
    DOCKER_AVAILABLE=false
else
    echo "  [OK] Docker $(docker -v | cut -d' ' -f3 | tr -d ',')"
    DOCKER_AVAILABLE=true
fi

echo ""

# Copy env files if they don't exist
echo "Setting up environment files..."

if [ ! -f .env ]; then
    cp .env.example .env
    echo "  Created .env from .env.example"
else
    echo "  .env already exists (skipped)"
fi

if [ ! -f api/.env.local ]; then
    cp api/.env.example api/.env.local
    echo "  Created api/.env.local from api/.env.example"
else
    echo "  api/.env.local already exists (skipped)"
fi

if [ ! -f admin/.env.local ]; then
    cp admin/.env.example admin/.env.local
    echo "  Created admin/.env.local from admin/.env.example"
else
    echo "  admin/.env.local already exists (skipped)"
fi

# Generate BetterAuth secret if not set (hex: safe in sed replacements; base64 often contains /)
if grep -q "your-secret-key-here-generate-with-openssl" admin/.env.local 2>/dev/null; then
    SECRET=$(openssl rand -hex 32)
    PLACEHOLDER='your-secret-key-here-generate-with-openssl'
    if [[ "$OSTYPE" == "darwin"* ]]; then
        sed -i '' "s|${PLACEHOLDER}|${SECRET}|" admin/.env.local
    else
        sed -i "s|${PLACEHOLDER}|${SECRET}|" admin/.env.local
    fi
    echo "  Generated BetterAuth secret"
fi

echo ""

# Install dependencies
echo "Installing dependencies..."
pnpm install

echo ""

# Start Docker services if available
if [ "$DOCKER_AVAILABLE" = true ]; then
    echo "Starting Docker services..."
    pnpm docker:up

    echo "Waiting for databases to be ready..."
    sleep 5

    # Check if postgres is ready
    for i in {1..30}; do
        if docker exec cms-postgres-content pg_isready -U cms -d cms_content &> /dev/null; then
            echo "  Content database ready"
            break
        fi
        if [ $i -eq 30 ]; then
            echo "  [WARN] Content database not ready after 30 seconds"
        fi
        sleep 1
    done

    for i in {1..30}; do
        if docker exec cms-postgres-admin pg_isready -U cms -d cms_admin &> /dev/null; then
            echo "  Admin database ready"
            break
        fi
        if [ $i -eq 30 ]; then
            echo "  [WARN] Admin database not ready after 30 seconds"
        fi
        sleep 1
    done

    echo ""

    # Run migrations
    echo "Running database migrations..."
    pnpm db:migrate || echo "  [WARN] Migrations may have failed - check database connection"
fi

echo ""
echo "========================================"
echo "  Setup Complete!"
echo "========================================"
echo ""
echo "Next steps:"
echo ""
echo "  1. Configure credentials in api/.env.local and admin/.env.local:"
echo "     - Media storage (Azure Blob or S3-compatible; Azurite is fine locally)"
echo "     - Google OAuth (optional, for social login)"
echo "     - Resend (for emails: password reset, verification, invitations)"
echo ""
echo "  2. Create a super admin:"
echo "     pnpm --filter admin admin:create"
echo ""
echo "  3. Start development:"
echo "     pnpm dev"
echo ""
echo "  4. Open in browser:"
echo "     - API:   http://localhost:\${API_PORT:-3800}"
echo "     - Admin: http://localhost:\${ADMIN_PORT:-3801}"
echo ""
