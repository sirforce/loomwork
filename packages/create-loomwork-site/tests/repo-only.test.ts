import { describe, it, expect } from 'vitest';
import { repoOnlyTests, withoutRepoOnlyTests } from '../src/repo-only.js';
import type { TemplateFile } from '../src/source.js';

const file = (path: string, content: string): TemplateFile => ({ path, content: Buffer.from(content) });

describe('tests that need the Loomwork repository are left out of a new project', () => {
  const files = [
    file('src/lib/theme.ts', "export const repoRoot = 'not a test, never dropped';"),
    file('tests/fixtures.ts', "const repoRoot = resolve(__dirname, '..', '..', '..'); execFileSync(node, [join(repoRoot, 'samples', 'tools', 'build-packs.mjs')]);"),
    file('tests/unit/theme-render.test.tsx', "import { pack } from '../fixtures';\nit('renders', () => {});"),
    file('tests/unit/helpers.ts', "export { pack } from '../fixtures.js';"),
    file('tests/unit/nav.test.ts', "import { pack } from './helpers';"),
    file('tests/unit/dockerfile.test.ts', "readFileSync(join(here, '..', '..', 'Dockerfile'))"),
    file('tests/unit/money.test.ts', "import { format } from '../../src/lib/money';\nit('formats', () => {});"),
    file('tests/unit/stub.ts', 'export const stub = 1;'),
    file('tests/Loomwork.Starter.Tests/SampleSets.cs', 'public sealed partial class SampleSet { static string RepoRoot() => ""; }'),
    file('tests/Loomwork.Starter.Tests/ThemeTests.cs', 'public class ThemeTests { void T() { var set = SampleSet.Load("relay"); } }'),
    file('tests/Loomwork.Starter.Tests/SafeHtmlTests.cs', 'public class SafeHtmlTests { }'),
    file('tests/Loomwork.Starter.Tests/NavTests.cs', 'public class NavTests { void T() => ThemeTests.Helper(); }'),
    file('tests/Loomwork.Starter.Tests/ThemeHelpers.cs', 'public class ThemeHelpersTests { void T() => NavTests.X(); }'),
  ];

  it('finds the tests that read the repository, and the ones that reach it through a helper', () => {
    expect([...repoOnlyTests(files)].sort()).toEqual([
      'tests/Loomwork.Starter.Tests/NavTests.cs',
      'tests/Loomwork.Starter.Tests/SampleSets.cs',
      'tests/Loomwork.Starter.Tests/ThemeHelpers.cs',
      'tests/Loomwork.Starter.Tests/ThemeTests.cs',
      'tests/fixtures.ts',
      'tests/unit/dockerfile.test.ts',
      'tests/unit/helpers.ts',
      'tests/unit/nav.test.ts',
      'tests/unit/theme-render.test.tsx',
    ]);
  });

  it('keeps self-contained tests and never drops source', () => {
    expect(withoutRepoOnlyTests(files).map((f) => f.path).sort()).toEqual([
      'src/lib/theme.ts',
      'tests/Loomwork.Starter.Tests/SafeHtmlTests.cs',
      'tests/unit/money.test.ts',
      'tests/unit/stub.ts',
    ]);
  });
});
