/**
 * The README.md and AGENTS.md of a new project. A starter's own files describe it inside the Loomwork repository
 * (workspace filters, builds from the repository root, tests over the repository's sample sets): a new project
 * gets a short README of its own, and the starter's AGENTS.md with those parts removed or rewritten.
 */
import { DEMO_STACK, FRAMEWORK_INFO, type Framework, type Sample } from './frameworks.js';

/** Where the starters live in the public repository (their full READMEs). */
export const STARTER_REPO_URL = 'https://github.com/sirforce/loomwork/tree/main/starters';
const DOCS_URL = 'https://www.loomwork.link/docs/';

/** What each script of a starter does, for the ones a new project keeps. */
const SCRIPT_NOTES: Record<string, string> = {
  dev: 'the development server',
  build: 'a production build',
  start: 'run the production build',
  preview: 'serve the production build locally',
  test: 'unit tests (no API needed)',
  'test:smoke': 'checks against a running build',
  typecheck: 'type checking',
  check: 'type and template checking',
};

const ENV_NOTES: [name: string, note: string][] = [
  ['LOOMWORK_API_URL', "the API's address (one environment)"],
  ['LOOMWORK_READ_TOKEN', 'a read key: published content. Admin UI → Settings → API Keys'],
  ['LOOMWORK_PREVIEW_TOKEN', 'a write key, used on the server only to show drafts in preview; leave empty to turn preview off'],
  ['LOOMWORK_PREVIEW_SECRET', 'the secret preview links carry (generated for you)'],
  ['LOOMWORK_WEBHOOK_SECRET', 'the secret of the Loomwork webhook that calls `/api/revalidate` (generated for you)'],
  ['SITE_URL', "this site's public URL"],
  ['LOOMWORK_MEDIA_ORIGINS', 'where media is served from (comma-separated origins)'],
  ['LOOMWORK_MEDIA_ORIGIN', 'where media is served from'],
  ['LOOMWORK_ADMIN_ORIGIN', "the Admin UI's origin, so its preview can show this site in a frame"],
];

export interface ReadmeOptions {
  framework: Framework;
  /** The project's name (its folder). */
  name: string;
  sample: Sample;
  /** Scripts of the generated package.json (none for .NET). */
  scripts?: Record<string, string>;
  /** The starter's .env.example: only variables it names are listed. */
  envExample?: string;
}

/** A short README for the new project: what it is, its commands, its settings, where content comes from. */
export function standaloneReadme(options: ReadmeOptions): string {
  const info = FRAMEWORK_INFO[options.framework];
  const full = `${STARTER_REPO_URL}/${options.framework}`;
  const scripts = options.scripts ?? {};
  const commands =
    info.runtime === 'dotnet'
      ? [
          `dotnet run --project src/Loomwork.Starter -f net11.0 --urls http://localhost:${info.port}   # or -f net8.0`,
          'dotnet test Loomwork.Starter.slnx',
          'dotnet build Loomwork.Starter.slnx',
        ]
      : [
          'pnpm install',
          ...Object.keys(SCRIPT_NOTES)
            .filter((s) => s in scripts)
            .map((s) => `${`pnpm ${s}`.padEnd(16)} # ${SCRIPT_NOTES[s]}${s === 'dev' ? `: http://localhost:${info.port}` : ''}`),
        ];
  const named = (name: string) => !options.envExample || new RegExp(`^#?\\s*${name}=`, 'm').test(options.envExample);
  const env = ENV_NOTES.filter(([name]) => named(name) && (!name.startsWith('LOOMWORK_MEDIA') || name === info.mediaVar) && (name !== 'LOOMWORK_ADMIN_ORIGIN' || info.adminOrigin));
  const fetched = info.fetchedIn.map((f) => `\`${f}\``).join(' and ');
  return `# ${options.name}

A ${info.name} website on [Loomwork](https://www.loomwork.link), the open-source headless CMS. It was created with
\`create-loomwork-site\` from the Loomwork ${info.name} starter and is yours to change. It reads the content model
from the API (page types, collections and their URLs) and renders any type it has no dedicated layout for field by
field, so it shows whatever content its Loomwork environment has.

## Run it

\`\`\`bash
${commands.join('\n')}
\`\`\`

The site needs a Loomwork API to read from. \`.env\` is set up for the local demo stack with the
\`${options.sample}\` sample content: in a checkout of the Loomwork repository, \`pnpm demo ${options.sample}\` starts
the API (${DEMO_STACK.apiUrl}) and the Admin UI (${DEMO_STACK.adminUrl}) and writes the API keys to \`.env.demo\`.
${info.runtime === 'node' ? 'npm, Yarn and Bun work as well as pnpm.' : 'It needs the .NET SDK (8 or 11); there is no Node build step.'}

## Settings

Set these in \`.env\` for local work and as environment variables in production. \`.env.example\` lists every
setting with a comment (analytics, forms, demo notices and more).

| Variable | |
|---|---|
${env.map(([name, note]) => `| \`${name}\` | ${note[0]!.toUpperCase()}${note.slice(1)} |`).join('\n')}

