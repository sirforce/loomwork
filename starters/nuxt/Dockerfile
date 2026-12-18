# Loomwork Nuxt starter. Build from the repository root (the starter uses the
# workspace client package):
#   docker build -f starters/nuxt/Dockerfile -t loomwork-nuxt .
#   docker run -p 4200:3000 --env-file starters/nuxt/.env loomwork-nuxt
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/client packages/client
COPY packages/forms packages/forms
COPY starters/nuxt starters/nuxt
RUN pnpm install --filter @loomwork-cms/starter-nuxt...
RUN pnpm --filter @loomwork-cms/starter-nuxt build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /repo/starters/nuxt/.output ./.output
# Idle connections outlast the proxy in front (see scripts/keep-alive.cjs)
COPY starters/nuxt/scripts/keep-alive.cjs ./keep-alive.cjs
ENV NODE_OPTIONS="--require=/app/keep-alive.cjs"
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
