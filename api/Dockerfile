# syntax=docker/dockerfile:1
#
# Loomwork CMS API and worker image.
# Build context is the repository root (pnpm workspace):
#   docker build -f api/Dockerfile -t loomwork-api .
#   docker build -f api/Dockerfile --target migrate -t loomwork-api-migrate .
#
# Targets:
#   runtime (default)  API server (`node dist/index.js`) or worker (`node dist/jobs/worker.js`)
#   migrate            Applies Prisma migrations to the content database, then exits

ARG NODE_VERSION=22

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS base
RUN apk add --no-cache openssl libc6-compat
ENV PNPM_HOME=/pnpm \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    PATH=/pnpm:$PATH
RUN npm install -g pnpm@9.15.0 && npm cache clean --force
WORKDIR /repo

# ---------------------------------------------------------------------------
# Install the API's dependencies only (layer cached until a manifest changes)
FROM base AS deps
# Toolchain for native modules (bcrypt) when no prebuilt binary matches
RUN apk add --no-cache python3 make g++
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY api/package.json api/
# Workspace packages the API depends on (@loomwork-cms/mcp and what it uses)
COPY packages/client/package.json packages/client/
COPY packages/forms/package.json packages/forms/
COPY packages/mcp/package.json packages/mcp/
RUN \
    pnpm install --frozen-lockfile --filter "api..."

# ---------------------------------------------------------------------------
FROM deps AS build
COPY packages/client/ packages/client/
COPY packages/forms/ packages/forms/
COPY packages/mcp/ packages/mcp/
RUN pnpm --filter @loomwork-cms/client --filter @loomwork-cms/forms build && pnpm --filter @loomwork-cms/mcp build
COPY api/ api/
WORKDIR /repo/api
RUN pnpm exec prisma generate && pnpm build
# Self-contained production install (no dev dependencies) for the runtime image
RUN \
    cd /repo && pnpm --filter api deploy --prod /out \
    && cd /out && /repo/api/node_modules/.bin/prisma generate --schema prisma/schema.prisma \
    && rm -rf /out/src /out/tests

# ---------------------------------------------------------------------------
# One-shot migration job (uses the build stage, which has the Prisma CLI)
FROM build AS migrate
WORKDIR /repo/api
ENV NODE_ENV=production
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runtime
# The running service needs Node, not a package manager: the npm, npx, corepack and Yarn that the base image
# bundles are removed (their own dependencies carry advisories a scanner reports against this image), and the
# operating-system packages are brought up to date.
RUN apk upgrade --no-cache && apk add --no-cache openssl libc6-compat \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=3800
RUN addgroup -S -g 1001 loomwork && adduser -S -u 1001 -G loomwork loomwork
COPY --from=build --chown=loomwork:loomwork /out ./
USER loomwork
EXPOSE 3800
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- "http://127.0.0.1:${API_PORT}/health" >/dev/null || exit 1
CMD ["node", "dist/index.js"]
