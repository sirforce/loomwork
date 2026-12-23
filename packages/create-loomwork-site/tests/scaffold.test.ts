import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { FRAMEWORKS, type Framework } from '../src/frameworks.js';
import { buildFiles, detectPackageManager, findDemoEnv, isEmptyDir, nextSteps, scaffold } from '../src/scaffold.js';
import { EXCLUDED_DIRS, collectStarter, loadTemplate, serializeTemplate } from '../src/source.js';
import { main } from '../src/main.js';

const repoRoot = resolve(__dirname, '..', '..', '..');
const temp = mkdtempSync(join(tmpdir(), 'create-loomwork-site-'));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

/** Every file under a folder, as sorted POSIX paths. */
function tree(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

/** What a generated project must contain: the starter's tracked sources, minus repo-only files, plus the generated ones. */
function expectedTree(framework: Framework): string[] {
  const source = collectStarter(join(repoRoot, 'starters', framework)).map((f) => f.path);
  const generated = ['Dockerfile', '.dockerignore', '.env', '.gitignore', 'README.md', 'NOTICE'];
  return [...new Set([...source, ...generated])].sort();
}

const secret = () => 'test-secret';

describe.each(FRAMEWORKS)('%s', (framework) => {
  const dir = join(temp, `site-${framework}`);
  const result = scaffold({ framework, sample: 'harbor-table', dir, repoRoot, demoEnv: null, secret });
  const files = tree(dir);
  const read = (p: string) => readFileSync(join(dir, p), 'utf8');

  it('generates the starter file tree', () => {
    expect(files).toEqual(expectedTree(framework));
    expect(result.files).toEqual(files);
    for (const f of files) {
      for (const part of f.split('/').slice(0, -1)) expect(EXCLUDED_DIRS.has(part), f).toBe(false);
    }
    expect(files.some((f) => /(^|\/)(node_modules|screenshots|bin|obj)\//.test(f))).toBe(false);
    expect(files).not.toContain('Dockerfile.dockerignore');
    expect(files).not.toContain('scripts/screenshots.mjs');
    expect(files).toContain('README.md');
    expect(files).toContain('.env.example');
    expect(files).toContain('railway.json');
  });

  it('has no workspace links or monorepo paths left in its build files', () => {
    const buildFiles = files.filter((f) => /(^|\/)(package\.json|[^/]+\.csproj|[^/]+\.slnx|Dockerfile|railway\.json)$/.test(f));
    for (const f of buildFiles) {
      const text = read(f);
      expect(text, f).not.toContain('workspace:');
      expect(text, f).not.toMatch(/packages[\\/](client|dotnet)/);
      expect(text, f).not.toContain('starters/');
    }
    expect(JSON.parse(read('railway.json')).build.dockerfilePath).toBe('Dockerfile');
  });

  it('writes .env with secrets for the sample set\'s demo stack, and keeps it out of git', () => {
    const env = read('.env');
    expect(env).toContain('pnpm demo harbor-table');
    expect(env).toContain('LOOMWORK_PREVIEW_SECRET=test-secret');
    // Comments may mention that "change-me" placeholders are refused; values must not be placeholders.
    expect(env).not.toMatch(/^LOOMWORK_(?:PREVIEW|WEBHOOK)_SECRET=.*change-me/im);
    expect(read('.gitignore').split('\n')).toContain('.env');
    // Secrets must not be world-readable (L8).
    expect(statSync(join(dir, '.env')).mode & 0o777).toBe(0o600);
  });

  it('writes AGENTS.md when the starter has one', () => {
    expect(files.includes('AGENTS.md')).toBe(existsSync(join(repoRoot, 'starters', framework, 'AGENTS.md')));
  });

  it('writes a standalone Dockerfile', () => {
    expect(read('Dockerfile')).toMatchSnapshot();
  });
});

describe('Node starters', () => {
  it.each(FRAMEWORKS.filter((f) => f !== 'aspnetcore'))('%s: the image that runs the site has no package manager and current OS packages', (framework) => {
    const dockerfile = readFileSync(join(temp, `site-${framework}`, 'Dockerfile'), 'utf8');
    const runtime = dockerfile.slice(dockerfile.lastIndexOf('FROM '));
    expect(runtime).toContain('apk upgrade --no-cache');
    expect(runtime).toContain('rm -rf /usr/local/lib/node_modules/npm');
    // It still starts with plain node
    expect(runtime).toMatch(/CMD \["node"/);
  });

  it.each(FRAMEWORKS.filter((f) => f !== 'aspnetcore'))('%s depends on the published client and keeps dev/build scripts', (framework) => {
    const pkg = JSON.parse(readFileSync(join(temp, `site-${framework}`, 'package.json'), 'utf8'));
    expect(pkg.name).toBe(`site-${framework}`);
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(deps['@loomwork-cms/client']).toBe('^' + JSON.parse(readFileSync(join(repoRoot, 'packages/client/package.json'), 'utf8')).version);
    expect(pkg.scripts.dev).toBeTruthy();
    expect(pkg.scripts.build).toBeTruthy();
    expect(Object.values(pkg.scripts).join('\n')).not.toMatch(/--filter|build:client/);
  });

  it('ASP.NET Core references the NuGet client', () => {
    const csproj = readFileSync(join(temp, 'site-aspnetcore', 'src/Loomwork.Starter/Loomwork.Starter.csproj'), 'utf8');
    expect(csproj).toMatch(/<PackageReference Include="Loomwork.Client" Version="\d+\.\d+\.\d+" \/>/);
  });
});

describe('safety', () => {
  it('refuses to write into a non-empty folder without --force', () => {
    const dir = join(temp, 'busy');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'keep.txt'), 'mine');
    expect(() => scaffold({ framework: 'astro', sample: 'relay', dir, repoRoot, demoEnv: null })).toThrow(/not empty.*--force/);
    expect(readdirSync(dir)).toEqual(['keep.txt']);

    scaffold({ framework: 'astro', sample: 'relay', dir, repoRoot, demoEnv: null, force: true });
    expect(readFileSync(join(dir, 'keep.txt'), 'utf8')).toBe('mine');
    expect(existsSync(join(dir, 'package.json'))).toBe(true);
  });

  it('treats a folder with only .git as empty', () => {
    const dir = join(temp, 'gitonly');
    mkdirSync(join(dir, '.git'), { recursive: true });
    expect(isEmptyDir(dir)).toBe(true);
    expect(isEmptyDir(join(temp, 'does-not-exist'))).toBe(true);
  });
});

describe('templates', () => {
  it('bundled templates produce the same project as the repository starters', () => {
    const templatesDir = join(temp, 'templates');
    mkdirSync(templatesDir, { recursive: true });
    const fromRepo = loadTemplate('nuxt', { repoRoot });
    writeFileSync(join(templatesDir, 'nuxt.json'), serializeTemplate('nuxt', fromRepo.files));
    writeFileSync(join(templatesDir, 'versions.json'), JSON.stringify(fromRepo.versions));
    writeFileSync(join(templatesDir, 'LICENSE'), fromRepo.starterLicense!);
    const bundled = loadTemplate('nuxt', { templatesDir });
    expect(bundled.origin).toBe('bundled');
    const opts = { dir: 'x', sample: 'relay' as const, demoEnv: null, secret };
    const a = buildFiles(fromRepo, opts);
    const b = buildFiles(bundled, opts);
    expect(b.map((f) => f.path)).toEqual(a.map((f) => f.path));
    for (let i = 0; i < a.length; i++) expect(b[i]!.content.equals(a[i]!.content), a[i]!.path).toBe(true);
  });

  it('reads the demo stack keys from .env.demo for the same sample set only', () => {
    const dir = join(temp, 'demo');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.env.demo'), 'LOOMWORK_API_URL=http://localhost:3960\nLOOMWORK_READ_TOKEN=cms_read_abc\nLOOMWORK_SAMPLE_SET=relay\n');
    expect(findDemoEnv('relay', [dir])?.LOOMWORK_READ_TOKEN).toBe('cms_read_abc');
    expect(findDemoEnv('harbor-table', [dir])).toBeNull();
  });
});

describe('main', () => {
  const io = (cwd: string) => {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { stdout: (t: string) => out.push(t), stderr: (t: string) => err.push(t), ask: null, cwd } };
  };

  it('scaffolds from flags and prints the next steps', async () => {
    const t = io(temp);
    const code = await main(['cli-site', '--framework', 'sveltekit', '--sample', 'wayfarer-journal', '--yes'], t.io);
    expect(t.err).toEqual([]);
    expect(code).toBe(0);
    expect(existsSync(join(temp, 'cli-site', 'svelte.config.js')) || existsSync(join(temp, 'cli-site', 'vite.config.ts'))).toBe(true);
    const text = t.out.join('\n');
    expect(text).toContain('cd cli-site');
    expect(text).toContain('pnpm demo wayfarer-journal');
    expect(text).toContain('http://localhost:4201');
  });

  it('exits 2 with usage on bad flags and 1 on a non-empty folder', async () => {
    const t = io(temp);
    expect(await main(['--framework', 'rails'], t.io)).toBe(2);
    expect(t.err.join('\n')).toContain('Usage: create-loomwork-site');
    const t2 = io(temp);
    expect(await main(['cli-site', '--yes'], t2.io)).toBe(1);
    expect(t2.err.join('\n')).toContain('not empty');
  });

  it('prints help', async () => {
    const t = io(temp);
    expect(await main(['--help'], t.io)).toBe(0);
    expect(t.out.join('')).toContain('--framework');
  });
});

describe('next steps', () => {
  it('uses dotnet for ASP.NET Core and the invoking package manager otherwise', () => {
    const dotnet = nextSteps({ framework: 'aspnetcore', sample: 'relay', dir: '/x/site', relativeDir: 'site', keysFromDemo: true });
    expect(dotnet).toContain('dotnet run --project src/Loomwork.Starter');
    expect(dotnet).toContain('.env already has');
    const npm = nextSteps({ framework: 'nextjs', sample: 'relay', dir: '/x/my site', relativeDir: 'my site', keysFromDemo: false, pm: 'npm' });
    expect(npm).toContain('cd "my site"');
    expect(npm).toContain('npm run dev');
    expect(npm).toContain('Put LOOMWORK_READ_TOKEN and LOOMWORK_PREVIEW_TOKEN into .env');
    expect(npm).toContain('a key is shown once');
    expect(detectPackageManager('npm/10.8.2 node/v22.0.0')).toBe('npm');
    expect(detectPackageManager('')).toBe('pnpm');
  });
});
