/** What reviewers do to one preview link is recorded up to a number of entries per window (spec 083, step 3) */
import { describe, it, expect, beforeEach } from 'vitest';
import { auditRoom, resetPreviewAuditCounts } from '../../../src/modules/preview/preview.routes.js';

describe('audit entries per preview link', () => {
  beforeEach(() => resetPreviewAuditCounts());

  it('has room for two hundred in ten minutes, then none until the window is over; each link has its own', () => {
    const now = Date.UTC(2027, 0, 1);
    const a = 'a'.repeat(43);
    const b = 'b'.repeat(43);
    for (let n = 0; n < 200; n += 1) expect(auditRoom(a, now + n)).toBe(true);
    expect(auditRoom(a, now + 300)).toBe(false);
    expect(auditRoom(a, now + 9 * 60_000)).toBe(false);
    expect(auditRoom(b, now + 300)).toBe(true);
    expect(auditRoom(a, now + 10 * 60_000 + 1)).toBe(true);
  });
});
