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

/** Scripts that only make sense inside the monorepo, e.g. `pnpm --filter @loomwork-cms/client build`. */
const repoOnlyScript = (command: string) => /--filter\s+\S*@loomwork-cms\//.test(command) || /scripts\/screenshots\.mjs/.test(command);

/**
 * Remove repo-only scripts, drop steps that run a removed script from `&&` chains
 * (`predev: pnpm run build:client && node scripts/fonts.mjs` keeps the fonts step),
 * and remove scripts left with nothing to run.
 */
export function stripRepoScripts(scripts: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!scripts) return scripts;
  const current: Record<string, string> = { ...scripts };
  const removed = new Set(Object.keys(current).filter((k) => repoOnlyScript(current[k]!)));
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
      const kept = steps.filter((step) => !runsRemoved(step));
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

export function transformPackageJson(text: string, options: { name: string; versions: Record<string, string> }): string {
  const pkg = JSON.parse(text) as Json;
  pkg.name = options.name;
  pkg.version = '0.1.0';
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

/** Dockerfiles for a project on its own (the repo's Dockerfiles build from the monorepo root). */
export const DOCKERFILES: Record<Framework, string> = {
  nextjs: `# Build and run:
#   docker build -t my-loomwork-site .
#   docker run -p 4100:4100 --env-file .env my-loomwork-site
# Pages are prerendered when the API is reachable at build time (pass the build args);
# with LOOMWORK_PRERENDER=false everything renders on first request instead.
FROM node:22-alpine AS build
${INSTALL}
ARG LOOMWORK_API_URL
ARG LOOMWORK_READ_TOKEN
ARG LOOMWORK_MEDIA_ORIGINS
ARG LOOMWORK_PRERENDER=false
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1 \\
    LOOMWORK_API_URL=$LOOMWORK_API_URL LOOMWORK_READ_TOKEN=$LOOMWORK_READ_TOKEN \\
    LOOMWORK_MEDIA_ORIGINS=$LOOMWORK_MEDIA_ORIGINS LOOMWORK_PRERENDER=$LOOMWORK_PRERENDER
RUN pnpm build

FROM node:22-alpine
# A running site needs Node, not a package manager: remove the bundled npm, corepack and Yarn (their own
# dependencies carry advisories a scanner reports against the image) and update the operating-system packages.
RUN apk upgrade --no-cache \\
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production PORT=4100 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
USER node
EXPOSE 4100
CMD ["node", "server.js"]
`,
  astro: `# The Astro site as a Node server (LOOMWORK_ADAPTER=node): pages render on request with an
# in-memory cache, and preview and the revalidation webhook are available.
#   docker build -t my-loomwork-site .
#   docker run -p 4101:4101 --env-file .env my-loomwork-site
# For a fully static site, run \`pnpm build\` and deploy dist/ to a static host instead.
FROM node:22-alpine AS build
${INSTALL}
ARG LOOMWORK_API_URL=http://localhost:3960
ARG LOOMWORK_MEDIA_ORIGINS
ENV LOOMWORK_ADAPTER=node LOOMWORK_API_URL=$LOOMWORK_API_URL LOOMWORK_MEDIA_ORIGINS=$LOOMWORK_MEDIA_ORIGINS ASTRO_TELEMETRY_DISABLED=1
RUN pnpm build && pnpm prune --prod

FROM node:22-alpine
# A running site needs Node, not a package manager: remove the bundled npm, corepack and Yarn (their own
# dependencies carry advisories a scanner reports against the image) and update the operating-system packages.
RUN apk upgrade --no-cache \\
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4101
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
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
# A running site needs Node, not a package manager: remove the bundled npm, corepack and Yarn (their own
# dependencies carry advisories a scanner reports against the image) and update the operating-system packages.
RUN apk upgrade --no-cache \\
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /app/.output ./.output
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
# A running site needs Node, not a package manager: remove the bundled npm, corepack and Yarn (their own
# dependencies carry advisories a scanner reports against the image) and update the operating-system packages.
RUN apk upgrade --no-cache \\
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
USER node
EXPOSE 3000
CMD ["node", "build"]
`,
  aspnetcore: `#   docker build -t my-loomwork-site .
#   docker run -p 8080:8080 --env-file .env my-loomwork-site
# For .NET 8 (LTS): --build-arg DOTNET_VERSION=8.0 --build-arg TARGET_FRAMEWORK=net8.0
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
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Loomwork.Starter.dll"]
`,
};
