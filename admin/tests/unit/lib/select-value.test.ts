import { describe, it, expect } from 'vitest';
import { NONE, toSelectValue, fromSelectValue } from '../../../src/lib/select-value';

describe('select-value', () => {
  it('uses a non-empty sentinel for "no value" (Radix Select rejects empty item values)', () => {
    expect(NONE).not.toBe('');
    expect(toSelectValue('')).toBe(NONE);
    expect(toSelectValue(undefined)).toBe(NONE);
    expect(toSelectValue(null)).toBe(NONE);
    expect(toSelectValue('jane')).toBe('jane');
  });

  it('maps the sentinel back to an empty string', () => {
    expect(fromSelectValue(NONE)).toBe('');
    expect(fromSelectValue('jane')).toBe('jane');
  });
});
