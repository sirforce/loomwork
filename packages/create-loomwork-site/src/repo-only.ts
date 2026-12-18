/**
 * Tests that only make sense inside the Loomwork repository are left out of a new project.
 *
 * A starter's test suite does two jobs there: it tests the starter's own code (which a project made from it
 * keeps), and it runs that code against every sample set in the repository, compares it with the other starters
 * and checks the repository's Dockerfile. The second kind reads files a new project does not have, so in a new
 * project it can only fail. A test file is repo-only when it reaches into the repository itself, or imports a
 * test helper that does. Only files under `tests/` are ever left out: never source.
 */
import { posix } from 'node:path';
import type { TemplateFile } from './source.js';

/** Signs that a test file reads the repository: its sample sets, its other starters, its Dockerfile. */
const REPO_MARKER =
  /samples\/tools|build-packs|samples\/dist|['"`]samples['"`]|\brepoRoot\b|\bREPO_ROOT\b|\bRepoRoot\b|\bSampleSet\b|\.\.\/\.\.\/(?:astro|nuxt|nextjs|sveltekit|aspnetcore)\b|Dockerfile/;

const isTest = (path: string) => path.startsWith('tests/') || path.includes('/tests/');
const text = (f: TemplateFile) => f.content.toString('utf8');
const RELATIVE_IMPORT = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.mjs', '.cjs', '/index.ts', '/index.js'];

/** The template path a relative import points at, if it is one of the files. */
function resolveImport(from: string, spec: string, paths: Set<string>): string | undefined {
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  // `./fixtures.js` in TypeScript source means fixtures.ts
  const stems = [base, base.replace(/\.(?:js|mjs|cjs)$/, '')];
  for (const stem of stems) for (const ext of EXTENSIONS) if (paths.has(stem + ext)) return stem + ext;
  return undefined;
}

/** The paths of the test files that need the repository, directly or through a helper they import. */
export function repoOnlyTests(files: TemplateFile[]): Set<string> {
  const tests = files.filter((f) => isTest(f.path) && /\.(?:[cm]?[jt]sx?|cs)$/.test(f.path));
  const paths = new Set(tests.map((f) => f.path));
  const out = new Set(tests.filter((f) => REPO_MARKER.test(text(f))).map((f) => f.path));
  // C# has no imports to follow: a file belongs with a dropped one when it uses a type that file declares
  const typesOf = (f: TemplateFile) => [...text(f).matchAll(/\b(?:class|record|struct|interface|enum)\s+([A-Z]\w*)/g)].map((m) => m[1]!);
  const csharp = tests.filter((f) => f.path.endsWith('.cs'));
  for (let changed = true; changed; ) {
    changed = false;
    const droppedTypes = new Set(csharp.filter((f) => out.has(f.path)).flatMap(typesOf));
    for (const f of csharp) {
      if (out.has(f.path)) continue;
      const body = text(f);
      if ([...droppedTypes].some((t) => new RegExp(`\\b${t}\\b`).test(body))) {
        out.add(f.path);
        changed = true;
      }
    }
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const f of tests) {
      if (out.has(f.path)) continue;
      for (const m of text(f).matchAll(RELATIVE_IMPORT)) {
        const target = resolveImport(f.path, m[1]!, paths);
        if (target && out.has(target)) {
          out.add(f.path);
          changed = true;
          break;
        }
      }
    }
  }
  return out;
}

/** The files a new project gets: everything but the tests that need the repository. */
export function withoutRepoOnlyTests(files: TemplateFile[]): TemplateFile[] {
  const drop = repoOnlyTests(files);
  return files.filter((f) => !drop.has(f.path));
}
