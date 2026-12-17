import { describe, it, expect } from 'vitest';
import { siteSettingsSchema } from '../../../src/modules/seo/seo.schemas.js';
import {
  DEFAULT_SHARING,
  SOCIAL_NETWORKS,
  derivedSameAs,
  networkLabel,
  resolveSharing,
  socialUrlProblem,
} from '../../../src/modules/seo/social.js';
import { resolveSeo } from '../../../src/modules/seo/resolve-seo.js';

const parse = (site: unknown) => siteSettingsSchema.safeParse(site);

describe('site.social (spec 062)', () => {
  it('accepts an ordered list of profiles with optional label and handle', () => {
    const r = parse({
      social: [
        { network: 'instagram', url: 'https://www.instagram.com/emberandoak', handle: '@emberandoak' },
        { network: 'mastodon', url: 'https://mastodon.social/@emberandoak', label: 'Mastodon' },
        { network: 'email', url: 'mailto:hello@emberandoak.example' },
        { network: 'rss', url: 'https://emberandoak.example/feed.xml' },
        { network: 'other', url: 'https://ko-fi.example/emberandoak', label: 'Ko-fi' },
      ],
    });
    expect(r.success).toBe(true);
  });

  it('knows twenty networks', () => {
    expect(SOCIAL_NETWORKS).toHaveLength(20);
    expect(SOCIAL_NETWORKS).toEqual(expect.arrayContaining(['instagram', 'x', 'bluesky', 'mixcloud', 'whatsapp', 'email', 'rss', 'other']));
  });

  it('rejects unknown networks, more than 12 profiles and http or javascript URLs', () => {
    expect(parse({ social: [{ network: 'myspace', url: 'https://myspace.com/x' }] }).success).toBe(false);
    const many = Array.from({ length: 13 }, (_, i) => ({ network: 'other', url: `https://example.com/${i}` }));
    expect(parse({ social: many }).success).toBe(false);
    expect(parse({ social: [{ network: 'other', url: 'http://example.com/x' }] }).success).toBe(false);
    expect(parse({ social: [{ network: 'other', url: 'javascript:alert(1)' }] }).success).toBe(false);
  });

  it('checks the host where the network has an obvious one', () => {
    expect(socialUrlProblem('instagram', 'https://instagram.com/x')).toBeNull();
    expect(socialUrlProblem('instagram', 'https://www.instagram.com/x')).toBeNull();
    expect(socialUrlProblem('instagram', 'https://facebook.com/x')).toMatch(/instagram\.com/);
    expect(socialUrlProblem('x', 'https://twitter.com/x')).toBeNull();
    expect(socialUrlProblem('youtube', 'https://youtu.be/abc')).toBeNull();
    expect(socialUrlProblem('mastodon', 'https://any.server/@me')).toBeNull();
    expect(socialUrlProblem('other', 'https://anything.example/x')).toBeNull();
    expect(parse({ social: [{ network: 'linkedin', url: 'https://linkedin.evil.com/x' }] }).success).toBe(false);
  });

  it('accepts reserved example hosts for every network (documentation and samples)', () => {
    expect(socialUrlProblem('instagram', 'https://instagram.example/halcyonhart')).toBeNull();
    expect(socialUrlProblem('tiktok', 'https://example.com/social/tiktok')).toBeNull();
  });

  it('needs mailto: for email, and only email may use mailto:', () => {
    expect(socialUrlProblem('email', 'mailto:hi@example.com')).toBeNull();
    expect(socialUrlProblem('email', 'https://example.com/contact')).toMatch(/mailto:/);
    expect(socialUrlProblem('instagram', 'mailto:hi@example.com')).not.toBeNull();
  });

  it('labels a profile with its network name by default', () => {
    expect(networkLabel('x')).toBe('X');
    expect(networkLabel('linkedin')).toBe('LinkedIn');
    expect(networkLabel('youtube')).toBe('YouTube');
    expect(networkLabel('email')).toBe('Email');
    expect(networkLabel('rss')).toBe('RSS feed');
  });
});

describe('site.sharing (spec 062)', () => {
  it('accepts networks, page kinds and a via handle', () => {
    expect(parse({ sharing: { networks: ['bluesky', 'x', 'email'], enabled_on: ['posts', 'items'], via: '@halcyonhart' } }).success).toBe(true);
    expect(parse({ sharing: { networks: [] } }).success).toBe(true);
  });

  it('rejects unknown networks or kinds, duplicates and a malformed via', () => {
    expect(parse({ sharing: { networks: ['myspace'] } }).success).toBe(false);
    expect(parse({ sharing: { networks: ['x', 'x'] } }).success).toBe(false);
    expect(parse({ sharing: { enabled_on: ['everything'] } }).success).toBe(false);
    expect(parse({ sharing: { via: 'not a handle!' } }).success).toBe(false);
  });

  it('fills defaults: x, linkedin, facebook, bluesky, email on posts', () => {
    expect(DEFAULT_SHARING).toEqual({ networks: ['x', 'linkedin', 'facebook', 'bluesky', 'email'], enabled_on: ['posts'], via: null });
    expect(resolveSharing(null)).toEqual(DEFAULT_SHARING);
    expect(resolveSharing({ enabled_on: ['posts', 'products'] })).toEqual({ ...DEFAULT_SHARING, enabled_on: ['posts', 'products'] });
    expect(resolveSharing({ networks: [], via: '@ember' })).toEqual({ networks: [], enabled_on: ['posts'], via: 'ember' });
  });
});

describe('organization.same_as from site.social (spec 062)', () => {
  const social = [
    { network: 'instagram' as const, url: 'https://instagram.example/ember' },
    { network: 'email' as const, url: 'mailto:hi@ember.example' },
    { network: 'rss' as const, url: 'https://ember.example/feed.xml' },
    { network: 'bluesky' as const, url: 'https://bsky.app/profile/ember.example' },
  ];

  it('derives same_as from profiles, except email and rss, when same_as is empty', () => {
    expect(derivedSameAs({ social })).toEqual(['https://instagram.example/ember', 'https://bsky.app/profile/ember.example']);
    expect(derivedSameAs({ social, organization: { same_as: [] } })).toHaveLength(2);
  });

  it('keeps an explicit same_as', () => {
    expect(derivedSameAs({ social, organization: { same_as: ['https://a.example/'] } })).toEqual(['https://a.example/']);
    expect(derivedSameAs({})).toEqual([]);
  });

  it('feeds the Organization JSON-LD sameAs', () => {
    const seo = resolveSeo(
      { name: 'Ember', base_url: 'https://ember.example', social },
      null,
      { kind: 'page', slug: 'about', title: 'About', fields: {} },
      null,
      'en',
      ['en']
    );
    const org = seo.json_ld.find((n) => n['@type'] === 'Organization');
    expect(org?.sameAs).toEqual(['https://instagram.example/ember', 'https://bsky.app/profile/ember.example']);
  });
});
