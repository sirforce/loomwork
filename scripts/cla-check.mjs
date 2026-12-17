#!/usr/bin/env node
/**
 * Contributor License Agreement check for pull requests (see CLA.md).
 *
 * Every GitHub account that authored a commit in the pull request must have
 * agreed to the CLA, by one of:
 *   - being a maintainer or a bot (login ending in "[bot]");
 *   - being listed in .github/cla-signatures.json (maintainers add people there
 *     after merging their first pull request);
 *   - adding the sign-off line from CLA.md, with their own @username, to the
 *     pull request description.
 *
 * Usage in CI: PR_BODY, PR_AUTHORS (commit author logins, one per line, "null"
 * for commits not linked to an account) in the environment.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SIGN_OFF =
  /I\s+have\s+read\s+the\s+Loomwork\s+Contributor\s+License\s+Agreement\s+\(CLA\.md\)\s+and\s+I\s+agree\s+to\s+it\.?\s*\(@([A-Za-z0-9-]+(?:\[bot\])?)\)/gi;
const TEMPLATE_USER = 'your-username';

/** Logins (lower case) that signed in this text. */
export function signedInBody(body = '') {
  const logins = new Set();
  for (const m of body.matchAll(SIGN_OFF)) {
    const login = m[1].toLowerCase();
    if (login !== TEMPLATE_USER) logins.add(login);
  }
  return [...logins];
}

/**
 * @param {{authors: (string|null)[], body: string, config: {maintainers: string[], signatures: {login: string}[]}}} input
 */
export function checkCla({ authors, body, config }) {
  const maintainers = new Set(config.maintainers.map((l) => l.toLowerCase()));
  const onFile = new Set(config.signatures.map((s) => s.login.toLowerCase()));
  const inBody = new Set(signedInBody(body));
  const missing = [];
  const newlySigned = [];
  let unlinked = 0;
  for (const author of new Set(authors.map((a) => (a ? a.toLowerCase() : null)))) {
    if (author === null) {
      unlinked += 1;
      continue;
    }
    if (maintainers.has(author) || author.endsWith('[bot]') || onFile.has(author)) continue;
    if (inBody.has(author)) newlySigned.push(author);
    else missing.push(author);
  }
  return { ok: missing.length === 0 && unlinked === 0, missing, newlySigned, unlinked };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = dirname(fileURLToPath(import.meta.url));
  const config = JSON.parse(readFileSync(join(here, '..', '.github', 'cla-signatures.json'), 'utf8'));
  const authors = (process.env.PR_AUTHORS ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s === 'null' ? null : s));
  const result = checkCla({ authors, body: process.env.PR_BODY ?? '', config });
  for (const login of result.newlySigned) console.log(`Signed in this pull request: @${login}`);
  if (result.ok) {
    console.log('CLA check passed.');
  } else {
    if (result.missing.length) {
      console.error(`Not yet signed: ${result.missing.map((l) => '@' + l).join(', ')}.`);
      console.error('Add this line to the pull request description, with your own username, then edit or push to re-run:');
      console.error('  I have read the Loomwork Contributor License Agreement (CLA.md) and I agree to it. (@your-username)');
    }
    if (result.unlinked) {
      console.error(`${result.unlinked} commit author(s) are not linked to a GitHub account. Commit with an email address`);
      console.error('that is on your GitHub account, so the agreement can be matched to you.');
    }
    process.exit(1);
  }
}
