/**
 * Every individual check is appended as one JSON line to results/<run>/checks.ndjson, so the two runs can be
 * compared check by check (scripts/compare.mjs). A failed check is also a soft assertion in the test, unless
 * the caller collects failures itself (the crawler, which would otherwise print hundreds of them).
 */
import { expect } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scrub } from './secrets';

const HERE = dirname(fileURLToPath(import.meta.url));
export const RUN_ID = process.env.RUN_ID ?? 'dev';
export const RESULTS_DIR = resolve(HERE, '..', 'results', RUN_ID);
const FILE = resolve(RESULTS_DIR, 'checks.ndjson');
mkdirSync(RESULTS_DIR, { recursive: true });

export type Category = 'crawl' | 'demo-marking' | 'forms' | 'commerce' | 'features' | 'admin' | 'api' | 'a11y' | 'banners' | 'social' | 'media';
export type Status = 'pass' | 'fail' | 'skip';

export interface CheckLine {
  run: string;
  category: Category;
  site: string;
  check: string;
  url?: string;
  status: Status;
  evidence?: string;
  at: string;
}

function write(line: Omit<CheckLine, 'run' | 'at'>) {
  const out: CheckLine = { run: RUN_ID, at: new Date().toISOString(), ...line, evidence: line.evidence ? scrub(line.evidence).slice(0, 1200) : undefined };
  appendFileSync(FILE, JSON.stringify(out) + '\n');
}

/** Record a check. Returns `ok`. */
export function check(category: Category, site: string, name: string, ok: boolean, evidence?: string, url?: string, opts: { soft?: boolean } = {}): boolean {
  write({ category, site, check: name, url, status: ok ? 'pass' : 'fail', evidence: ok ? undefined : evidence });
  if (opts.soft !== false) expect.soft(ok, `${site} · ${name}${url ? ` · ${url}` : ''}${evidence ? ` · ${scrub(evidence).slice(0, 300)}` : ''}`).toBe(true);
  return ok;
}

/** Record a check that could not be run, with the reason. */
export function skip(category: Category, site: string, name: string, reason: string, url?: string) {
  write({ category, site, check: name, url, status: 'skip', evidence: reason });
}

/** Run `fn`; an exception becomes a failed check (with its message) instead of ending the test. */
export async function attempt<T>(category: Category, site: string, name: string, fn: () => Promise<T>, url?: string): Promise<T | undefined> {
  try {
    const v = await fn();
    check(category, site, name, true, undefined, url);
    return v;
  } catch (e) {
    check(category, site, name, false, (e as Error)?.message?.split('\n').slice(0, 6).join(' | '), url);
    return undefined;
  }
}
