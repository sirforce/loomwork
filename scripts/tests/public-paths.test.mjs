import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * What the public repository holds is a list (scripts/public-include.txt), not "everything but". A new folder is
 * private until someone decides otherwise: this test fails until it is put on one of the two lists.
 */
const root = new URL('../..', import.meta.url).pathname;
const lines = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const included = lines('public-include.txt');
const privateOnly = lines('public-private.txt');
const excluded = lines('public-exclude.txt');
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
const top = [...new Set(tracked.map((f) => f.split('/')[0]))];
const under = (path, dir) => path === dir || path.startsWith(`${dir}/`);

test('every top-level path of the repository is on exactly one list', () => {
  const undecided = top.filter((t) => !included.includes(t) && !privateOnly.includes(t));
  assert.deepEqual(undecided, [], `Decide whether these are public: add each to scripts/public-include.txt or scripts/public-private.txt: ${undecided.join(', ')}`);
  assert.deepEqual(included.filter((i) => privateOnly.includes(i)), []);
});

test('a published path inside a private folder is named in full, and every listed path exists', () => {
  for (const path of included) {
    assert.ok(tracked.some((f) => under(f, path)), `nothing is tracked under ${path}`);
    const parent = path.split('/')[0];
    if (path !== parent) assert.ok(privateOnly.includes(parent), `${path}: ${parent} is public as a whole already`);
  }
  // (A private path is not there in the public repository, where this test runs too.)
});

test('every package of the workspace is published: an install from the lockfile needs each one', () => {
  const patterns = readFileSync(`${root}pnpm-workspace.yaml`, 'utf8').split('\n').map((l) => /^\s*-\s*'([^']+)'/.exec(l)?.[1]).filter(Boolean);
  const packages = tracked.filter((f) => f.endsWith('/package.json')).map((f) => f.slice(0, -'/package.json'.length)).filter((dir) => patterns.some((p) => (p.endsWith('/*') ? dir.startsWith(p.slice(0, -1)) && !dir.slice(p.length - 1).includes('/') : dir === p)));
  assert.ok(packages.length > 5);
  const isPublic = (dir) => included.some((i) => under(dir, i)) && !excluded.some((e) => under(dir, e.replace(/\/\*.*$/, '')) && !e.includes('*.'));
  assert.deepEqual(packages.filter((dir) => !isPublic(dir)), []);
});

test('nothing private is listed as public, by name', () => {
  for (const path of ['internal', 'portfolio', 'marketing', 'INTEGRATION_TESTING_PLAN.md']) {
    assert.ok(privateOnly.includes(path), path);
    assert.ok(!included.includes(path), path);
  }
  assert.ok(existsSync(new URL('../publish-public.sh', import.meta.url)));
  assert.match(readFileSync(new URL('../publish-public.sh', import.meta.url), 'utf8'), /public-include\.txt/);
});
