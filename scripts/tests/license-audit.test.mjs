import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditLicenses } from '../license-audit.mjs';

const pkg = (name, version = '1.0.0') => ({ name, versions: [version] });

test('permissive licenses pass', () => {
  const report = auditLicenses({ MIT: [pkg('a')], 'Apache-2.0': [pkg('b')], '(MIT OR CC0-1.0)': [pkg('c')] });
  assert.deepEqual(report.violations, []);
});

test('strong copyleft and source-available licenses fail', () => {
  const report = auditLicenses({ 'GPL-3.0': [pkg('gpl')], 'AGPL-3.0': [pkg('agpl')], 'SSPL-1.0': [pkg('sspl')], 'BUSL-1.1': [pkg('busl')] });
  assert.deepEqual(report.violations.map((v) => v.name).sort(), ['agpl', 'busl', 'gpl', 'sspl']);
});

test('reviewed exceptions pass only for the named package', () => {
  const exceptions = { lightningcss: { license: 'MPL-2.0', reason: 'build tool, unmodified' } };
  const ok = auditLicenses({ 'MPL-2.0': [pkg('lightningcss')] }, exceptions);
  assert.deepEqual(ok.violations, []);
  assert.equal(ok.exceptionsUsed.length, 1);

  const bad = auditLicenses({ 'MPL-2.0': [pkg('other')] }, exceptions);
  assert.deepEqual(bad.violations.map((v) => v.name), ['other']);
});

test('an OR expression passes when any option is allowed', () => {
  assert.deepEqual(auditLicenses({ '(MIT OR EUPL-1.1+)': [pkg('x')] }).violations, []);
});

test('unknown licenses fail unless reviewed', () => {
  assert.equal(auditLicenses({ Unknown: [pkg('mystery')] }).violations.length, 1);
});

test('an exception ending in * covers every platform build of a package', () => {
  const exceptions = { '@img/sharp-libvips-*': { license: 'LGPL-3.0-or-later', reason: 'platform binaries' } };
  const report = auditLicenses(
    { 'LGPL-3.0-or-later': [pkg('@img/sharp-libvips-linux-x64'), pkg('@img/sharp-libvips-darwin-arm64'), pkg('other-lgpl')] },
    exceptions
  );
  assert.deepEqual(report.violations.map((v) => v.name), ['other-lgpl']);
  assert.equal(report.exceptionsUsed.length, 2);
});

test('AND expressions pass only when every part is allowed', () => {
  assert.deepEqual(auditLicenses({ 'Apache-2.0 AND MIT': [pkg('posthog-js')] }).violations, []);
  assert.deepEqual(auditLicenses({ '(MIT AND BSD-3-Clause)': [pkg('a')] }).violations, []);
  assert.equal(auditLicenses({ 'MIT AND GPL-3.0': [pkg('b')] }).violations.length, 1);
  assert.deepEqual(auditLicenses({ '(MIT AND ISC) OR GPL-3.0': [pkg('c')] }).violations, []);
});
