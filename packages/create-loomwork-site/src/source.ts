/**
 * Where starter files come from: a template bundled into the published package
 * (templates/<framework>.json, written at build time from starters/<framework>),
 * or, when developing inside the Loomwork repository, starters/<framework> itself.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Framework } from './frameworks.js';
import { withoutRepoOnlyTests } from './repo-only.js';

export interface TemplateFile {
  /** POSIX path relative to the starter root. */
  path: string;
  content: Buffer;
  executable?: boolean;
}

export interface Template {
  framework: Framework;
  files: TemplateFile[];
  /** Published versions of the Loomwork packages, by package name (npm and NuGet). */
  versions: Record<string, string>;
  /** Where the files came from: 'bundled' or 'repository'. */
  origin: 'bundled' | 'repository';
  /** The repository root, when the files came from a checkout. */
  repoRoot?: string;
  /** The MIT licence of the starter code (starters/LICENSE), written into a new project as NOTICE. */
  starterLicense?: string;
}

/** Folders never copied: dependencies, build output, caches, test output, screenshots. */
export const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.next',
  '.astro',
  '.nuxt',
  '.output',
  '.data',
  '.svelte-kit',
  '.turbo',
  '.vercel',
  'screenshots',
  'bin',
  'obj',
  'test-results',
  'TestResults',
  'playwright-report',
  'coverage',
]);

/** Files never copied: local settings and secrets, generated files, repo-only tooling. */
export const EXCLUDED_FILES = new Set([
  '.env',
  '.env.local',
  '.env.demo',
  '.DS_Store',
  'next-env.d.ts',
  // Repository-only: builds from the monorepo root (a standalone Dockerfile is written instead)
  'Dockerfile.dockerignore',
  // Repository-only: needs the Admin UI's Playwright install from the monorepo
  'scripts/screenshots.mjs',
]);

const excludedFile = (rel: string) =>
  EXCLUDED_FILES.has(rel) ||
  EXCLUDED_FILES.has(rel.split('/').pop() ?? '') ||
  rel.endsWith('.tsbuildinfo') ||
  /(^|\/)\.env\.(?!example$)[^/]+$/.test(rel);

/** Read a starter folder into template files (sorted by path), skipping excluded files. */
export function collectStarter(root: string): TemplateFile[] {
  const out: TemplateFile[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const rel = relative(root, full).split(sep).join('/');
      const st = statSync(full);
      if (st.isDirectory()) {
        if (!EXCLUDED_DIRS.has(name)) walk(full);
      } else if (st.isFile() && !excludedFile(rel)) {
        out.push({ path: rel, content: readFileSync(full), ...(st.mode & 0o111 ? { executable: true } : {}) });
      }
    }
  };
  walk(root);
  // A new project keeps the tests of its own code, not the ones that read this repository (see repo-only.ts)
  return withoutRepoOnlyTests(out).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * Versions of the published packages a starter can depend on, read from a repository checkout: the MIT packages
 * under packages/ and the NuGet client. Private workspace packages (the server's shared code) are not published,
 * so a starter can never depend on one and their names stay out of the bundled versions.json.
 */
export function repoVersions(repoRoot: string): Record<string, string> {
  const versions: Record<string, string> = {};
  const packages = join(repoRoot, 'packages');
  for (const name of existsSync(packages) ? readdirSync(packages).sort() : []) {
    const pkg = join(packages, name, 'package.json');
    if (existsSync(pkg)) {
      const json = JSON.parse(readFileSync(pkg, 'utf8')) as { name?: string; version?: string; private?: boolean; license?: string };
      if (json.name && json.version && !json.private && json.license === 'MIT') versions[json.name] = json.version;
    }
  }
  const csproj = join(packages, 'dotnet', 'src', 'Loomwork.Client', 'Loomwork.Client.csproj');
  if (existsSync(csproj)) {
    const version = /<Version>([^<]+)<\/Version>/.exec(readFileSync(csproj, 'utf8'))?.[1];
    if (version) versions['Loomwork.Client'] = version;
  }
  return versions;
}

/** The licence of the starter code, from a repository checkout. */
export function starterLicense(repoRoot: string): string | undefined {
  const file = join(repoRoot, 'starters', 'LICENSE');
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

interface BundledFile {
  path: string;
  encoding: 'utf8' | 'base64';
  content: string;
  executable?: boolean;
}

/** Serialize a template for the package's templates/ folder (text stays readable, binaries are base64). */
export function serializeTemplate(framework: Framework, files: TemplateFile[]): string {
  const bundled: BundledFile[] = files.map((f) => {
    const text = f.content.toString('utf8');
    const isText = !text.includes('\u0000') && Buffer.from(text, 'utf8').equals(f.content);
    return {
      path: f.path,
      encoding: isText ? 'utf8' : 'base64',
      content: isText ? text : f.content.toString('base64'),
      ...(f.executable ? { executable: true } : {}),
    };
  });
  return JSON.stringify({ framework, files: bundled }, null, 1) + '\n';
}

export function deserializeTemplate(json: string): TemplateFile[] {
  const parsed = JSON.parse(json) as { files: BundledFile[] };
  return parsed.files.map((f) => ({
    path: f.path,
    content: Buffer.from(f.content, f.encoding),
    ...(f.executable ? { executable: true } : {}),
  }));
}

/** This package's root folder (one up from src/ or dist/). */
export const packageRoot = () => resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The Loomwork repository root when this package runs from a checkout, else undefined. */
export function findRepoRoot(from = packageRoot()): string | undefined {
  const root = resolve(from, '..', '..');
  return existsSync(join(root, 'starters')) && existsSync(join(root, 'pnpm-workspace.yaml')) ? root : undefined;
}

export interface LoadOptions {
  /** Use the bundled templates in this folder (default: a surrounding checkout, else this package's templates/). */
  templatesDir?: string;
  /** Read from this repository checkout instead of the bundled templates. */
  repoRoot?: string;
}

/**
 * Load a starter. An explicit repository or templates folder wins; otherwise a surrounding Loomwork
 * checkout (development: always the current starters), otherwise the templates bundled into the package.
 */
export function loadTemplate(framework: Framework, options: LoadOptions = {}): Template {
  if (options.repoRoot) return fromRepo(framework, options.repoRoot);
  if (!options.templatesDir) {
    const repoRoot = findRepoRoot();
    if (repoRoot) return fromRepo(framework, repoRoot);
  }
  const templatesDir = options.templatesDir ?? join(packageRoot(), 'templates');
  const file = join(templatesDir, `${framework}.json`);
  if (!existsSync(file)) throw new Error(`No template for "${framework}" (looked in ${templatesDir}). Reinstall create-loomwork-site.`);
  const versionsFile = join(templatesDir, 'versions.json');
  const licenseFile = join(templatesDir, 'LICENSE');
  return {
    framework,
    files: deserializeTemplate(readFileSync(file, 'utf8')),
    versions: existsSync(versionsFile) ? (JSON.parse(readFileSync(versionsFile, 'utf8')) as Record<string, string>) : {},
    origin: 'bundled',
    ...(existsSync(licenseFile) ? { starterLicense: readFileSync(licenseFile, 'utf8') } : {}),
  };
}

function fromRepo(framework: Framework, repoRoot: string): Template {
  const dir = join(repoRoot, 'starters', framework);
  if (!existsSync(dir)) throw new Error(`Starter not found: ${dir}`);
  const license = starterLicense(repoRoot);
  return { framework, files: collectStarter(dir), versions: repoVersions(repoRoot), origin: 'repository', repoRoot, ...(license ? { starterLicense: license } : {}) };
}
