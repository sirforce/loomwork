import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Behind a TLS-terminating proxy (Railway, a tunnel) the server sees http while the browser's Origin is https, so
 * Astro's own checkOrigin refused every form-encoded post (a no-JavaScript form submit) with "Cross-site POST form
 * submissions are forbidden". The form route does its own proxy-aware same-origin check instead.
 */
describe('form-post origin check', () => {
  const root = join(__dirname, '../..');
  it("Astro's checkOrigin is off", () => {
    expect(readFileSync(join(root, 'astro.config.mjs'), 'utf8')).toMatch(/security:\s*\{\s*checkOrigin:\s*false\s*\}/);
  });
  it('the form route refuses cross-site posts itself', () => {
    expect(readFileSync(join(root, 'src/pages/api/forms/[key].ts'), 'utf8')).toMatch(/if \(!isSameOrigin\(get\)\) return/);
  });
});
