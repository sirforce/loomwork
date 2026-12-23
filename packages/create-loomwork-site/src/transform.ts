/**
 * Turn a starter from the monorepo into a standalone project: published package versions instead of
 * workspace links, no scripts that build workspace packages, and build files that work outside the repo.
 */
import type { Framework } from './frameworks.js';

type Json = Record<string, unknown>;

/** `workspace:*` (or `workspace:^1.0.0`, …) → `^<published version>`. */
export function rewriteWorkspaceDeps(deps: Record<string, string> | undefined, versions: Record<string, string>) {
  if (!deps) return deps;
  const out: Record<string, string> = {};
  for (const [name, range] of Object.entries(deps)) {
    if (!range.startsWith('workspace:')) {
      out[name] = range;
      continue;
    }
    const version = versions[name];
    if (!version) throw new Error(`No published version known for ${name} (it is a workspace dependency)`);
    out[name] = `^${version}`;
  }
  return out;
}

/** A step that only makes sense inside the monorepo, e.g. `pnpm --filter @loomwork-cms/client build`. */
const repoOnlyStep = (step: string) => /--filter\s+\S*@loomwork-cms\//.test(step) || /scripts\/screenshots\.mjs/.test(step);

/**
 * Remove the steps of each script that only work inside the monorepo, and the steps that run a script removed
 * that way: `predev: pnpm --filter @loomwork-cms/client build && node scripts/fonts.mjs` keeps the fonts step, and
 * so does `predev: pnpm run build:client && node scripts/fonts.mjs`. A script left with nothing to run is removed.
 */
export function stripRepoScripts(scripts: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!scripts) return scripts;
  const current: Record<string, string> = { ...scripts };
  const removed = new Set<string>();
  const runsRemoved = (step: string) => {
    const runs = /^(?:pnpm|npm|yarn)\s+(?:run\s+)?(\S+)$/.exec(step.trim())?.[1];
    return runs !== undefined && removed.has(runs);
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const [k, v] of Object.entries(current)) {
      if (removed.has(k)) continue;
      const steps = v.split('&&');
      const kept = steps.filter((step) => !repoOnlyStep(step) && !runsRemoved(step));
      if (kept.length === steps.length) continue;
      changed = true;
      if (kept.length === 0) removed.add(k);
      else current[k] = kept.map((step) => step.trim()).join(' && ');
    }
  }
  return Object.fromEntries(Object.entries(current).filter(([k]) => !removed.has(k)));
}

/** A valid npm package name from a folder name. */
export function packageName(dir: string): string {
  const base = dir.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? '';
  const name = base
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+|[-]+$/g, '');
  return name || 'loomwork-site';
}

/** What a new site's package.json says about itself: it is the owner's project, not a Loomwork starter. */
export const SITE_DESCRIPTION = 'A website on the Loomwork headless CMS.';

export function transformPackageJson(text: string, options: { name: string; versions: Record<string, string>; description?: string }): string {
  const pkg = JSON.parse(text) as Json;
  pkg.name = options.name;
  pkg.version = '0.1.0';
  // The starter is MIT; what its owner builds from it is theirs to license (the starter's licence is in NOTICE)
  delete pkg.license;
  for (const key of ['repository', 'homepage', 'bugs', 'author']) delete pkg[key];
  if ('description' in pkg) pkg.description = options.description ?? SITE_DESCRIPTION;
  for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    if (pkg[key]) pkg[key] = rewriteWorkspaceDeps(pkg[key] as Record<string, string>, options.versions);
  }
  if (pkg.scripts) pkg.scripts = stripRepoScripts(pkg.scripts as Record<string, string>);

  // Patched versions of packages a starter's dependencies bring in. Inside the repository the root package pins
  // them; a project made from the starter has no such root, so the pins travel with it, for every package manager.
  const patched = (pkg.loomwork as { overrides?: Record<string, string> } | undefined)?.overrides;
  delete pkg.loomwork;
  if (patched && Object.keys(patched).length) {
    const byName = Object.fromEntries(Object.entries(patched).map(([selector, version]) => [selector.replace(/(?!^)@[^@/]*$/, ''), version]));
    pkg.overrides = { ...(pkg.overrides as Record<string, string> | undefined), ...byName };
    pkg.resolutions = { ...(pkg.resolutions as Record<string, string> | undefined), ...byName };
    pkg.pnpm = { ...(pkg.pnpm as Json | undefined), overrides: { ...((pkg.pnpm as { overrides?: Record<string, string> } | undefined)?.overrides), ...patched } };
  }
  return JSON.stringify(pkg, null, 2) + '\n';
}

