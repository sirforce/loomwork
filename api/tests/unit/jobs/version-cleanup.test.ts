import { describe, it, expect } from 'vitest';
import { getVersionsToDelete } from '../../../src/jobs/version-cleanup/version-cleanup.worker.js';
import { DEFAULT_RETENTION_CONFIG } from '../../../src/jobs/version-cleanup/version-cleanup.types.js';

type Row = { id: string; versionNumber: number; status: string; isDraft: boolean; createdAt: Date };
const row = (versionNumber: number, status: string, isDraft: boolean): Row => ({ id: `v${versionNumber}`, versionNumber, status, isDraft, createdAt: new Date(2026, 0, versionNumber) });
/** Newest first, as the job reads them */
const history = (rows: Row[]) => [...rows].sort((a, b) => b.versionNumber - a.versionNumber);

describe('which versions the daily clean-up removes (the default: the newest 50, published ones and the first)', () => {
  it('removes drafts beyond the newest 50, and keeps the first version and the one that is published', () => {
    const rows = history([row(1, 'SUPERSEDED', false), row(2, 'DRAFT', true), row(3, 'PUBLISHED', false), ...Array.from({ length: 60 }, (_, i) => row(4 + i, 'DRAFT', true))]);
    const gone = getVersionsToDelete(rows, DEFAULT_RETENTION_CONFIG);
    expect(gone).toContain('v2');
    expect(gone).not.toContain('v1');
    expect(gone).not.toContain('v3');
    expect(gone).toHaveLength(11);
  });

  it('never removes what the site shows: a version restored and published is live though its status says "restored"', () => {
    // Version 3 was restored and published (spec 083); sixty autosaved drafts followed
    const rows = history([row(1, 'SUPERSEDED', false), row(2, 'SUPERSEDED', false), row(3, 'RESTORED', false), ...Array.from({ length: 60 }, (_, i) => row(4 + i, 'DRAFT', true))]);
    for (const strategy of ['count', 'published_only'] as const) {
      const gone = getVersionsToDelete(rows, { ...DEFAULT_RETENTION_CONFIG, strategy });
      expect(gone, strategy).not.toContain('v3');
      // What was on the site before it is history like any other
      expect(gone, strategy).toContain('v2');
    }
    const byAge = getVersionsToDelete(rows, { ...DEFAULT_RETENTION_CONFIG, strategy: 'days', retentionDays: 1 });
    expect(byAge).not.toContain('v3');
  });
});
