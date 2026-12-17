import { describe, it, expect } from 'vitest';
import {
  AUDIT_RETENTION_OPTIONS,
  isAuditRetention,
  retentionDays,
  retentionCutoff,
} from '../../../src/shared/audit/retention.js';

describe('audit retention (spec 056)', () => {
  it('offers 30, 60, 90, 180, 365 and 730 days, or forever', () => {
    expect(AUDIT_RETENTION_OPTIONS).toEqual(['30d', '60d', '90d', '180d', '365d', '730d', 'forever']);
  });

  it('validates values', () => {
    expect(isAuditRetention('90d')).toBe(true);
    expect(isAuditRetention('forever')).toBe(true);
    expect(isAuditRetention('7d')).toBe(false);
    expect(isAuditRetention(undefined)).toBe(false);
  });

  it('converts to days (forever and unknown values never prune)', () => {
    expect(retentionDays('30d')).toBe(30);
    expect(retentionDays('730d')).toBe(730);
    expect(retentionDays('forever')).toBeNull();
    expect(retentionDays('nonsense')).toBeNull();
  });

  it('computes the cutoff date', () => {
    const now = new Date('2026-12-31T00:00:00.000Z');
    expect(retentionCutoff('30d', now)?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(retentionCutoff('forever', now)).toBeNull();
  });
});
