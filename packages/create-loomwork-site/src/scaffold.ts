/** Create a project folder from a starter template. */
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { COMPOSE_STACK, FRAMEWORK_INFO, renderNote, type Framework, type Sample } from './frameworks.js';
import { standaloneReadme, transformAgents } from './docs.js';
import { buildEnv, parseEnv } from './env.js';
import { loadTemplate, type LoadOptions, type Template, type TemplateFile } from './source.js';
import {
  DOCKERFILES,
  DOCKERIGNORE,
  ensureGitignore,
  packageName,
  transformCsproj,
  transformPackageJson,
  transformRailwayJson,
  transformSlnx,
} from './transform.js';

export interface ScaffoldOptions extends LoadOptions {
  framework: Framework;
  sample: Sample;
  /** Target folder (created when missing). */
  dir: string;
  /** Write into a folder that already has files (existing files with the same names are replaced). */
  force?: boolean;
  /** Demo-stack values (.env.demo) to put in .env; by default read from ./.env.demo or the checkout's. */
  demoEnv?: Record<string, string> | null;
  /** Secret generator for .env (tests). */
  secret?: () => string;
  /** Where to look for .env.demo first (default: process.cwd()). */
  cwd?: string;
  /** Already loaded template (tests). */
  template?: Template;
}

export interface ScaffoldResult {
  dir: string;
  files: string[];
  template: Template;
  /** Whether .env got API keys from a running demo stack. */
  keysFromDemo: boolean;
}

/** Entries that don't make a folder "non-empty". */
const HARMLESS = new Set(['.git', '.DS_Store', 'Thumbs.db']);

export function isEmptyDir(dir: string): boolean {
  return !existsSync(dir) || readdirSync(dir).every((name) => HARMLESS.has(name));
}

/** The notice that carries the starter code's licence into a project whose own licence is its owner's choice. */
export function starterNotice(framework: Framework, license: string): string {
  return [
    `This project was created from the Loomwork ${FRAMEWORK_INFO[framework].name} starter (https://www.loomwork.link).`,
    'The starter code is MIT licensed: the notice below covers the code that came from it and must stay with',
    'copies of that code. Your own code and content are yours, under whatever licence you choose.',
    '',
    license.trim(),
    '',
  ].join('\n');
}

/**
 * The project's files: the starter's, made standalone, plus .env, .dockerignore, a standalone Dockerfile, a README
 * of its own (the starter's describes the Loomwork repository) and a notice with the starter's licence.
 */
