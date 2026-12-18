/**
 * A setting given as an empty string is a setting that is not set. Compose files pass optional settings as
 * `${NAME:-}`, which is an empty string when the person has not set them. `docker compose up` on a fresh clone
 * once failed on exactly that: an empty METRICS_TOKEN was rejected for being shorter than 16 characters.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withoutEmpty, envSchema } from '../../../src/config/env.js';

const base = { NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:p@localhost:5432/db', JWT_SECRET: 'x'.repeat(40), REDIS_URL: 'redis://localhost:6379' };

describe('empty settings', () => {
  it('drops empty and blank values, keeps everything else', () => {
    expect(withoutEmpty({ A: '', B: '   ', C: 'value', D: undefined, E: '0' })).toEqual({ C: 'value', E: '0' });
  });

  it('an empty optional setting is the same as leaving it out', () => {
    const parsed = envSchema.safeParse(withoutEmpty({ ...base, METRICS_TOKEN: '', OUTBOUND_ALLOWED_HOSTS: '', BACKUP_S3_ENDPOINT: '', ADMIN_DATABASE_URL: '' }));
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.METRICS_TOKEN).toBeUndefined();
  });

  it('a real value is still checked', () => {
    expect(envSchema.safeParse(withoutEmpty({ ...base, METRICS_TOKEN: 'short' })).success).toBe(false);
  });

  it('every optional setting the one-command compose file passes empty is accepted by the API', () => {
    const compose = readFileSync(join(__dirname, '../../../../docker-compose.yml'), 'utf8');
    const passedEmpty = [...compose.matchAll(/^\s+([A-Z][A-Z0-9_]+): \$\{\1:-\}\s*$/gm)].map((m) => m[1]!);
    expect(passedEmpty).toContain('METRICS_TOKEN');
    const parsed = envSchema.safeParse(withoutEmpty({ ...base, ...Object.fromEntries(passedEmpty.map((k) => [k, ''])) }));
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'))).toEqual([]);
  });
});
