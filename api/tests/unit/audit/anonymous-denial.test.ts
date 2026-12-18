import { describe, it, expect, beforeEach } from 'vitest';
import {
  shouldRecordAnonymousDenial,
  resetAnonymousDenialBuckets,
} from '../../../src/shared/audit/plugin.js';

describe('anonymous denial sampling (M3)', () => {
  beforeEach(() => {
    resetAnonymousDenialBuckets();
  });

  it('never records individual 429s', () => {
    expect(shouldRecordAnonymousDenial(429, '1.2.3.4', 'access.rate_limited')).toEqual({
      record: false,
      count: 0,
    });
  });

  it('records the first 401 per IP and action in a minute, then skips', () => {
    const now = 1_000_000;
    expect(shouldRecordAnonymousDenial(401, '1.2.3.4', 'access.denied', now)).toEqual({
      record: true,
      count: 1,
    });
    expect(shouldRecordAnonymousDenial(401, '1.2.3.4', 'access.denied', now + 1_000)).toEqual({
      record: false,
      count: 2,
    });
    expect(shouldRecordAnonymousDenial(401, '1.2.3.4', 'access.denied', now + 2_000)).toEqual({
      record: false,
      count: 3,
    });
  });

  it('records again after the window, and treats other IPs separately', () => {
    const now = 1_000_000;
    shouldRecordAnonymousDenial(403, '1.2.3.4', 'access.denied', now);
    expect(shouldRecordAnonymousDenial(403, '9.9.9.9', 'access.denied', now).record).toBe(true);
    expect(shouldRecordAnonymousDenial(403, '1.2.3.4', 'access.denied', now + 60_001).record).toBe(true);
  });
});