export function buildFiles(
  template: Template,
  options: { dir: string; sample: Sample; demoEnv?: Record<string, string> | null; secret?: () => string }
): TemplateFile[] {
  const name = packageName(resolve(options.dir));
  const files = new Map<string, TemplateFile>();
  const text = (f: TemplateFile) => f.content.toString('utf8');
  const put = (path: string, content: string | Buffer, executable?: boolean) =>
    files.set(path, { path, content: typeof content === 'string' ? Buffer.from(content) : content, ...(executable ? { executable } : {}) });

  for (const f of template.files) {
    if (f.path === 'package.json') put(f.path, transformPackageJson(text(f), { name, versions: template.versions }));
    else if (f.path.endsWith('.csproj')) put(f.path, transformCsproj(text(f), template.versions));
    else if (f.path.endsWith('.slnx')) put(f.path, transformSlnx(text(f)));
    else if (f.path === 'railway.json') put(f.path, transformRailwayJson(text(f)));
    else if (f.path === '.gitignore') put(f.path, ensureGitignore(text(f)));
    else if (f.path === 'AGENTS.md') continue; // written below, once every other file is known
    else put(f.path, f.content, f.executable);
  }
  const agents = template.files.find((f) => f.path === 'AGENTS.md');
  if (agents) put('AGENTS.md', transformAgents(text(agents), { framework: template.framework, files: new Set(files.keys()) }));
  const pkg = files.get('package.json');
  const envExample = files.get('.env.example');
  put(
    'README.md',
    standaloneReadme({
      framework: template.framework,
      name,
      sample: options.sample,
      ...(pkg ? { scripts: (JSON.parse(text(pkg)) as { scripts?: Record<string, string> }).scripts ?? {} } : {}),
      ...(envExample ? { envExample: text(envExample) } : {}),
    })
  );
  if (template.starterLicense) put('NOTICE', starterNotice(template.framework, template.starterLicense));
  if (!files.has('.gitignore')) put('.gitignore', ensureGitignore(undefined));
  put('Dockerfile', DOCKERFILES[template.framework]);
  put('.dockerignore', DOCKERIGNORE[template.framework]);
  const example = files.get('.env.example');
  if (example) {
    put('.env', buildEnv(text(example), { sample: options.sample, ...(options.demoEnv ? { demo: options.demoEnv } : {}), ...(options.secret ? { secret: options.secret } : {}) }));
  }
  return [...files.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** .env.demo from the current folder or the checkout, when it was written for this sample set. */
export function findDemoEnv(sample: Sample, places: string[]): Record<string, string> | null {
  for (const place of places) {
    const file = join(place, '.env.demo');
    if (!existsSync(file)) continue;
    const env = parseEnv(readFileSync(file, 'utf8'));
    if (env.LOOMWORK_READ_TOKEN && (!env.LOOMWORK_SAMPLE_SET || env.LOOMWORK_SAMPLE_SET === sample)) return env;
  }
  return null;
}

export function scaffold(options: ScaffoldOptions): ScaffoldResult {
  const dir = resolve(options.dir);
  if (!isEmptyDir(dir) && !options.force) {
    throw new Error(`${dir} is not empty. Choose another folder or pass --force to write into it.`);
  }
  const template =
    options.template ??
    loadTemplate(options.framework, {
      ...(options.repoRoot ? { repoRoot: options.repoRoot } : {}),
      ...(options.templatesDir ? { templatesDir: options.templatesDir } : {}),
    });
  const demoEnv =
    options.demoEnv !== undefined
      ? options.demoEnv
      : findDemoEnv(options.sample, [options.cwd ?? process.cwd(), ...(template.repoRoot ? [template.repoRoot] : [])]);
  const files = buildFiles(template, {
    dir,
    sample: options.sample,
    ...(demoEnv ? { demoEnv } : {}),
    ...(options.secret ? { secret: options.secret } : {}),
  });
  for (const f of files) {
    const target = join(dir, ...f.path.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, f.content);
    if (f.path === '.env') chmodSync(target, 0o600);
    if (f.executable) chmodSync(target, 0o755);
  }
  return { dir, files: files.map((f) => f.path), template, keysFromDemo: !!demoEnv?.LOOMWORK_READ_TOKEN };
}

export type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun';

/** The package manager that ran us (npm_config_user_agent), defaulting to pnpm. */
export function detectPackageManager(userAgent = process.env.npm_config_user_agent ?? ''): PackageManager {
  const name = userAgent.split('/')[0];
  return name === 'npm' || name === 'yarn' || name === 'bun' || name === 'pnpm' ? name : 'pnpm';
}

/** What to do after scaffolding. */
export function nextSteps(options: {
  framework: Framework;
  sample: Sample;
  dir: string;
  relativeDir: string;
  keysFromDemo: boolean;
  pm?: PackageManager;
}): string {
  const pm = options.pm ?? 'pnpm';
  const run = (script: string) => (pm === 'npm' ? `npm run ${script}` : `${pm} ${script}`);
  const info = FRAMEWORK_INFO[options.framework];
  const cd = options.relativeDir && options.relativeDir !== '.' ? [`  cd ${options.relativeDir.includes(' ') ? `"${options.relativeDir}"` : options.relativeDir}`] : [];
  const note = renderNote(options.framework, options.sample);
  // .env is written for the demo stack; the root compose file serves the product on other ports
  const compose = [
    `LOOMWORK_API_URL=${COMPOSE_STACK.apiUrl}`,
    ...(info.mediaVar ? [`${info.mediaVar}=${COMPOSE_STACK.mediaOrigin}`] : []),
    ...(info.adminOrigin ? [`LOOMWORK_ADMIN_ORIGIN=${COMPOSE_STACK.adminUrl}`] : []),
  ];
  const lines = [
    `Created ${/^[AEIOU]/.test(info.name) ? 'an' : 'a'} ${info.name} site in ${options.dir}`,
    ...(note ? [note] : []),
    '',
    '1. Start Loomwork with the sample content (in a Loomwork checkout):',
    `     pnpm demo ${options.sample}        # API :3960, Admin UI :3961, keys in .env.demo`,
    '   or the whole product without samples:',
    `     docker compose up        # API :${new URL(COMPOSE_STACK.apiUrl).port}, Admin UI :${new URL(COMPOSE_STACK.adminUrl).port}`,
    '   .env is written for the first. For "docker compose up", set these in .env (and use keys from its Admin UI):',
    ...compose.map((line) => `     ${line}`),
  ];
  lines.push(
    options.keysFromDemo
      ? '   .env already has the demo stack\'s keys.'
      : '2. Put LOOMWORK_READ_TOKEN and LOOMWORK_PREVIEW_TOKEN into .env: copy them from .env.demo, or create keys in the\n   Admin UI (Settings → API Keys → Create key; a key is shown once, when it is created).'
  );
  const step = options.keysFromDemo ? 2 : 3;
  lines.push(`${step}. Run the site:`, ...cd);
  if (info.runtime === 'dotnet') {
    lines.push(`  dotnet run --project src/Loomwork.Starter -f net11.0 --urls http://localhost:${info.port}`);
  } else {
    lines.push(`  ${pm} install`, `  ${run('dev')}`);
  }
  lines.push(
    '',
    `Open http://localhost:${info.port}. Edit content in the Admin UI and watch the site change.`,
    'Deploy: see "Deploy" in README.md (railway.json builds the Dockerfile on Railway; it builds anywhere else too).',
    `Types for your content model: npx @loomwork-cms/cli codegen${info.runtime === 'dotnet' ? ' --lang csharp' : ''}`,
    'Documentation: https://www.loomwork.link/docs/'
  );
  return lines.join('\n');
}
