# syntax=docker/dockerfile:1
#
# Loomwork Admin UI image (Next.js standalone server).
# Build context is the repository root (pnpm workspace):
#   docker build -f admin/Dockerfile -t loomwork-admin .
#   docker build -f admin/Dockerfile --target tools -t loomwork-admin-tools .
#
# Targets:
#   runtime (default)  Admin UI server on port 3801
#   tools              Prisma CLI + tsx: migrations (`prisma migrate deploy`) and
#                      the first-run bootstrap (`tsx scripts/bootstrap.ts`, default CMD)
#
# NEXT_PUBLIC_APP_URL is compiled into the browser bundle: pass the URL people
# will open the Admin UI at (default http://localhost:3801).

ARG NODE_VERSION=22

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS base
RUN apk add --no-cache libc6-compat
ENV PNPM_HOME=/pnpm \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@9.15.0 && npm cache clean --force
WORKDIR /repo

# ---------------------------------------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY admin/package.json admin/
COPY packages/forms/package.json packages/forms/
# `admin...` also installs the workspace packages the Admin UI depends on (the form engine)
RUN \
    pnpm install --frozen-lockfile --filter "admin..."

# ---------------------------------------------------------------------------
# Sources + generated Prisma client. Also the image for migrations and bootstrap.
FROM deps AS tools
COPY packages/forms/ packages/forms/
RUN pnpm --filter @loomwork-cms/forms build
COPY admin/ admin/
WORKDIR /repo/admin
# Prisma 7 reads the datasource URL from prisma.config.ts; generate needs any value
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build \
    node_modules/.bin/prisma generate --config prisma/prisma.config.ts
ENV NODE_ENV=production
USER node
CMD ["node_modules/.bin/tsx", "scripts/bootstrap.ts"]

# ---------------------------------------------------------------------------
FROM tools AS build
USER root
ARG NEXT_PUBLIC_APP_URL=http://localhost:3801
# Where users get this build's source (AGPL-3.0 section 13); set it for a modified version
ARG NEXT_PUBLIC_LOOMWORK_SOURCE_URL=
# Public address of the media storage (the API's S3_PUBLIC_URL or AZURE_STORAGE_PUBLIC_URL). The Admin UI's
# Content-Security-Policy and image hosts are fixed at build time; without this, media from another host is blocked.
ARG S3_PUBLIC_URL=
ARG AZURE_STORAGE_PUBLIC_URL=
# Only when the sample gallery reads another index than the default (its preview images come from that host)
ARG SAMPLES_INDEX_URL=
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    NEXT_PUBLIC_LOOMWORK_SOURCE_URL=${NEXT_PUBLIC_LOOMWORK_SOURCE_URL} \
    S3_PUBLIC_URL=${S3_PUBLIC_URL} \
    AZURE_STORAGE_PUBLIC_URL=${AZURE_STORAGE_PUBLIC_URL} \
    SAMPLES_INDEX_URL=${SAMPLES_INDEX_URL} \
    NEXT_OUTPUT=standalone
# Route modules construct the Prisma client at import time; no connection is made
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build node_modules/.bin/next build

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runtime
# The running service needs Node, not a package manager: the npm, npx, corepack and Yarn that the base image
# bundles are removed (their own dependencies carry advisories a scanner reports against this image), and the
# operating-system packages are brought up to date.
RUN apk upgrade --no-cache && apk add --no-cache libc6-compat \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3801 \
    HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 loomwork && adduser -S -u 1001 -G loomwork loomwork
COPY --from=build --chown=loomwork:loomwork /repo/admin/.next/standalone ./
COPY --from=build --chown=loomwork:loomwork /repo/admin/.next/static ./admin/.next/static
USER loomwork
EXPOSE 3801
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=5 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/login" >/dev/null || exit 1
CMD ["node", "admin/server.js"]
