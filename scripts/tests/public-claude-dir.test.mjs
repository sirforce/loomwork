import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const script = new URL('../public-claude-dir.sh', import.meta.url).pathname;

function tree(t) {
  const root = mkdtempSync(join(tmpdir(), 'public-claude-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('only .claude/rules is published', (t) => {
  const root = tree(t);
  mkdirSync(join(root, '.claude/rules'), { recursive: true });
  mkdirSync(join(root, '.claude/skills/x'), { recursive: true });
  for (const f of ['settings.json', 'settings.local.json', '.hidden', 'rules/a.md', 'skills/x/SKILL.md']) {
    writeFileSync(join(root, '.claude', f), 'x');
  }
  execFileSync('bash', [script, root]);
  assert.ok(existsSync(join(root, '.claude/rules/a.md')));
  for (const f of ['settings.json', 'settings.local.json', '.hidden', 'skills']) {
    assert.ok(!existsSync(join(root, '.claude', f)), f);
  }
});

test('a tree without .claude is left alone', (t) => {
  execFileSync('bash', [script, tree(t)]);
});
