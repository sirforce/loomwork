# syntax=docker/dockerfile:1
#
# Loomwork "release" image, for platforms that build from a Dockerfile but cannot
# pick a build target (Render, Railway) or that run release commands in the
# app's own image (Fly). One image that can:
#
#   - run the job worker (default CMD: node dist/jobs/worker.js), and
#   - migrate both databases before a deploy:   loomwork-release migrate
#   - create the first super admin (idempotent): loomwork-release bootstrap
#
# It is larger than the runtime images (it keeps the build toolchain and dev
# dependencies, including both Prisma CLIs). The API and Admin UI keep using the
# slim `runtime` targets of api/Dockerfile and admin/Dockerfile.
#
# Build context: repository root
#   docker build -f deploy/images/release.Dockerfile -t loomwork-release .
#
# Environment (see deploy/README.md for the full reference):
#   DATABASE_URL           content database (worker + content migrations)
#   ADMIN_DATABASE_URL     admin database (admin migrations + bootstrap)
#   plus, for the worker, everything the API needs (REDIS_URL, storage, ...)
#   plus, for bootstrap, the Admin UI's settings (BETTER_AUTH_SECRET,
#   PROVISIONING_SECRET, KEY_ENCRYPTION_SECRET, CMS_API_URL, NEXT_PUBLIC_APP_URL)

ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-alpine

RUN apk add --no-cache openssl libc6-compat python3 make g++
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@9.15.0 && npm cache clean --force
WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY api/package.json api/
COPY admin/package.json admin/
# Workspace packages the API and Admin UI depend on (@loomwork-cms/forms, @loomwork-cms/mcp and what it uses)
COPY packages/client/package.json packages/client/
COPY packages/forms/package.json packages/forms/
COPY packages/mcp/package.json packages/mcp/
RUN \
    pnpm install --frozen-lockfile --filter "api..." --filter "admin..."

COPY packages/client/ packages/client/
COPY packages/forms/ packages/forms/
COPY packages/mcp/ packages/mcp/
RUN pnpm --filter @loomwork-cms/client --filter @loomwork-cms/forms build && pnpm --filter @loomwork-cms/mcp build
COPY api/ api/
COPY admin/ admin/
RUN cd api && pnpm exec prisma generate && pnpm build
RUN cd admin && DATABASE_URL=postgresql://build:build@localhost:5432/build \
    node_modules/.bin/prisma generate --config prisma/prisma.config.ts

COPY deploy/images/release.sh /usr/local/bin/loomwork-release
RUN chmod 0755 /usr/local/bin/loomwork-release

ENV NODE_ENV=production
# Migrations and the worker run with the binaries in node_modules; no package manager is needed once the image is
# built. Removing npm, corepack and pnpm removes the advisories a scanner reports against their own dependencies.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
       /usr/local/lib/node_modules/pnpm /usr/local/bin/pnpm /usr/local/bin/pnpx /pnpm
USER node
WORKDIR /repo/api
CMD ["node", "dist/jobs/worker.js"]