/** ProjectReference to the repo's .NET client → PackageReference to the published NuGet package. */
export function transformCsproj(text: string, versions: Record<string, string>): string {
  return text.replace(/<ProjectReference\s+Include="[^"]*Loomwork\.Client\.csproj"\s*\/>/g, () => {
    const version = versions['Loomwork.Client'];
    if (!version) throw new Error('No published version known for Loomwork.Client');
    return `<PackageReference Include="Loomwork.Client" Version="${version}" />`;
  });
}

/** Drop solution entries that point outside the project (the repo's packages/dotnet). */
export function transformSlnx(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/Path="\.\.\//.test(line))
    .join('\n');
}

/** railway.json in the repo builds from the monorepo root; a standalone project builds its own Dockerfile. */
export function transformRailwayJson(text: string): string {
  const config = JSON.parse(text) as Json & { build?: Json };
  if (config.build) {
    config.build.dockerfilePath = 'Dockerfile';
    delete config.build.watchPatterns;
  }
  return JSON.stringify(config, null, 2) + '\n';
}

/** Make sure secrets stay out of version control. */
export function ensureGitignore(text: string | undefined): string {
  const lines = (text ?? '').split('\n').filter((l, i, all) => l !== '' || i < all.length - 1);
  for (const entry of ['.env', '.env.local']) if (!lines.includes(entry)) lines.push(entry);
  return lines.join('\n') + '\n';
}

const NODE_IGNORE = `node_modules
.git
.env
.env.*
!.env.example
Dockerfile
.dockerignore
`;

export const DOCKERIGNORE: Record<Framework, string> = {
  nextjs: `${NODE_IGNORE}.next
`,
  astro: `${NODE_IGNORE}dist
.astro
`,
  nuxt: `${NODE_IGNORE}.nuxt
.output
.data
`,
  sveltekit: `${NODE_IGNORE}build
.svelte-kit
`,
  aspnetcore: `**/bin
**/obj
.git
.env
.env.*
!.env.example
Dockerfile
.dockerignore
`,
};

const INSTALL = `RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml* ./
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi
COPY . .`;

const NO_PACKAGE_MANAGER = `# A running site needs Node, not a package manager: remove the bundled npm, corepack and Yarn (their own
# dependencies carry advisories a scanner reports against the image) and update the operating-system packages.
RUN apk upgrade --no-cache \\
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg`;

const KEEP_ALIVE = `# Idle connections outlast the proxy in front (see scripts/keep-alive.cjs)
COPY scripts/keep-alive.cjs ./keep-alive.cjs
ENV NODE_OPTIONS="--require=/app/keep-alive.cjs"`;

/**
 * Dockerfiles for a project on its own (the repo's Dockerfiles build from the monorepo root). The stage that runs
 * the site is the starter's own, with project paths: tests/standalone.test.ts compares the two, so a change to a
 * starter's Dockerfile has to be made here too.
 */