API keys belong to one environment of one tenant. Keep the write key on the server: it is never sent to the browser.

## Where content is fetched

${wrap(`${fetched} ${info.fetchedIn.length > 1 ? 'are' : 'is'} where the site calls the Loomwork API${info.runtime === 'dotnet' ? ' (with the `Loomwork.Client` NuGet package)' : ' (with `@loomwork-cms/client`)'}. \`AGENTS.md\` explains how a URL becomes a page and how to add a page type with its own layout; it is written for coding agents and reads well for people too.`, '', '').join('\n')}
${info.runtime === 'node' ? '\nTypes for your content model: `npx @loomwork-cms/cli codegen`.\n' : '\nTypes for your content model: `npx @loomwork-cms/cli codegen --lang csharp`.\n'}
## Deploy

\`\`\`bash
docker build -t ${options.name} .
docker run -p ${info.runtime === 'dotnet' ? '8080:8080' : options.framework === 'nextjs' || options.framework === 'astro' ? `${info.port}:${info.port}` : `${info.port}:3000`} --env-file .env ${options.name}
\`\`\`

\`railway.json\` builds the same \`Dockerfile\` on Railway; any host that runs a container works. Other hosts and
static builds are in the starter's README.

## Read more

- Loomwork documentation: ${DOCS_URL}
- The ${info.name} starter's full README (forms, analytics, commerce, themes, preview, revalidation, tests, deployment):
  ${full}
- The starter code is MIT licensed (see \`NOTICE\`); your site and its content are your own.
`;
}

/** Signs that a sentence is about the Loomwork repository and not about a project made from a starter. */
const REPO_ONLY = /--filter|\.\.\/\.\.\/|repositor(?:y|ies) root|repo root|monorepo|workspace:|starters\/|pnpm starter:/i;
/** Blocks a framework's own tooling writes and re-adds (`next dev` and its agent rules): never touched. */
const TOOL_BLOCK = /<!-- BEGIN:([\w-]+) -->[\s\S]*?<!-- END:\1 -->/g;
const WIDTH = 110;

/** Split prose into sentences, never inside `code`. */
function sentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  let inCode = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '`') inCode = !inCode;
    if (inCode || c !== '.' || text[i + 1] !== ' ') continue;
    if (/\b(?:e\.g|i\.e|etc|vs)$/.test(text.slice(0, i))) continue;
    if (!/^[A-Z`"'([*]/.test(text.slice(i + 2))) continue;
    out.push(text.slice(start, i + 1));
    start = i + 2;
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

function wrap(text: string, first: string, rest: string): string[] {
  const lines: string[] = [];
  let line = first;
  let empty = true;
  // Keep `code spans` whole
  for (const word of text.match(/`[^`]*`[^\s]*|\S+/g) ?? []) {
    if (!empty && line.length + 1 + word.length > WIDTH) {
      lines.push(line);
      line = rest;
      empty = true;
    }
    line += (empty ? '' : ' ') + word;
    empty = false;
  }
  lines.push(line);
  return lines;
}

export interface AgentsOptions {
  framework: Framework;
  /** Paths of the files the new project has (to drop pointers to tests it does not get). */
  files?: ReadonlySet<string>;
}

/**
 * A starter's AGENTS.md for a project on its own: the guidance stays, sentences about working inside the
 * Loomwork repository go, and commands and the Dockerfile are described as they are in the project.
 */
