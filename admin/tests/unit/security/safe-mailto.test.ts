import { describe, it, expect } from 'vitest';
import { plainEmailAddress, safeMailtoHref } from '../../../src/lib/forms/safe-mailto';

describe('safeMailtoHref', () => {
  it('links a plain address', () => {
    expect(safeMailtoHref('ada@example.com')).toBe('mailto:ada@example.com');
  });

  it.each(['a@b.co?bcc=evil@x.com', 'a@b.co&body=hi', 'a@b.co\nBcc: x', 'not-an-email', 'javascript:alert(1)'])(
    'refuses %s',
    (value) => {
      expect(plainEmailAddress(value)).toBeNull();
      expect(safeMailtoHref(value)).toBeNull();
    }
  );
});
