import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { isFixtureApiKey, scanText, scanTree, formatFindings, main } from '../publish-scan.mjs';

test('fixture API keys (repeating / sequential) are allowed; others are not', () => {
  assert.equal(isFixtureApiKey('a'.repeat(32)), true);
  assert.equal(isFixtureApiKey('0123456789abcdef0123456789abcdef'), true);
  assert.equal(isFixtureApiKey('abcdef12abcdef12abcdef12abcdef12'), true); // 8-char block repeated
  assert.equal(isFixtureApiKey('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), true);
  assert.equal(isFixtureApiKey('12345678901234567890123456789012'), true);
  assert.equal(isFixtureApiKey('1234567890abcdef1234567890abcdef'), true);
  assert.equal(isFixtureApiKey('fedcba9876543210fedcba9876543210'), true);
  assert.equal(isFixtureApiKey('deadbeefcafebabe0123456789abcdef'), false);
  assert.equal(isFixtureApiKey('f1e2d3c4b5a697880123456789abcdef'), false);
});

test('scanText finds private keys, live Stripe keys, env files and non-fixture CMS keys', () => {
  assert.deepEqual(
    scanText('a.ts', '-----BEGIN RSA PRIVATE KEY-----\nMIIE').map((f) => f.id),
    ['private-key']
  );
  assert.equal(scanText('ui.ts', "placeholder: '-----BEGIN PRIVATE KEY-----'").length, 0);
  assert.equal(scanText('x.ts', 'sk_' + 'live_51ABCDEFghijklmnopqrstuv').some((f) => f.id === 'stripe-live'), true);
  assert.equal(scanText('t.ts', 'sk_live_abcdefgh123').length, 0);
  assert.equal(scanText('.env', 'FOO=1').some((f) => f.id === 'env-file'), true);
  assert.equal(scanText('.env.example', 'FOO=1').length, 0);
  assert.equal(scanText('.env.local', 'FOO=1').some((f) => f.id === 'env-file'), true);
  assert.equal(scanText('bad.env', 'FOO=1').some((f) => f.id === 'env-file'), true);
  // Source files named env are code, not dotenv files
  for (const name of ['env.ts', 'env.d.ts', 'env.test.ts', 'env.mjs']) assert.equal(scanText(name, 'export {}').length, 0, name);
  assert.equal(scanText('t.ts', 'cms_read_' + 'a'.repeat(32)).length, 0);
  assert.equal(
    scanText('t.ts', 'Authorization: Bearer cms_' + 'write_deadbeefcafebabe0123456789abcdef').some((f) => f.id === 'api-key'),
    true
  );
});

test('scanTree walks a directory and formatFindings lists every hit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'publish-scan-'));
  try {
    mkdirSync(join(dir, 'nested'));
    writeFileSync(join(dir, 'ok.ts'), `const k = 'cms_read_${'0'.repeat(32)}';\n`);
    writeFileSync(join(dir, 'nested', 'bad.env'), 'SECRET=1\n');
    writeFileSync(join(dir, 'nested', 'key.ts'), 'const x = "cms_' + 'write_deadbeefcafebabe0123456789abcdef";\n');
    const findings = scanTree(dir);
    assert.equal(findings.some((f) => f.id === 'env-file' && f.path.includes('bad.env')), true);
    assert.equal(findings.some((f) => f.id === 'api-key'), true);
    assert.equal(findings.some((f) => f.path.endsWith('ok.ts')), false);
    const text = formatFindings(findings);
    assert.match(text, /refused/);
    assert.match(text, /bad\.env/);
    assert.match(formatFindings([]), /clean/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('main exits 1 when the tree has secrets and 0 when clean', () => {
  const dirty = mkdtempSync(join(tmpdir(), 'publish-scan-'));
  const clean = mkdtempSync(join(tmpdir(), 'publish-scan-'));
  try {
    writeFileSync(join(dirty, 'x.pem'), '-----BEGIN PRIVATE KEY-----\nxx\n');
    writeFileSync(join(clean, 'readme.md'), '# hi\n');
    const out = [];
    let code;
    main([dirty], { write: (s) => out.push(s), exit: (c) => { code = c; } });
    assert.equal(code, 1);
    assert.match(out.join(''), /private-key/);
    out.length = 0;
    main([clean], { write: (s) => out.push(s), exit: (c) => { code = c; } });
    assert.equal(code, 0);
    assert.match(out.join(''), /clean/);
  } finally {
    rmSync(dirty, { recursive: true, force: true });
    rmSync(clean, { recursive: true, force: true });
  }
});