export function transformAgents(source: string, options: AgentsOptions): string {
  const info = FRAMEWORK_INFO[options.framework];
  const missing = (path: string) => !!options.files && !options.files.has(path);
  /** About the Loomwork repository, or pointing at a test this project does not have. */
  const stale = (prose: string) => REPO_ONLY.test(prose.replaceAll(STARTER_REPO_URL, '')) || [...prose.matchAll(/`(tests\/[\w./[\]-]+\.\w+)`/g)].some((m) => missing(m[1]!));
  const kept: string[] = [];
  let text = source.replace(/\r\n/g, '\n').replace(TOOL_BLOCK, (block) => `\u0000${kept.push(block) - 1}\u0000`);

  // Rewrites of things that are true in a different way outside the repository
  text = text
    .replace(/\s*\(predev builds [^)]*\)/g, '')
    .replace(/`Dockerfile` builds from the repository root\s+\(`docker build -f starters\/\w+\/Dockerfile \.`\)/g, '`Dockerfile` builds from the project folder (`docker build -t my-site .`)')
    .replace(/Inside the monorepo, `src\/lib\/loomwork\/` must stay identical[\s\S]*?In your own copy you can change it\s+freely\./g, '`src/lib/loomwork/` is the framework-neutral core; it is yours to change.')
    .replace(/`starters\/(\w+)\/([^`]+)`/g, (whole, fw: string, path: string) => (fw in FRAMEWORK_INFO ? `the ${FRAMEWORK_INFO[fw as Framework].name} starter's \`${path}\`` : whole))
    .replace(/,?\s+as\s+`(tests\/[^`]+)`\s+does/g, (whole, path: string) => (missing(path) ? '' : whole))
    // A step that says "test it in <a test this project does not have>": a new file, and where the example is
    .replace(/^(\s*(?:\d+\.|[-*])\s+)Test it in `(tests\/[^`]+\.\w+)`:([\s\S]*?)(?=\n\s*\n|\n\s*(?:\d+\.|[-*])\s|(?![\s\S]))/gm, (whole, bullet: string, path: string, body: string) => {
      if (!missing(path)) return whole;
      const dir = path.slice(0, path.lastIndexOf('/') + 1);
      const file = path.slice(dir.length);
      const prose = `Test it in a new file in \`${dir}\`:${body.replace(/\s+/g, ' ')} The starter's own \`${file}\`, which this follows, reads the Loomwork repository's sample sets and is not part of this project: ${STARTER_REPO_URL}/${options.framework}/${path}`;
      return wrap(prose, bullet, ' '.repeat(bullet.length)).join('\n');
    });

  const out: string[] = [];
  const lines = text.split('\n');
  let inFence = false;
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(line);
      i++;
      continue;
    }
    if (inFence) {
      out.push(commandLine(line));
      i++;
      continue;
    }
    if (line.trim() === '' || /^#|^\u0000|^\s*\|/.test(line)) {
      out.push(line);
      i++;
      continue;
    }
    // A block of prose: a paragraph or one list item, with its continuation lines
    const item = /^(\s*)(\d+\.|[-*])\s+/.exec(line);
    const block = [line];
    i++;
    while (i < lines.length) {
      const next = lines[i]!;
      if (next.trim() === '' || /^\s*```/.test(next) || /^#|^\u0000/.test(next) || /^\s*(?:\d+\.|[-*])\s+/.test(next)) break;
      block.push(next);
      i++;
    }
    if (!stale(block.join('\n'))) {
      out.push(...block);
      continue;
    }
    const first = item ? item[0] : (/^\s*/.exec(line)?.[0] ?? '');
    const rest = ' '.repeat(first.length);
    const prose = block.map((l, n) => (n === 0 ? l.slice(first.length) : l.trim())).join(' ');
    const remaining = sentences(prose).filter((s) => !stale(s));
    if (remaining.length) out.push(...wrap(remaining.join(' '), first, rest));
    else if (out[out.length - 1]?.trim() === '' && lines[i]?.trim() === '') i++; // the paragraph went: one blank line is enough
  }

  text = out.join('\n');
  // Where "the README's … section" lives now, before the first section
  const note = wrap(
    `This project was created with \`create-loomwork-site\` from the Loomwork ${info.name} starter. Sections of "the README" named below (forms, analytics, commerce and others) are in the starter's full README (${STARTER_REPO_URL}/${options.framework}). The starter's tests that read the Loomwork repository's sample sets are not part of this project; the tests of its own code are.`,
    '',
    ''
  ).join('\n');
  const firstSection = text.search(/^## /m);
  text = firstSection === -1 ? `${text.trimEnd()}\n\n${note}\n` : `${text.slice(0, firstSection)}${note}\n\n${text.slice(firstSection)}`;
  return text.replace(/\u0000(\d+)\u0000/g, (_, n: string) => kept[Number(n)]!);
}

/** A line of a command block: comments about the repository's sample-set tests describe the project's own tests. */
function commandLine(line: string): string {
  const m = /^(.*?\S)(\s+#\s*)(.*)$/.exec(line);
  if (!m) return line;
  const [, command, gap, comment] = m as unknown as [string, string, string, string];
  if (!REPO_ONLY.test(comment) && !/sample sets?/i.test(comment)) return line;
  if (/^\s*pnpm (?:run )?test\s*$/.test(command)) return `${command}${gap}vitest: the tests of the site's own code, no API needed`;
  if (/^\s*dotnet test\b/.test(command)) return `${command}${gap}the tests of the site's own code; smoke tests skip without an API`;
  return command;
}
