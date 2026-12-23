import { describe, expect, it } from 'vitest';
import {
  ensureGitignore,
  packageName,
  rewriteWorkspaceDeps,
  stripRepoScripts,
  transformCsproj,
  transformPackageJson,
  transformRailwayJson,
  transformSlnx,
} from '../src/transform.js';
import { buildEnv, parseEnv } from '../src/env.js';

const versions = { '@loomwork-cms/client': '0.1.0', '@loomwork-cms/forms': '0.2.3', 'Loomwork.Client': '0.1.0' };

describe('dependency rewriting', () => {
  it('replaces workspace ranges with the published version, keeping other ranges', () => {
    expect(rewriteWorkspaceDeps({ '@loomwork-cms/client': 'workspace:*', '@loomwork-cms/forms': 'workspace:^', next: '^16.5.2' }, versions)).toEqual({
      '@loomwork-cms/client': '^0.1.0',
      '@loomwork-cms/forms': '^0.2.3',
      next: '^16.5.2',
    });
  });

  it('fails loudly for a workspace package with no known version', () => {
    expect(() => rewriteWorkspaceDeps({ '@loomwork-cms/unknown': 'workspace:*' }, versions)).toThrow(/@loomwork-cms\/unknown/);
  });

  it('turns a starter\'s patched versions into overrides the new project\'s package manager applies', () => {
    // Inside the repository the root pins these; a project made from a starter has no such root
    const pkg = JSON.parse(
      transformPackageJson(
        JSON.stringify({ name: '@loomwork-cms/starter-nuxt', dependencies: { nuxt: '^4.0.0' }, loomwork: { overrides: { 'tar@<8.0.2': '^8.0.2', 'minimatch@>=7.0.0 <11.0.1': '^11.0.1' } } }),
        { name: 'my-site', versions }
      )
    );
    expect(pkg.pnpm.overrides).toEqual({ 'tar@<8.0.2': '^8.0.2', 'minimatch@>=7.0.0 <11.0.1': '^11.0.1' });
    // npm and Yarn take a plain name
    expect(pkg.overrides).toEqual({ tar: '^8.0.2', minimatch: '^11.0.1' });
    expect(pkg.resolutions).toEqual({ tar: '^8.0.2', minimatch: '^11.0.1' });
    expect(pkg).not.toHaveProperty('loomwork');
    // A starter with nothing to patch gets no such fields
    const plain = JSON.parse(transformPackageJson(JSON.stringify({ name: 'x', dependencies: {} }), { name: 'my-site', versions }));
    for (const key of ['overrides', 'pnpm', 'resolutions', 'loomwork']) expect(plain).not.toHaveProperty(key);
  });

  it('rewrites dependencies and devDependencies, renames the package and drops repo-only scripts', () => {
    const pkg = JSON.parse(
      transformPackageJson(
        JSON.stringify({
          name: '@loomwork-cms/starter-sveltekit',
          version: '0.1.0',
          private: true,
          scripts: {
            'build:client': 'pnpm --filter @loomwork-cms/client build',
            predev: 'pnpm run build:client',
            dev: 'vite dev --port 4201',
            prebuild: 'pnpm run build:client',
            build: 'vite build',
            pretest: 'pnpm run build:client',
            test: 'vitest run',
            screenshots: 'node scripts/screenshots.mjs',
          },
          dependencies: { '@loomwork-cms/client': 'workspace:*' },
          devDependencies: { '@loomwork-cms/forms': 'workspace:*', vite: '^8.4.4' },
        }),
        { name: 'my-site', versions }
      )
    );
    expect(pkg.name).toBe('my-site');
    expect(pkg.private).toBe(true);
    expect(pkg).not.toHaveProperty('license');
    expect(pkg.dependencies).toEqual({ '@loomwork-cms/client': '^0.1.0' });
    expect(pkg.devDependencies).toEqual({ '@loomwork-cms/forms': '^0.2.3', vite: '^8.4.4' });
    expect(pkg.scripts).toEqual({ dev: 'vite dev --port 4201', build: 'vite build', test: 'vitest run' });
  });

  it('drops pre-scripts that build the workspace client directly', () => {
    expect(stripRepoScripts({ predev: 'pnpm --filter @loomwork-cms/client build', dev: 'next dev' })).toEqual({ dev: 'next dev' });
  });

  it('drops only the workspace step of a pre-script that does more', () => {
    expect(
      stripRepoScripts({
        predev: 'pnpm --filter @loomwork-cms/client --filter @loomwork-cms/forms build && node scripts/fonts.mjs',
        dev: 'next dev',
        screenshots: 'node scripts/screenshots.mjs',
      })
    ).toEqual({ predev: 'node scripts/fonts.mjs', dev: 'next dev' });
  });

  it('turns the .NET ProjectReference into a NuGet PackageReference', () => {
    const csproj = `<ItemGroup>\n    <ProjectReference Include="..\\..\\..\\..\\packages\\dotnet\\src\\Loomwork.Client\\Loomwork.Client.csproj" />\n  </ItemGroup>`;
    expect(transformCsproj(csproj, versions)).toBe(`<ItemGroup>\n    <PackageReference Include="Loomwork.Client" Version="0.1.0" />\n  </ItemGroup>`);
    const other = '<ProjectReference Include="..\\..\\src\\Loomwork.Starter\\Loomwork.Starter.csproj" />';
    expect(transformCsproj(other, versions)).toBe(other);
  });

  it('removes solution entries outside the project', () => {
    const slnx = '<Solution>\n  <Project Path="src/A/A.csproj" />\n  <Project Path="../../packages/dotnet/src/Loomwork.Client/Loomwork.Client.csproj" />\n</Solution>';
    expect(transformSlnx(slnx)).toBe('<Solution>\n  <Project Path="src/A/A.csproj" />\n</Solution>');
  });

  it('points railway.json at the standalone Dockerfile', () => {
    const out = JSON.parse(
      transformRailwayJson(JSON.stringify({ build: { builder: 'DOCKERFILE', dockerfilePath: 'starters/astro/Dockerfile', watchPatterns: ['starters/astro/**'] }, deploy: { healthcheckPath: '/robots.txt' } }))
    );
    expect(out).toEqual({ build: { builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' }, deploy: { healthcheckPath: '/robots.txt' } });
  });
});

describe('names and ignores', () => {
  it('derives a valid npm name from the folder', () => {
    expect(packageName('/tmp/My Site!')).toBe('my-site');
    expect(packageName('./sites/coffee.shop/')).toBe('coffee.shop');
    expect(packageName('___')).toBe('loomwork-site');
  });

  it('keeps .env out of git', () => {
    expect(ensureGitignore('node_modules\n.env\n')).toBe('node_modules\n.env\n.env.local\n');
    expect(ensureGitignore(undefined)).toBe('.env\n.env.local\n');
  });
});

describe('.env', () => {
  const example = [
    '# API',
    'LOOMWORK_API_URL=http://localhost:3960',
    'LOOMWORK_READ_TOKEN=cms_read_xxxxxxxxxxxxxxxx',
    'LOOMWORK_PREVIEW_TOKEN=',
    'LOOMWORK_PREVIEW_SECRET=change-me-to-a-long-random-string',
    'LOOMWORK_WEBHOOK_SECRET=',
    'SITE_URL=http://localhost:4100',
    '# LOOMWORK_PAGE_TYPES=',
    '',
  ].join('\n');

  it('fills fresh secrets, leaves keys it does not have empty, and keeps comments', () => {
    let n = 0;
    const env = buildEnv(example, { sample: 'relay', secret: () => `secret${++n}` });
    const values = parseEnv(env);
    expect(values).toEqual({
      LOOMWORK_API_URL: 'http://localhost:3960',
      // Never a made-up key: a placeholder in the example becomes an empty value with a note on where to get one
      LOOMWORK_READ_TOKEN: '',
      LOOMWORK_PREVIEW_TOKEN: '',
      LOOMWORK_PREVIEW_SECRET: 'secret1',
      LOOMWORK_WEBHOOK_SECRET: 'secret2',
      SITE_URL: 'http://localhost:4100',
    });
    expect(env).not.toMatch(/x{8,}/);
    expect(env).toContain('# LOOMWORK_PAGE_TYPES=');
    expect(env).toContain('pnpm demo relay');
    expect(env.match(/# Empty until you add a key/g)).toHaveLength(2);
  });

  it('sets the Admin UI and media origins only where the example names them', () => {
    const withOrigins = [example, '# LOOMWORK_ADMIN_ORIGIN=http://localhost:3801', 'LOOMWORK_MEDIA_ORIGIN=', 'LOOMWORK_MEDIA_ORIGINS=https://media.example.com', ''].join('\n');
    const values = parseEnv(buildEnv(withOrigins, { sample: 'relay', secret: () => 's' }));
    expect(values.LOOMWORK_ADMIN_ORIGIN).toBe('http://localhost:3961');
    expect(values.LOOMWORK_MEDIA_ORIGIN).toBe('http://localhost:10160');
    // A value the example's author chose is kept
    expect(values.LOOMWORK_MEDIA_ORIGINS).toBe('https://media.example.com');
    const plain = parseEnv(buildEnv(example, { sample: 'relay', secret: () => 's' }));
    for (const name of ['LOOMWORK_ADMIN_ORIGIN', 'LOOMWORK_ADMIN_URL', 'LOOMWORK_SAMPLE_SET', 'LOOMWORK_MEDIA_ORIGIN']) expect(plain).not.toHaveProperty(name);
  });

  it('uses the demo stack keys when known', () => {
    const env = parseEnv(
      buildEnv(example, {
        sample: 'harbor-table',
        demo: { LOOMWORK_API_URL: 'http://localhost:3999', LOOMWORK_READ_TOKEN: 'cms_read_' + 'a'.repeat(32), LOOMWORK_PREVIEW_TOKEN: 'cms_write_' + 'b'.repeat(32) },
        secret: () => 's',
      })
    );
    expect(env.LOOMWORK_API_URL).toBe('http://localhost:3999');
    expect(env.LOOMWORK_READ_TOKEN).toBe('cms_read_' + 'a'.repeat(32));
    expect(env.LOOMWORK_PREVIEW_TOKEN).toBe('cms_write_' + 'b'.repeat(32));
  });
});

describe('stripRepoScripts with chained commands', () => {
  it('drops the repo-only step from an && chain and keeps the rest', async () => {
    const { stripRepoScripts } = await import('../src/transform');
    const out = stripRepoScripts({
      'build:client': 'pnpm --filter @loomwork-cms/client --filter @loomwork-cms/forms build',
      predev: 'pnpm run build:client && node scripts/fonts.mjs',
      dev: 'nuxt dev --port 4200',
      prebuild: 'pnpm run build:client && node scripts/fonts.mjs static/fonts',
      pretest: 'pnpm run build:client',
    });
    expect(out).toEqual({
      predev: 'node scripts/fonts.mjs',
      dev: 'nuxt dev --port 4200',
      prebuild: 'node scripts/fonts.mjs static/fonts',
    });
  });
});
