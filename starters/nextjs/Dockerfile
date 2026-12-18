# Loomwork Next.js starter. Build from the repository root (it uses the workspace client):
#   docker build -f starters/nextjs/Dockerfile -t loomwork-nextjs .
#   docker run -p 4100:4100 --env-file starters/nextjs/.env.local loomwork-nextjs
# By default (LOOMWORK_PRERENDER=false) pages render on first request and are then cached (ISR),
# so no API access is needed at build time. To prerender, pass LOOMWORK_PRERENDER=true with the
# API build args (and LOOMWORK_DEMO, SITE_URL). Analytics, Turnstile and form settings are read at
# run time (/api/site-config), so one image works in every environment. The server listens on
# $PORT (Railway and most hosts set it; default 4100).
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/client/package.json packages/client/
COPY packages/forms/package.json packages/forms/
COPY starters/nextjs/package.json starters/nextjs/
RUN pnpm install --frozen-lockfile --filter @loomwork-cms/starter-nextjs...
COPY packages/client packages/client
COPY packages/forms packages/forms
COPY starters/nextjs starters/nextjs
ARG LOOMWORK_API_URL
ARG LOOMWORK_READ_TOKEN
ARG LOOMWORK_MEDIA_ORIGINS
# true: serve media without the image optimiser (media the server can't reach, e.g. the local showcase)
ARG LOOMWORK_IMAGES_UNOPTIMIZED=false
ARG LOOMWORK_PRERENDER=false
# Only needed when prerendering at build time (otherwise read at run time like everything else)
ARG LOOMWORK_DEMO
ARG SITE_URL
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1 \
    LOOMWORK_API_URL=$LOOMWORK_API_URL LOOMWORK_READ_TOKEN=$LOOMWORK_READ_TOKEN \
    LOOMWORK_MEDIA_ORIGINS=$LOOMWORK_MEDIA_ORIGINS LOOMWORK_PRERENDER=$LOOMWORK_PRERENDER \
    LOOMWORK_DEMO=$LOOMWORK_DEMO SITE_URL=$SITE_URL LOOMWORK_IMAGES_UNOPTIMIZED=$LOOMWORK_IMAGES_UNOPTIMIZED
RUN pnpm --filter @loomwork-cms/starter-nextjs build

FROM node:22-alpine
# The running service needs Node, not a package manager: the npm, npx, corepack and Yarn that the base image
# bundles are removed (their own dependencies carry advisories a scanner reports against this image), and the
# operating-system packages are brought up to date.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production PORT=4100 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
# Idle connections outlast the proxy in front (Railway, load balancers, tunnels): Node's 5 s default made the
# proxy reuse closed connections, and POSTs (form submissions) are not retried
ENV KEEP_ALIVE_TIMEOUT=65000
COPY --from=build /repo/starters/nextjs/.next/standalone ./
COPY --from=build /repo/starters/nextjs/.next/static ./starters/nextjs/.next/static
# Self-hosted theme fonts (scripts/fonts.mjs, run by the build)
COPY --from=build /repo/starters/nextjs/public ./starters/nextjs/public
# Next.js caches regenerated pages and optimised images here; the runtime user must be able to write it
RUN mkdir -p starters/nextjs/.next/cache && chown -R node:node starters/nextjs/.next
USER node
EXPOSE 4100
CMD ["node", "starters/nextjs/server.js"]
