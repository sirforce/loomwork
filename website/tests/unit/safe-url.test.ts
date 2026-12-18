import { describe, expect, it } from 'vitest';
import { safeReturnPath, safeUrl } from '../../src/lib/safe-url';

describe('safeUrl', () => {
  it('allows http(s), mailto, tel, paths and fragments', () => {
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeUrl('http://example.com')).toBe('http://example.com');
    expect(safeUrl('mailto:a@b.co')).toBe('mailto:a@b.co');
    expect(safeUrl('tel:+15551212')).toBe('tel:+15551212');
    expect(safeUrl('/docs/')).toBe('/docs/');
    expect(safeUrl('#section')).toBe('#section');
  });

  it('rejects javascript, data, scheme-relative and backslashes', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('#');
    expect(safeUrl('data:text/html,x')).toBe('#');
    expect(safeUrl('//evil.example')).toBe('#');
    expect(safeUrl('/\\evil.example')).toBe('#');
    expect(safeUrl(null)).toBe('#');
  });
});

describe('safeReturnPath', () => {
  const origin = 'https://www.loomwork.link';

  it('accepts same-origin paths', () => {
    expect(safeReturnPath('/docs/', origin)).toBe('/docs/');
    expect(safeReturnPath('/a?b=1#c', origin)).toBe('/a?b=1#c');
  });

  it('rejects open redirects via backslash or scheme-relative paths', () => {
    expect(safeReturnPath('/\\evil.example', origin)).toBe('/');
    expect(safeReturnPath('//evil.example', origin)).toBe('/');
    expect(safeReturnPath('https://evil.example/', origin)).toBe('/');
    expect(safeReturnPath('/%5cevil.example', origin)).toBe('/');
  });
});
