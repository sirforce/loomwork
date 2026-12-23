/**
 * What a generated project must be, checked over the real starters in starters/ (never a made-up fixture):
 * it runs on its own, its Dockerfile matches the starter's, its .env names what the starter reads, and its
 * README and AGENTS.md describe the project and not the Loomwork repository.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPOSE_STACK, DEMO_STACK, FRAMEWORKS, FRAMEWORK_INFO, SAMPLES, SAMPLE_INFO, renderNote, type Framework } from '../src/frameworks.js';
import { parseEnv } from '../src/env.js';
import { STARTER_REPO_URL } from '../src/docs.js';
import { buildFiles, nextSteps } from '../src/scaffold.js';
import { loadTemplate, repoVersions } from '../src/source.js';
import { USAGE } from '../src/args.js';

const repoRoot = resolve(__dirname, '..', '..', '..');
const NODE = FRAMEWORKS.filter((f) => f !== 'aspnetcore');
const secret = () => 'test-secret';

const projects = new Map<Framework, Map<string, string>>();
function project(framework: Framework): Map<string, string> {
  let files = projects.get(framework);
  if (!files) {
    const built = buildFiles(loadTemplate(framework, { repoRoot }), { dir: `/tmp/site-${framework}`, sample: 'harbor-table', demoEnv: null, secret });
    files = new Map(built.map((f) => [f.path, f.content.toString('utf8')]));
    projects.set(framework, files);
  }
  return files;
}
const starterFile = (framework: Framework, path: string) => readFileSync(join(repoRoot, 'starters', framework, path), 'utf8');
/** Every text file of a starter's own source (what it reads at run time), as one string. */
function starterSource(framework: Framework): string {
  return loadTemplate(framework, { repoRoot })
    .files.filter((f) => !/(^|\/)tests\//.test(f.path) && !/\.(md|example)$/.test(f.path) && f.path !== 'Dockerfile')
    .map((f) => f.content.toString('utf8'))
    .join('\n');
}

describe('scripts (1)', () => {
  it.each(NODE)('%s: fonts are copied before dev and build, and no step needs the workspace', (framework) => {
    const original = JSON.parse(starterFile(framework, 'package.json')).scripts as Record<string, string>;
    const scripts = JSON.parse(project(framework).get('package.json')!).scripts as Record<string, string>;
    // The premise: the starter itself copies its theme fonts before dev and build
    expect(original.predev).toContain('node scripts/fonts.mjs');
    expect(original.prebuild).toContain('node scripts/fonts.mjs');
    expect(scripts.predev).toMatch(/^node scripts\/fonts\.mjs/);
    expect(scripts.prebuild).toMatch(/^node scripts\/fonts\.mjs/);
    expect(project(framework).has('scripts/fonts.mjs')).toBe(true);
    for (const [name, command] of Object.entries(scripts)) {
      expect(command, name).not.toContain('--filter');
      expect(command, name).not.toMatch(/build:client|screenshots/);
      expect(command.trim(), name).not.toBe('');
      expect(command, name).not.toMatch(/^&&|&&\s*$/);
    }
  });
});

/** The stage that runs the site: its instructions, with the starter's monorepo paths made project paths. */
function runtimeStage(dockerfile: string, framework: Framework) {
  const joined = dockerfile.replace(/\\\n\s*/g, ' ');
  const stages = joined.split(/^(?=FROM )/m);
  const normalise = (line: string) =>
    line
      .replaceAll(`/repo/starters/${framework}/`, '/app/')
      .replaceAll(`starters/${framework}/`, '')
      .replace(/\s+/g, ' ')
      .trim();
  const lines = (stage: string) =>
    stage
      .split('\n')
      .map(normalise)
      .filter((l) => l && !l.startsWith('#'));
  const runtime = lines(stages[stages.length - 1]!);
  const build = lines(stages.slice(0, -1).join('\n'));
  const pick = (from: string[], re: RegExp) => from.filter((l) => re.test(l)).sort();
  const env: Record<string, string> = {};
  for (const line of pick(runtime, /^ENV /)) for (const m of line.slice(4).matchAll(/([A-Z_]+)=("[^"]*"|\S+)/g)) env[m[1]!] = m[2]!;
  return {
    env,
    process: pick(runtime, /^(USER|EXPOSE|CMD|ENTRYPOINT|WORKDIR) /),
    run: pick(runtime, /^RUN /),
    copiesFromContext: pick(runtime, /^COPY (?!--from)/),
    copiesFromBuild: pick(runtime, /^COPY --from/),
    order: runtime.map((l) => l.split(' ')[0]!),
    runtime,
    args: pick(build, /^ARG /),
  };
}

describe('Dockerfile (2)', () => {
  it.each(FRAMEWORKS)('%s: the stage that runs the site has the starter\'s settings, user and commands', (framework) => {
    const starter = runtimeStage(starterFile(framework, 'Dockerfile'), framework);
    const generated = runtimeStage(project(framework).get('Dockerfile')!, framework);
    expect(generated.env).toEqual(starter.env);
    expect(generated.process).toEqual(starter.process);
    expect(generated.run).toEqual(starter.run);
    expect(generated.copiesFromContext).toEqual(starter.copiesFromContext);
    // Build arguments a host passes (API address, prerendering, …) are the same ones
    expect(generated.args).toEqual(starter.args);
    // Nothing is written as root after the switch to the unprivileged user
    const user = generated.order.lastIndexOf('USER');
    expect(user).toBeGreaterThan(-1);
    expect(generated.order.slice(user + 1).filter((i) => i === 'RUN' || i === 'COPY')).toEqual([]);
    // Files it copies from the build context exist in the project
    for (const line of generated.copiesFromContext) expect(project(framework).has(line.split(' ')[1]!), line).toBe(true);
  });

  it('nextjs: copies public (the theme fonts) and makes the cache writable, as the starter does', () => {
    const starter = runtimeStage(starterFile('nextjs', 'Dockerfile'), 'nextjs');
    const generated = runtimeStage(project('nextjs').get('Dockerfile')!, 'nextjs');
    expect(generated.copiesFromBuild).toEqual(starter.copiesFromBuild);
    expect(generated.copiesFromBuild.join('\n')).toContain('/app/public ./public');
    expect(generated.run.join('\n')).toMatch(/mkdir -p \.next\/cache && chown -R node:node \.next/);
    expect(generated.env.KEEP_ALIVE_TIMEOUT).toBe('65000');
  });

  it.each(['astro', 'nuxt', 'sveltekit'] as const)('%s: loads the keep-alive script', (framework) => {
    const generated = runtimeStage(project(framework).get('Dockerfile')!, framework);
    expect(generated.env.NODE_OPTIONS).toBe('"--require=/app/keep-alive.cjs"');
    expect(generated.copiesFromContext).toContain('COPY scripts/keep-alive.cjs ./keep-alive.cjs');
  });
});

describe('.env (4, 5)', () => {
  it.each(FRAMEWORKS)('%s: sets only names the starter reads, and no made-up keys', (framework) => {
    const text = project(framework).get('.env')!;
    const env = parseEnv(text);
    const source = starterSource(framework);
    const example = starterFile(framework, '.env.example');
    // Every variable .env sets is one the starter's .env.example offers: nothing invented by the generator
    for (const name of Object.keys(env)) expect(example, name).toMatch(new RegExp(`^#?\\s*${name}=`, 'm'));
    expect(env).not.toHaveProperty('LOOMWORK_ADMIN_URL');
    expect(env).not.toHaveProperty('LOOMWORK_SAMPLE_SET');
    // No value that looks like a key but is not one (real keys: cms_read_ or cms_write_ + 32 hex)
    for (const [name, value] of Object.entries(env)) {
      if (/^cms_/.test(value)) expect(value, name).toMatch(/^cms_(read|write)_[0-9a-f]{32}$/);
      expect(value, name).not.toMatch(/x{6,}/i);
    }
    expect(env.LOOMWORK_READ_TOKEN).toBe('');
    expect(env.LOOMWORK_PREVIEW_TOKEN).toBe('');
    expect(text).toMatch(/# .*(\.env\.demo|Admin UI).*\nLOOMWORK_READ_TOKEN=\n/);
    expect(env.LOOMWORK_API_URL).toBe(DEMO_STACK.apiUrl);

    // The Admin UI's preview frames the site: the starters that read LOOMWORK_ADMIN_ORIGIN get the demo stack's
    const readsAdminOrigin = /LOOMWORK_ADMIN_ORIGIN/.test(source);
    expect(FRAMEWORK_INFO[framework].adminOrigin).toBe(readsAdminOrigin);
    expect(env.LOOMWORK_ADMIN_ORIGIN).toBe(readsAdminOrigin ? DEMO_STACK.adminUrl : undefined);

    // The media origin variable is the one this starter reads
    const mediaVar = FRAMEWORK_INFO[framework].mediaVar;
    for (const name of ['LOOMWORK_MEDIA_ORIGINS', 'LOOMWORK_MEDIA_ORIGIN'] as const) {
      const reads = new RegExp(`\\b${name}\\b`).test(source);
      expect(mediaVar === name, `${framework} reads ${name}`).toBe(reads);
      expect(env[name], name).toBe(reads ? DEMO_STACK.mediaOrigin : undefined);
    }
  });

  it('takes keys and addresses from a running demo stack', () => {
    const read = 'cms_read_' + 'a'.repeat(32);
    const write = 'cms_write_' + 'b'.repeat(32);
    const built = buildFiles(loadTemplate('nuxt', { repoRoot }), {
      dir: '/tmp/x',
      sample: 'relay',
      secret,
      demoEnv: { LOOMWORK_API_URL: 'http://localhost:3999', LOOMWORK_READ_TOKEN: read, LOOMWORK_PREVIEW_TOKEN: write, LOOMWORK_ADMIN_URL: 'http://localhost:3998', LOOMWORK_MEDIA_ORIGIN: 'http://localhost:10999' },
    });
    const env = parseEnv(built.find((f) => f.path === '.env')!.content.toString('utf8'));
    expect(env).toMatchObject({
      LOOMWORK_API_URL: 'http://localhost:3999',
      LOOMWORK_READ_TOKEN: read,
      LOOMWORK_PREVIEW_TOKEN: write,
      LOOMWORK_ADMIN_ORIGIN: 'http://localhost:3998',
      LOOMWORK_MEDIA_ORIGIN: 'http://localhost:10999',
    });
  });

  it('the demo stack script writes what the generator reads', () => {
    const script = readFileSync(join(repoRoot, 'scripts', 'demo-stack.sh'), 'utf8');
    for (const name of ['LOOMWORK_API_URL', 'LOOMWORK_READ_TOKEN', 'LOOMWORK_PREVIEW_TOKEN', 'LOOMWORK_SAMPLE_SET', 'LOOMWORK_ADMIN_ORIGIN', 'LOOMWORK_MEDIA_ORIGIN']) {
      expect(script, name).toMatch(new RegExp(`^${name}=`, 'm'));
    }
    expect(script).toContain(`API_PORT=\${DEMO_API_PORT:-${new URL(DEMO_STACK.apiUrl).port}}`);
    expect(script).toContain(`ADMIN_PORT=\${DEMO_ADMIN_PORT:-${new URL(DEMO_STACK.adminUrl).port}}`);
    expect(script).toContain(`AZURITE_BLOB_PORT=\${DEMO_AZURITE_PORT:-${new URL(DEMO_STACK.mediaOrigin).port}}`);
  });
});

describe('next steps (3)', () => {
  it.each(FRAMEWORKS)('%s: says what to change in .env for "docker compose up"', (framework) => {
    const info = FRAMEWORK_INFO[framework];
    const text = nextSteps({ framework, sample: 'relay', dir: '/x/site', relativeDir: 'site', keysFromDemo: false });
    expect(text).toContain('docker compose up');
    expect(text).toContain(`LOOMWORK_API_URL=${COMPOSE_STACK.apiUrl}`);
    if (info.mediaVar) expect(text).toContain(`${info.mediaVar}=${COMPOSE_STACK.mediaOrigin}`);
    else expect(text).not.toContain('LOOMWORK_MEDIA_ORIGIN');
    expect(text.includes(`LOOMWORK_ADMIN_ORIGIN=${COMPOSE_STACK.adminUrl}`)).toBe(info.adminOrigin);
    // …and they are the ports the root compose file publishes
    const compose = readFileSync(join(repoRoot, 'docker-compose.yml'), 'utf8');
    for (const url of Object.values(COMPOSE_STACK)) expect(compose).toContain(new URL(url).port);
  });
});

/** Markdown the project owner reads, without the blocks a framework's own tooling writes and re-adds. */
const ownText = (markdown: string) => markdown.replace(/<!-- BEGIN:([\w-]+) -->[\s\S]*?<!-- END:\1 -->/g, '');

describe('README.md and AGENTS.md (6)', () => {
  describe.each(FRAMEWORKS)('%s', (framework) => {
    const files = project(framework);
    const pkg = files.has('package.json') ? (JSON.parse(files.get('package.json')!) as { scripts: Record<string, string> }) : null;

    it.each(['README.md', 'AGENTS.md'])('%s describes the project on its own', (name) => {
      const text = ownText(files.get(name)!);
      expect(text).not.toContain('--filter');
      expect(text).not.toContain('../../');
      expect(text).not.toMatch(/repository root|repo root|monorepo|workspace:\*/i);
      expect(text.replaceAll(STARTER_REPO_URL, '')).not.toContain('starters/');
      // The sample-set tests are not part of a generated project
      for (const block of text.match(/```[\s\S]*?```/g) ?? []) expect(block).not.toMatch(/sample sets?|SampleSet/i);
      // Every script it names exists (pnpm install, and "pnpm demo" in a Loomwork checkout, are not scripts of the project)
      const named = [...text.matchAll(/\bpnpm (?:run )?([a-z][\w:-]*)/g)].map((m) => m[1]!).filter((s) => !['install', 'demo', 'create'].includes(s));
      if (pkg) for (const script of named) expect(Object.keys(pkg.scripts), `pnpm ${script} in ${name}`).toContain(script);
      else expect(named, name).toEqual([]);
      // Files it points at exist
      // Test files it points at are part of the project (the ones that read the Loomwork repository are not)
      for (const m of text.matchAll(/`(tests\/[\w./[\]-]+\.\w+)`/g)) expect(files.has(m[1]!), `${m[1]} named in ${name}`).toBe(true);
    });

    it('README.md is short, names the commands, the settings and where to read more', () => {
      const readme = files.get('README.md')!;
      expect(readme.split('\n').length).toBeLessThan(120);
      expect(readme).toContain('https://www.loomwork.link/docs/');
      expect(readme).toContain(`${STARTER_REPO_URL}/${framework}`);
      for (const name of ['LOOMWORK_API_URL', 'LOOMWORK_READ_TOKEN', 'LOOMWORK_PREVIEW_TOKEN', 'SITE_URL']) expect(readme).toContain(name);
      const info = FRAMEWORK_INFO[framework];
      if (info.mediaVar) expect(readme).toContain(info.mediaVar);
      expect(readme.includes('LOOMWORK_ADMIN_ORIGIN')).toBe(info.adminOrigin);
      expect(readme).toContain(info.runtime === 'dotnet' ? 'dotnet run --project src/Loomwork.Starter' : 'pnpm dev');
      // Where content is fetched: real files of the project
      expect(info.fetchedIn.length).toBeGreaterThan(0);
      for (const path of info.fetchedIn) {
        expect(readme).toContain(`\`${path}\``);
        expect(files.has(path), path).toBe(true);
      }
      expect(readme).toContain('docker build');
      expect(readme).not.toMatch(/Loomwork starter:/);
    });

    it('AGENTS.md keeps the starter\'s guidance', () => {
      const original = starterFile(framework, 'AGENTS.md');
      const agents = files.get('AGENTS.md')!;
      const headings = (t: string) => [...t.matchAll(/^## .+$/gm)].map((m) => m[0]);
      expect(headings(agents)).toEqual(headings(original));
      expect(agents.length).toBeGreaterThan(original.length * 0.8);
      expect(agents).toContain(`${STARTER_REPO_URL}/${framework}`);
      // Blocks a framework's own tooling maintains are left exactly as they were
      for (const m of original.matchAll(/<!-- BEGIN:([\w-]+) -->[\s\S]*?<!-- END:\1 -->/g)) expect(agents).toContain(m[0]);
      // No list item or sentence is left hanging
      expect(agents).not.toMatch(/^\s*(?:\d+\.|-)\s*$/m);
    });
  });
});

describe('sample sets (7)', () => {
  const sets = readdirSync(join(repoRoot, 'samples'))
    .filter((name) => existsSync(join(repoRoot, 'samples', name, 'content', 'pack.json')))
    .sort();

  it('every set in samples/ can be chosen, and nothing else', () => {
    expect(sets.length).toBeGreaterThanOrEqual(8);
    expect([...SAMPLES].sort()).toEqual(sets);
    expect(Object.keys(SAMPLE_INFO).sort()).toEqual(sets);
    for (const set of sets) expect(USAGE).toContain(set);
  });

  it('calls a set fictional exactly when its pack says so', () => {
    for (const set of sets) {
      const pack = JSON.parse(readFileSync(join(repoRoot, 'samples', set, 'content', 'pack.json'), 'utf8')) as { fictional?: boolean };
      expect(/fictional/.test(SAMPLE_INFO[set as keyof typeof SAMPLE_INFO]), set).toBe(pack.fictional !== false);
    }
  });

  it.each([
    ['packages/create-loomwork-site/README.md'],
    ['website/src/content/docs/cli.md'],
    ['scripts/demo-stack.sh'],
  ])('%s lists every set', (file) => {
    const text = readFileSync(join(repoRoot, file), 'utf8');
    for (const set of sets) expect(text, set).toContain(set);
  });

  it('notes when the framework renders the sample\'s special sections only generically', () => {
    for (const framework of ['nextjs', 'astro'] as const) {
      expect(renderNote(framework, 'volta')).toBeNull();
      expect(renderNote(framework, 'halcyon-hart')).toMatch(/Nuxt and SvelteKit/);
    }
    for (const framework of ['nuxt', 'sveltekit'] as const) {
      expect(renderNote(framework, 'halcyon-hart')).toBeNull();
      expect(renderNote(framework, 'volta')).toMatch(/Next\.js and Astro/);
    }
    expect(renderNote('aspnetcore', 'volta')).toMatch(/field by field/);
    expect(renderNote('aspnetcore', 'halcyon-hart')).toMatch(/field by field/);
    for (const framework of FRAMEWORKS) {
      expect(renderNote(framework, 'relay')).toBeNull();
      const note = renderNote(framework, 'volta');
      if (note) expect(note).not.toContain('\n');
    }
    const steps = nextSteps({ framework: 'sveltekit', sample: 'volta', dir: '/x/site', relativeDir: 'site', keysFromDemo: true });
    expect(steps).toContain(renderNote('sveltekit', 'volta')!);
    expect(nextSteps({ framework: 'astro', sample: 'volta', dir: '/x/site', relativeDir: 'site', keysFromDemo: true })).not.toMatch(/^Note:/m);
  });

  it.each(FRAMEWORKS)('%s: the note matches the renderers the starter has', (framework) => {
    const paths = loadTemplate(framework, { repoRoot }).files.map((f) => f.path).filter((p) => !/(^|\/)tests\//.test(p));
    const has = { motion: paths.some((p) => /(^|\/)motion-html\.ts$/.test(p)), showcase: paths.some((p) => /loomwork\/showcase\.ts$/.test(p)) };
    expect(FRAMEWORK_INFO[framework].renders.includes('motion')).toBe(has.motion);
    expect(FRAMEWORK_INFO[framework].renders.includes('showcase')).toBe(has.showcase);
  });
});

describe('versions (8)', () => {
  it('knows the published MIT packages only', () => {
    const versions = repoVersions(repoRoot);
    expect(Object.keys(versions).sort()).toEqual(['@loomwork-cms/cli', '@loomwork-cms/client', '@loomwork-cms/forms', '@loomwork-cms/mcp', 'Loomwork.Client', 'create-loomwork-site']);
    for (const name of Object.keys(versions)) expect(name).not.toMatch(/^@cms\//);
  });

  it('the bundled versions.json has no private package', () => {
    const file = join(repoRoot, 'packages', 'create-loomwork-site', 'templates', 'versions.json');
    if (!existsSync(file)) return; // templates/ is written by "pnpm build"
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')) as object).filter((n) => /^@cms\//.test(n))).toEqual([]);
  });
});

describe('package.json and licence (9)', () => {
  it.each(NODE)('%s: the new site is the owner\'s, not a Loomwork starter', (framework) => {
    const original = JSON.parse(starterFile(framework, 'package.json')) as Record<string, unknown>;
    const pkg = JSON.parse(project(framework).get('package.json')!) as Record<string, unknown>;
    expect(original.license).toBe('MIT');
    expect(pkg).not.toHaveProperty('license');
    expect(String(pkg.description)).not.toMatch(/starter/i);
    expect(String(pkg.description)).toMatch(/Loomwork/);
    expect(pkg.private).toBe(true);
  });

  it.each(FRAMEWORKS)('%s: the starter code\'s MIT licence travels with it as a notice', (framework) => {
    const notice = project(framework).get('NOTICE')!;
    expect(notice).toContain(readFileSync(join(repoRoot, 'starters', 'LICENSE'), 'utf8').trim());
    expect(notice).toMatch(/your own|yours/i);
    expect(project(framework).has('LICENSE')).toBe(false);
  });
});
