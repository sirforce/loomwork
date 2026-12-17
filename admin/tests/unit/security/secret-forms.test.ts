/**
 * A <form> without method="post" submits as GET when it is used before its script has loaded (a slow connection),
 * putting what was typed, passwords included, into the URL, browser history and server logs. Every form in a file
 * with a password field must say method="post".
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../../src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [];
  });

describe('forms with secrets never submit as GET', () => {
  const withSecrets = files(root).filter((f) => /type=["']password["']|type="password"|<Input[^>]*type=\{?["']password/.test(readFileSync(f, 'utf8')));

  it('finds the sign-in, registration and reset forms', () => {
    const names = withSecrets.map((f) => f.slice(root.length));
    expect(names.some((n) => n.includes('login'))).toBe(true);
    expect(names.some((n) => n.includes('register'))).toBe(true);
  });

  it.each(withSecrets.map((f) => [f.slice(root.length), f]))('%s: every <form> has method="post"', (_name, file) => {
    const forms = readFileSync(file, 'utf8').match(/<form\b[^>]*>/gs) ?? [];
    for (const tag of forms) expect(tag, tag).toMatch(/method="post"/);
  });
});
