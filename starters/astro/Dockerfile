# Loomwork Astro starter on the Node adapter (standalone server, listening on $PORT; default 4101).
# Build from the repository root (it uses the workspace client and form engine):
#   docker build -f starters/astro/Dockerfile -t loomwork-astro .
#   docker run -p 4101:4101 --env-file starters/astro/.env.local loomwork-astro
#
# Two modes (build arg LOOMWORK_ADAPTER):
#   node (default)  every page renders on request with an in-memory cache, plus preview and the
#                   revalidation webhook. No API access is needed at build time.
#   static          content pages are prerendered at build time (pass LOOMWORK_API_URL,
#                   LOOMWORK_READ_TOKEN, SITE_URL and LOOMWORK_DEMO as build args); the server
#                   serves them and runs the on-demand routes (form proxy, /privacy, site config).
# Either way, analytics, Turnstile and the forms API key are read at run time.
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/client/package.json packages/client/
COPY packages/forms/package.json packages/forms/
COPY starters/astro/package.json starters/astro/
RUN pnpm install --frozen-lockfile --filter @loomwork-cms/starter-astro...
COPY packages/client packages/client
COPY packages/forms packages/forms
COPY starters/astro starters/astro
ARG LOOMWORK_ADAPTER=node
ARG LOOMWORK_API_URL=http://localhost:3960
ARG LOOMWORK_MEDIA_ORIGINS
ARG LOOMWORK_READ_TOKEN
ARG LOOMWORK_DEMO
ARG SITE_URL
ARG LOOMWORK_IMAGES_UNOPTIMIZED=false
ENV LOOMWORK_ADAPTER=$LOOMWORK_ADAPTER LOOMWORK_API_URL=$LOOMWORK_API_URL LOOMWORK_MEDIA_ORIGINS=$LOOMWORK_MEDIA_ORIGINS \
    LOOMWORK_READ_TOKEN=$LOOMWORK_READ_TOKEN LOOMWORK_DEMO=$LOOMWORK_DEMO SITE_URL=$SITE_URL ASTRO_TELEMETRY_DISABLED=1 \
    LOOMWORK_IMAGES_UNOPTIMIZED=$LOOMWORK_IMAGES_UNOPTIMIZED
RUN pnpm --filter @loomwork-cms/starter-astro build
RUN pnpm --filter @loomwork-cms/starter-astro deploy --prod /out && cp -r starters/astro/dist /out/dist

FROM node:22-alpine
# The running service needs Node, not a package manager: the npm, npx, corepack and Yarn that the base image
# bundles are removed (their own dependencies carry advisories a scanner reports against this image), and the
# operating-system packages are brought up to date.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4101
COPY --from=build /out ./
# Idle connections outlast the proxy in front (see scripts/keep-alive.cjs)
COPY starters/astro/scripts/keep-alive.cjs ./keep-alive.cjs
ENV NODE_OPTIONS="--require=/app/keep-alive.cjs"
USER node
EXPOSE 4101
CMD ["node", "dist/server/entry.mjs"]
