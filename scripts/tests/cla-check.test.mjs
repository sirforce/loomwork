import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCla, signedInBody } from '../cla-check.mjs';

const LINE = (user) => `I have read the Loomwork Contributor License Agreement (CLA.md) and I agree to it. (@${user})`;
const config = { maintainers: ['sirforce'], signatures: [{ login: 'alice', pr: 12 }] };

test('finds the sign-off line for a user, case-insensitive, among other text', () => {
  const body = `Fixes a typo.\n\n${LINE('Bob')}\n`;
  assert.deepEqual(signedInBody(body), ['bob']);
});

test('the sign-off line from the CLA template does not count as a signature', () => {
  assert.deepEqual(signedInBody(LINE('your-username')), []);
});

test('tolerates extra spaces and a missing full stop', () => {
  const body = 'I have read the Loomwork  Contributor License Agreement (CLA.md) and I agree to it (@carol)';
  assert.deepEqual(signedInBody(body), ['carol']);
});

test('maintainers and bots pass without signing', () => {
  const r = checkCla({ authors: ['sirforce', 'dependabot[bot]'], body: '', config });
  assert.equal(r.ok, true);
});

test('a contributor in the signatures file passes', () => {
  assert.equal(checkCla({ authors: ['Alice'], body: '', config }).ok, true);
});

test('a new contributor passes by signing in the pull request description', () => {
  const r = checkCla({ authors: ['bob'], body: LINE('bob'), config });
  assert.equal(r.ok, true);
  assert.deepEqual(r.newlySigned, ['bob']);
});

test('fails for a contributor who has not signed, and names them', () => {
  const r = checkCla({ authors: ['bob', 'alice'], body: '', config });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ['bob']);
});

test("one person cannot sign for another", () => {
  const r = checkCla({ authors: ['bob'], body: LINE('mallory'), config });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ['bob']);
});

test('commits not linked to a GitHub account fail', () => {
  const r = checkCla({ authors: ['alice', null], body: '', config });
  assert.equal(r.ok, false);
  assert.equal(r.unlinked, 1);
});
