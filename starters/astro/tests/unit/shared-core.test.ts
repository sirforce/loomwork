import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// src/lib/loomwork is shared with the Next.js starter; in the monorepo, keep the copies identical.
const here = resolve(__dirname, '..', '..', 'src', 'lib', 'loomwork');
const next = resolve(__dirname, '..', '..', '..', 'nextjs', 'src', 'lib', 'loomwork');

describe.skipIf(!existsSync(next))('shared core', () => {
  it('matches the Next.js starter', () => {
    expect(readdirSync(here).sort()).toEqual(readdirSync(next).sort());
    for (const file of readdirSync(here)) expect(readFileSync(join(here, file), 'utf8'), file).toBe(readFileSync(join(next, file), 'utf8'));
  });
});
