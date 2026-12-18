import { describe, expect, it } from 'vitest';
import { sanitizeCmsHtml } from '../../src/lib/safe-html';

describe('sanitizeCmsHtml', () => {
  it('keeps ordinary prose and strips script', () => {
    const out = sanitizeCmsHtml('<p>Hello <strong>world</strong></p><script>alert(1)</script>');
    expect(out).toContain('<p>Hello <strong>world</strong></p>');
    expect(out).not.toContain('script');
    expect(out).not.toContain('alert');
  });

  it('blocks javascript: and event handlers on links', () => {
    const out = sanitizeCmsHtml('<a href="javascript:alert(1)" onclick="x()">Go</a>');
    expect(out.toLowerCase()).not.toContain('javascript:');
    expect(out).not.toContain('onclick');
  });

  it('adds rel=noopener noreferrer when target=_blank', () => {
    const out = sanitizeCmsHtml('<a href="https://example.com" target="_blank">Go</a>');
    expect(out).toContain('target="_blank"');
    expect(out).toMatch(/rel="[^"]*noopener[^"]*noreferrer/);
  });

  it('allows YouTube iframes and drops others', () => {
    const yt = sanitizeCmsHtml('<iframe src="https://www.youtube.com/embed/abc"></iframe>');
    expect(yt).toContain('youtube.com');
    const evil = sanitizeCmsHtml('<iframe src="https://evil.example/embed"></iframe>');
    expect(evil).not.toContain('evil.example');
  });

  it('returns empty for nullish input', () => {
    expect(sanitizeCmsHtml(null)).toBe('');
    expect(sanitizeCmsHtml(undefined)).toBe('');
  });
});