export const DOCKERFILES: Record<Framework, string> = {
  nextjs: `# Build and run:
#   docker build -t my-loomwork-site .
#   docker run -p 4100:4100 --env-file .env my-loomwork-site
# By default (LOOMWORK_PRERENDER=false) pages render on first request and are then cached (ISR), so no API
# access is needed at build time. To prerender, pass LOOMWORK_PRERENDER=true with the API build args (and
# LOOMWORK_DEMO, SITE_URL). The server listens on $PORT (default 4100).
FROM node:22-alpine AS build
${INSTALL}
ARG LOOMWORK_API_URL
ARG LOOMWORK_READ_TOKEN
ARG LOOMWORK_MEDIA_ORIGINS
# true: serve media without the image optimiser (media the server can't reach)
ARG LOOMWORK_IMAGES_UNOPTIMIZED=false
ARG LOOMWORK_PRERENDER=false
# Only needed when prerendering at build time (otherwise read at run time like everything else)
ARG LOOMWORK_DEMO
ARG SITE_URL
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1 \\
    LOOMWORK_API_URL=$LOOMWORK_API_URL LOOMWORK_READ_TOKEN=$LOOMWORK_READ_TOKEN \\
    LOOMWORK_MEDIA_ORIGINS=$LOOMWORK_MEDIA_ORIGINS LOOMWORK_PRERENDER=$LOOMWORK_PRERENDER \\
    LOOMWORK_DEMO=$LOOMWORK_DEMO SITE_URL=$SITE_URL LOOMWORK_IMAGES_UNOPTIMIZED=$LOOMWORK_IMAGES_UNOPTIMIZED
# "pnpm build" first copies the theme fonts into public/fonts (prebuild: scripts/fonts.mjs)
RUN pnpm build && mkdir -p public

FROM node:22-alpine
${NO_PACKAGE_MANAGER}
WORKDIR /app
ENV NODE_ENV=production PORT=4100 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
# Idle connections outlast the proxy in front (load balancers, tunnels): Node's 5 s default made the proxy
# reuse closed connections, and POSTs (form submissions) are not retried
ENV KEEP_ALIVE_TIMEOUT=65000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
# Self-hosted theme fonts and anything else in public/ (the standalone server does not include it)
COPY --from=build /app/public ./public
# Next.js caches regenerated pages and optimised images here; the runtime user must be able to write it
RUN mkdir -p .next/cache && chown -R node:node .next
USER node
EXPOSE 4100
CMD ["node", "server.js"]
`,
  astro: `# The Astro site as a Node server (listening on $PORT; default 4101):
#   docker build -t my-loomwork-site .
#   docker run -p 4101:4101 --env-file .env my-loomwork-site
#
# Two modes (build arg LOOMWORK_ADAPTER):
#   node (default)  every page renders on request with an in-memory cache, plus preview and the
#                   revalidation webhook. No API access is needed at build time.
#   static          content pages are prerendered at build time (pass LOOMWORK_API_URL,
#                   LOOMWORK_READ_TOKEN, SITE_URL and LOOMWORK_DEMO as build args); the server
#                   serves them and runs the on-demand routes (form proxy, /privacy, site config).
# For a fully static site with no server, run \`pnpm build\` and deploy dist/ to a static host instead.
FROM node:22-alpine AS build
${INSTALL}
ARG LOOMWORK_ADAPTER=node
ARG LOOMWORK_API_URL=http://localhost:3960
ARG LOOMWORK_MEDIA_ORIGINS
ARG LOOMWORK_READ_TOKEN
ARG LOOMWORK_DEMO
ARG SITE_URL
ARG LOOMWORK_IMAGES_UNOPTIMIZED=false
ENV LOOMWORK_ADAPTER=$LOOMWORK_ADAPTER LOOMWORK_API_URL=$LOOMWORK_API_URL LOOMWORK_MEDIA_ORIGINS=$LOOMWORK_MEDIA_ORIGINS \\
    LOOMWORK_READ_TOKEN=$LOOMWORK_READ_TOKEN LOOMWORK_DEMO=$LOOMWORK_DEMO SITE_URL=$SITE_URL ASTRO_TELEMETRY_DISABLED=1 \\
    LOOMWORK_IMAGES_UNOPTIMIZED=$LOOMWORK_IMAGES_UNOPTIMIZED
RUN pnpm build && pnpm prune --prod

FROM node:22-alpine
${NO_PACKAGE_MANAGER}
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4101
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
${KEEP_ALIVE}
USER node
EXPOSE 4101
CMD ["node", "dist/server/entry.mjs"]
`,
  nuxt: `#   docker build -t my-loomwork-site .
#   docker run -p 4200:3000 --env-file .env my-loomwork-site
FROM node:22-alpine AS build
${INSTALL}
RUN pnpm build

FROM node:22-alpine
${NO_PACKAGE_MANAGER}
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /app/.output ./.output
${KEEP_ALIVE}
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
`,
  sveltekit: `#   docker build -t my-loomwork-site .
#   docker run -p 4201:3000 --env-file .env my-loomwork-site
FROM node:22-alpine AS build
${INSTALL}
RUN pnpm build && pnpm prune --prod

FROM node:22-alpine
${NO_PACKAGE_MANAGER}
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
# adapter-node refuses larger request bodies before any route runs (its default is 512K): room for a form's one
# 10 MB file. The routes keep their own, smaller limits.
ENV BODY_SIZE_LIMIT=11M
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
${KEEP_ALIVE}
USER node
EXPOSE 3000
CMD ["node", "build"]
`,
  aspnetcore: `#   docker build -t my-loomwork-site .
#   docker run -p 8080:8080 --env-file .env my-loomwork-site
# For .NET 8 (LTS): --build-arg DOTNET_VERSION=8.0 --build-arg TARGET_FRAMEWORK=net8.0
# Listens on 8080, or on $PORT when the host sets it.
ARG DOTNET_VERSION=11.0

FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
ARG TARGET_FRAMEWORK=net11.0
WORKDIR /src
COPY src/Loomwork.Starter/ src/Loomwork.Starter/
RUN dotnet publish src/Loomwork.Starter/Loomwork.Starter.csproj \\
    -c Release -f \${TARGET_FRAMEWORK} -o /app /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:\${DOTNET_VERSION}
# Bring the operating-system packages up to date: the base image is rebuilt less often than fixes are published
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_HTTP_PORTS=8080
# Behind the host's TLS proxy: trust X-Forwarded-Proto/For so HTTPS is detected (secure cookies, HSTS).
ENV ASPNETCORE_FORWARDEDHEADERS_ENABLED=true
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Loomwork.Starter.dll"]
`,
};
