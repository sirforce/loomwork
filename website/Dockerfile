# www.loomwork.link: the Astro website on the Node adapter (standalone server, listening on $PORT; default 4321).
# Build from the repository root (it uses the workspace client and form engine, the sample sets, the specs and
# CHANGELOG.md):
#   docker build -f website/Dockerfile -t loomwork-website .
#   docker run -p 4321:4321 -e LOOMWORK_API_URL=… -e LOOMWORK_READ_TOKEN=… loomwork-website
#
# Marketing pages and the blog render on request from the Loomwork tenant (LOOMWORK_API_URL, LOOMWORK_READ_TOKEN,
# read at run time), cached in memory and cleared by /api/revalidate (LOOMWORK_WEBHOOK_SECRET). The docs, changelog
# and sample downloads are built into the image. Pass LOOMWORK_API_URL and LOOMWORK_READ_TOKEN as build args to make
# the build fail when the CMS can't serve the site (optional; without them the check is skipped).
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/client/package.json packages/client/
COPY packages/forms/package.json packages/forms/
COPY website/package.json website/
RUN pnpm install --frozen-lockfile --filter website...
COPY packages/client packages/client
COPY packages/forms packages/forms
COPY samples samples
COPY specs specs
COPY CHANGELOG.md ./
COPY website website
ARG LOOMWORK_API_URL
ARG LOOMWORK_READ_TOKEN
ENV LOOMWORK_API_URL=$LOOMWORK_API_URL LOOMWORK_READ_TOKEN=$LOOMWORK_READ_TOKEN ASTRO_TELEMETRY_DISABLED=1
RUN pnpm --filter website build
RUN pnpm --filter website deploy --prod /out && cp -r website/dist /out/dist

FROM node:22-alpine
# The running service needs Node, not a package manager: the npm, npx, corepack and Yarn that the base image
# bundles are removed (their own dependencies carry advisories a scanner reports against this image), and the
# operating-system packages are brought up to date.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY --from=build /out ./
# Idle connections outlast the proxy in front (see scripts/keep-alive.cjs)
COPY website/scripts/keep-alive.cjs ./keep-alive.cjs
ENV NODE_OPTIONS="--require=/app/keep-alive.cjs"
USER node
EXPOSE 4321
CMD ["node", "dist/server/entry.mjs"]
