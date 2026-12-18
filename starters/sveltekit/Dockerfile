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
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
# adapter-node bundles what the server needs; the client package is bundled too.
COPY --from=build /repo/starters/sveltekit/build ./build
COPY --from=build /repo/starters/sveltekit/package.json ./package.json
# Idle connections outlast the proxy in front (see scripts/keep-alive.cjs)
COPY starters/sveltekit/scripts/keep-alive.cjs ./keep-alive.cjs
ENV NODE_OPTIONS="--require=/app/keep-alive.cjs"
USER node
EXPOSE 3000
CMD ["node", "build"]
