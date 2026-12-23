import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetEnvCache } from './env.js';

describe('Environment Configuration', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    resetEnvCache();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    resetEnvCache();
  });

  it('should load valid environment variables', async () => {
    process.env.API_PORT = '3800';
    process.env.API_HOST = '0.0.0.0';
    process.env.NODE_ENV = 'development';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    process.env.REDIS_URL = 'redis://localhost:6379';

    const { loadEnv } = await import('./env.js');
    const env = loadEnv();

    expect(env.API_PORT).toBe(3800);
    expect(env.API_HOST).toBe('0.0.0.0');
    expect(env.NODE_ENV).toBe('development');
    expect(env.DATABASE_URL).toBe('postgresql://user:pass@localhost:5432/cms');
    expect(env.REDIS_URL).toBe('redis://localhost:6379');
  });

  it('should use default values when optional variables are not set', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    // NODE_ENV is set to 'test' by vitest, so we check LOG_LEVEL and other defaults
    delete process.env.API_PORT;
    delete process.env.API_HOST;
    delete process.env.LOG_LEVEL;

    const { loadEnv } = await import('./env.js');
    const env = loadEnv();

    expect(env.API_PORT).toBe(3800);
    expect(env.API_HOST).toBe('0.0.0.0');
    expect(env.LOG_LEVEL).toBe('info');
    // NODE_ENV defaults to 'development' but vitest sets it to 'test'
    expect(['development', 'test', 'production']).toContain(env.NODE_ENV);
  });

  it('should throw error when required variables are missing', async () => {
    delete process.env.DATABASE_URL;

    const { loadEnv } = await import('./env.js');

    expect(() => loadEnv()).toThrow();
  });

  it('should validate NODE_ENV is one of allowed values', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    process.env.NODE_ENV = 'invalid';

    const { loadEnv } = await import('./env.js');

    expect(() => loadEnv()).toThrow();
  });

  it('should validate LOG_LEVEL is one of allowed values', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    process.env.LOG_LEVEL = 'invalid';

    const { loadEnv } = await import('./env.js');

    expect(() => loadEnv()).toThrow();
  });

  it('should parse CORS_ORIGINS as comma-separated list', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    process.env.CORS_ORIGINS = 'http://localhost:3001,http://localhost:3002';

    const { loadEnv } = await import('./env.js');
    const env = loadEnv();

    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3001', 'http://localhost:3002']);
  });

  it('accepts the optional nightly backup settings (spec 058 §5)', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    delete process.env.BACKUP_S3_BUCKET;
    delete process.env.BACKUP_RETENTION_DAYS;
    const { loadEnv } = await import('./env.js');
    expect(loadEnv().BACKUP_S3_BUCKET).toBeUndefined();
  });

  it('reads the grace time and the schedule of the form upload sweep, and refuses less than an hour (spec 082)', async () => {
    const { loadEnv, resetEnvCache } = await import('./env.js');
    resetEnvCache();
    delete process.env.FORM_UPLOAD_GRACE_HOURS;
    delete process.env.FORM_UPLOAD_SWEEP_SCHEDULE;
    expect(loadEnv()).toMatchObject({ FORM_UPLOAD_GRACE_HOURS: 24, FORM_UPLOAD_SWEEP_SCHEDULE: '40 4 * * *' });
    resetEnvCache();
    process.env.FORM_UPLOAD_GRACE_HOURS = '72';
    process.env.FORM_UPLOAD_SWEEP_SCHEDULE = '5 3 * * 0';
    expect(loadEnv()).toMatchObject({ FORM_UPLOAD_GRACE_HOURS: 72, FORM_UPLOAD_SWEEP_SCHEDULE: '5 3 * * 0' });
    for (const [name, bad] of [['FORM_UPLOAD_GRACE_HOURS', '0'], ['FORM_UPLOAD_GRACE_HOURS', '1.5'], ['FORM_UPLOAD_SWEEP_SCHEDULE', 'nightly']] as const) {
      resetEnvCache();
      process.env.FORM_UPLOAD_GRACE_HOURS = '24';
      process.env.FORM_UPLOAD_SWEEP_SCHEDULE = '40 4 * * *';
      process.env[name] = bad;
      expect(() => loadEnv(), `${name}=${bad}`).toThrow(new RegExp(name));
    }
    delete process.env.FORM_UPLOAD_GRACE_HOURS;
    delete process.env.FORM_UPLOAD_SWEEP_SCHEDULE;
    resetEnvCache();
  });

  it('rejects a retention that is not a positive number of days', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    process.env.BACKUP_RETENTION_DAYS = '-3';
    const { loadEnv } = await import('./env.js');
    expect(() => loadEnv()).toThrow(/BACKUP_RETENTION_DAYS/);
    delete process.env.BACKUP_RETENTION_DAYS;
  });

  it('defaults LEGACY_ADMIN_AUTH to false', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    delete process.env.LEGACY_ADMIN_AUTH;
    const { loadEnv } = await import('./env.js');
    expect(loadEnv().LEGACY_ADMIN_AUTH).toBe(false);
  });

  it('refuses a known default JWT_SECRET when LEGACY_ADMIN_AUTH is on', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/cms';
    process.env.LEGACY_ADMIN_AUTH = 'true';
    process.env.JWT_SECRET = 'development-jwt-secret-change-in-production-32chars';
    const { loadEnv } = await import('./env.js');
    expect(() => loadEnv()).toThrow(/LEGACY_ADMIN_AUTH/);
  });
});

