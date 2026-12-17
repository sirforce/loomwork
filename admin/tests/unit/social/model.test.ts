import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHARING,
  MAX_SOCIAL,
  SHARE_NETWORKS,
  SOCIAL_NETWORKS,
  cleanProfile,
  cleanSharing,
  emailFromUrl,
  mergeSocialIntoSite,
  moveItem,
  networkLabel,
  resolveSharing,
  socialErrorsFromResponse,
  socialUrlProblem,
  toggleShareNetwork,
  validateSocial,
  viaProblem,
} from '@/lib/social/model';
import { ICONS } from '@/lib/social/icons';

describe('networks', () => {
  it('lists the 20 profile networks and 8 share networks the API accepts', () => {
    expect(SOCIAL_NETWORKS).toHaveLength(20);
    expect(SHARE_NETWORKS).toEqual(['x', 'linkedin', 'facebook', 'bluesky', 'threads', 'whatsapp', 'reddit', 'email']);
    expect(MAX_SOCIAL).toBe(12);
  });

  it('names networks as visitors see them', () => {
    expect(networkLabel('linkedin')).toBe('LinkedIn');
    expect(networkLabel('other')).toBe('Website');
    expect(networkLabel('rss')).toBe('RSS feed');
    expect(networkLabel('reddit')).toBe('Reddit');
  });

  it('has an icon for every network except "other" (which uses the link icon)', () => {
    for (const n of [...SOCIAL_NETWORKS, ...SHARE_NETWORKS]) if (n !== 'other') expect(ICONS[n], n).toBeTruthy();
    expect(ICONS.link).toBeTruthy();
  });
});

describe('socialUrlProblem (mirrors the API)', () => {
  it('accepts profile URLs on the network host or a subdomain', () => {
    expect(socialUrlProblem('instagram', 'https://instagram.com/harbor')).toBeNull();
    expect(socialUrlProblem('instagram', 'https://www.instagram.com/harbor')).toBeNull();
    expect(socialUrlProblem('x', 'https://twitter.com/harbor')).toBeNull();
    expect(socialUrlProblem('mastodon', 'https://mastodon.social/@harbor')).toBeNull();
    expect(socialUrlProblem('other', 'https://harbor.shop')).toBeNull();
  });

  it('allows reserved documentation hosts for any network', () => {
    expect(socialUrlProblem('instagram', 'https://instagram.example/harbor')).toBeNull();
    expect(socialUrlProblem('github', 'https://example.com/harbor')).toBeNull();
    expect(socialUrlProblem('github', 'https://social.example.org/harbor')).toBeNull();
  });

  it('explains what is wrong', () => {
    expect(socialUrlProblem('instagram', 'instagram.com/harbor')).toBe('Must be a full https:// URL');
    expect(socialUrlProblem('instagram', 'http://instagram.com/harbor')).toBe('Must be an https:// URL');
    expect(socialUrlProblem('instagram', 'https://notinstagram.com/x')).toBe('A Instagram link must be on instagram.com');
    expect(socialUrlProblem('x', 'https://facebook.com/x')).toBe('A X link must be on x.com or twitter.com');
    expect(socialUrlProblem('email', 'hello@harbor.example')).toMatch(/mailto:/);
    expect(socialUrlProblem('email', 'mailto:hello@harbor.example')).toBeNull();
  });
});

describe('profiles', () => {
  it('cleans a profile: trims, drops empty label and handle, stores email as mailto:', () => {
    expect(cleanProfile({ network: 'instagram', url: ' https://instagram.com/h ', label: '  ', handle: ' @h ' })).toEqual({
      network: 'instagram',
      url: 'https://instagram.com/h',
      handle: '@h',
    });
    expect(cleanProfile({ network: 'email', url: 'hello@harbor.example' }).url).toBe('mailto:hello@harbor.example');
    expect(cleanProfile({ network: 'email', url: 'mailto:hello@harbor.example' }).url).toBe('mailto:hello@harbor.example');
    expect(emailFromUrl('mailto:hello@harbor.example')).toBe('hello@harbor.example');
  });

  it('validates each profile and the count', () => {
    const errors = validateSocial([
      { network: 'instagram', url: 'https://instagram.com/h' },
      { network: 'x', url: '' },
      { network: 'youtube', url: 'https://vimeo.com/h' },
    ]);
    expect(Object.keys(errors)).toEqual(['1', '2']);
    expect(errors[1]).toBe('Add the profile URL');
    expect(errors[2]).toMatch(/youtube\.com/);
    const many = Array.from({ length: 13 }, () => ({ network: 'other' as const, url: 'https://a.example' }));
    expect(validateSocial(many).count).toMatch(/12/);
  });

  it('moves items within bounds', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 1, 2)).toEqual(['a', 'b']);
  });
});

describe('sharing', () => {
  it('fills the defaults', () => {
    expect(resolveSharing(null)).toEqual({ networks: DEFAULT_SHARING.networks, enabled_on: ['posts'], via: '' });
    expect(resolveSharing({ networks: ['reddit'], via: '@harbor' })).toEqual({ networks: ['reddit'], enabled_on: ['posts'], via: '@harbor' });
  });

  it('cleans for saving: via trimmed, empty via is null', () => {
    expect(cleanSharing({ networks: ['x'], enabled_on: [], via: '  ' })).toEqual({ networks: ['x'], enabled_on: [], via: null });
    expect(cleanSharing({ networks: ['x'], enabled_on: ['posts'], via: ' @harbor ' }).via).toBe('@harbor');
  });

  it('toggles share networks, appending new ones at the end', () => {
    expect(toggleShareNetwork(['x', 'email'], 'reddit')).toEqual(['x', 'email', 'reddit']);
    expect(toggleShareNetwork(['x', 'email'], 'x')).toEqual(['email']);
  });

  it('checks the via handle', () => {
    expect(viaProblem('')).toBeNull();
    expect(viaProblem('@harbor_table')).toBeNull();
    expect(viaProblem('harbor')).toBeNull();
    expect(viaProblem('https://x.com/harbor')).toMatch(/X handle/);
    expect(viaProblem('@waytoolonghandle123')).toMatch(/X handle/);
  });
});

describe('saving', () => {
  it('replaces only social and sharing in the site', () => {
    const site = { name: 'Harbor', banners: [{ id: 'b' }], social: [], sharing: null };
    const merged = mergeSocialIntoSite(site, [{ network: 'x', url: 'https://x.com/h', label: '' }], {
      networks: ['x'],
      enabled_on: ['posts', 'pages'],
      via: '',
    });
    expect(merged).toEqual({
      name: 'Harbor',
      banners: [{ id: 'b' }],
      social: [{ network: 'x', url: 'https://x.com/h' }],
      sharing: { networks: ['x'], enabled_on: ['posts', 'pages'], via: null },
    });
  });

  it('turns 422 field errors into messages and inline errors', () => {
    const out = socialErrorsFromResponse({
      error: 'Validation failed',
      details: { errors: { 'social.1.url': ['A X link must be on x.com or twitter.com'], 'sharing.via': 'An X handle, e.g. @loomwork', name: 'Too long' } },
    });
    expect(out.profiles).toEqual({ 1: 'A X link must be on x.com or twitter.com' });
    expect(out.via).toBe('An X handle, e.g. @loomwork');
    expect(out.messages).toEqual(['Profile 2: A X link must be on x.com or twitter.com', 'Share via: An X handle, e.g. @loomwork', 'name: Too long']);
    expect(socialErrorsFromResponse({ message: 'Forbidden' }).messages).toEqual(['Forbidden']);
  });
});
