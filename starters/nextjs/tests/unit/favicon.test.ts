import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Without an icon, browsers request /favicon.ico, which 404s (a Lighthouse "errors in console" failure).
describe('favicon', () => {
  it('ships a default site icon through the App Router icon convention', () => {
    const icon = join(__dirname, '../../src/app/icon.svg');
    expect(existsSync(icon)).toBe(true);
    expect(readFileSync(icon, 'utf8')).toMatch(/^<svg[^>]+viewBox=/);
  });

  it('answers /favicon.ico with a redirect to that icon', async () => {
    const { GET } = await import('../../src/app/favicon.ico/route');
    const res = GET();
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('/icon.svg');
  });
});
