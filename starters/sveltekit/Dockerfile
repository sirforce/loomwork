# Loomwork SvelteKit starter (adapter-node). Build from the repository root (the
# starter uses the workspace client package):
#   docker build -f starters/sveltekit/Dockerfile -t loomwork-sveltekit .
#   docker run -p 4201:3000 --env-file starters/sveltekit/.env loomwork-sveltekit
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/client packages/client
COPY packages/forms packages/forms
COPY starters/sveltekit starters/sveltekit
RUN pnpm install --filter @loomwork-cms/starter-sveltekit...
RUN pnpm --filter @loomwork-cms/starter-sveltekit build

FROM node:22-alpine
# The running service needs Node, not a package manager: the npm, npx, corepack and Yarn that the base image
# bundles are removed (their own dependencies carry advisories a scanner reports against this image), and the
# operating-system packages are brought up to date.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
# adapter-node refuses larger request bodies before any route runs (its default is 512K): room for a form's one
# 10 MB file (spec 081). The routes keep their own, smaller limits.
ENV BODY_SIZE_LIMIT=11M
# adapter-node bundles what the server needs; the client package is bundled too.
COPY --from=build /repo/starters/sveltekit/build ./build
COPY --from=build /repo/starters/sveltekit/package.json ./package.json
# Idle connections outlast the proxy in front (see scripts/keep-alive.cjs)
COPY starters/sveltekit/scripts/keep-alive.cjs ./keep-alive.cjs
ENV NODE_OPTIONS="--require=/app/keep-alive.cjs"
USER node
EXPOSE 3000
CMD ["node", "build"]
