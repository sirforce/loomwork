import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standalonePackage } from '../audit-starters.mjs';

test('a starter is audited as a person gets it: no workspace links, its own patched versions applied', () => {
  const pkg = {
    name: '@loomwork-cms/starter-nuxt',
    scripts: { build: 'nuxt build' },
    dependencies: { nuxt: '^4.0.0', '@loomwork-cms/client': 'workspace:*' },
    devDependencies: { vitest: '^3.0.0', '@loomwork-cms/forms': 'workspace:^1.0.0' },
    loomwork: { overrides: { 'tar@<8.0.2': '^8.0.2' } },
  };
  const out = standalonePackage(pkg);
  assert.deepEqual(out.dependencies, { nuxt: '^4.0.0' });
  assert.deepEqual(out.devDependencies, { vitest: '^3.0.0' });
  assert.deepEqual(out.pnpm, { overrides: { 'tar@<8.0.2': '^8.0.2' } });
  assert.equal(out.loomwork, undefined);
  // The starter's own file is not changed
  assert.equal(pkg.dependencies['@loomwork-cms/client'], 'workspace:*');
});

test('a starter with nothing to patch gets no overrides', () => {
  assert.equal(standalonePackage({ dependencies: { next: '^16.0.0' } }).pnpm, undefined);
});
