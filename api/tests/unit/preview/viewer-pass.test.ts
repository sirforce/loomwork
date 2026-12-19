/** The pass an email-gated preview hands out after a code is verified (spec 051), and the hash a code is kept as. */
import { describe, it, expect } from 'vitest';
import { hashCode, previewBaseUrl, readViewerPass, signViewerPass } from '../../../src/modules/preview/preview.service.js';
import { createPreviewSchema } from '../../../src/modules/preview/preview.types.js';

const later = () => new Date(Date.now() + 60_000);

describe('viewer pass', () => {
  it('carries the verified address for one link until it expires', () => {
    const pass = signViewerPass('link_1', 'reviewer@partner.test', later());
    expect(readViewerPass(pass, 'link_1')).toBe('reviewer@partner.test');
    expect(readViewerPass(pass, 'link_2')).toBeNull();
    expect(readViewerPass(pass, 'link_1', Date.now() + 120_000)).toBeNull();
  });

  it('cannot be edited, shortened, extended or made up', () => {
    const pass = signViewerPass('link_1', 'reviewer@partner.test', later());
    const [v, link, email, exp, mac] = pass.split('.') as [string, string, string, string, string];
    const other = Buffer.from('boss@partner.test').toString('base64url');
    for (const forged of [
      [v, link, other, exp, mac].join('.'),
      [v, link, email, String(Number(exp) + 86_400), mac].join('.'),
      [v, link, email, exp, mac.slice(0, -1)].join('.'),
      [v, link, email, exp].join('.'),
      [v, link, email, exp, mac, 'x'].join('.'),
      ['v2', link, email, exp, mac].join('.'),
      [v, link, email, '-1', mac].join('.'),
      '',
      'x'.repeat(700),
    ]) {
      expect(readViewerPass(forged, 'link_1'), forged.slice(0, 40)).toBeNull();
    }
    expect(readViewerPass(undefined, 'link_1')).toBeNull();
  });

  it('a code is stored as a keyed hash bound to its link and address', () => {
    const hash = hashCode('link_1', 'a@b.test', '123456');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashCode('link_1', 'a@b.test', '123456'));
    expect(new Set([hash, hashCode('link_2', 'a@b.test', '123456'), hashCode('link_1', 'c@b.test', '123456'), hashCode('link_1', 'a@b.test', '123457')]).size).toBe(4);
  });
});

describe('preview link input and address', () => {
  it('lowercases and trims the addresses on a list', () => {
    const parsed = createPreviewSchema.parse({ access_type: 'email_allowlist', allowed_emails: [' Ana@Partner.TEST '] });
    expect(parsed.allowed_emails).toEqual(['ana@partner.test']);
  });

  it('builds the public address from the server settings', () => {
    expect(previewBaseUrl({ PREVIEW_BASE_URL: 'https://preview.example.test/p/' })).toBe('https://preview.example.test/p');
    expect(previewBaseUrl({ API_PUBLIC_URL: 'https://api.example.test/' })).toBe('https://api.example.test/preview');
    expect(previewBaseUrl({ API_PORT: '3800' })).toBe('http://localhost:3800/preview');
  });
});
