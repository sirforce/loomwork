/**
 * Social links and sharing (spec 062): the networks a site can link to, loose URL checks per network,
 * the sharing defaults, and `organization.same_as` derived from the profiles.
 */
import type { ShareKind, ShareNetwork, SiteSettings, SiteSharing, SocialNetwork } from './seo.types.js';

export const SOCIAL_NETWORKS = [
  'instagram', 'facebook', 'x', 'threads', 'bluesky', 'mastodon', 'linkedin', 'youtube', 'tiktok', 'pinterest',
  'github', 'spotify', 'soundcloud', 'mixcloud', 'twitch', 'discord', 'whatsapp', 'email', 'rss', 'other',
] as const satisfies readonly SocialNetwork[];

/** Share targets a site can offer (copy link and the device's share sheet are always added). */
export const SHARE_NETWORKS = ['x', 'linkedin', 'facebook', 'bluesky', 'threads', 'whatsapp', 'reddit', 'email'] as const satisfies readonly ShareNetwork[];

/** Page kinds that can show share buttons. */
export const SHARE_KINDS = ['posts', 'pages', 'items', 'products'] as const satisfies readonly ShareKind[];

export const MAX_SOCIAL = 12;

const NAMES: Record<SocialNetwork | ShareNetwork, string> = {
  instagram: 'Instagram', facebook: 'Facebook', x: 'X', threads: 'Threads', bluesky: 'Bluesky', mastodon: 'Mastodon',
  linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', pinterest: 'Pinterest', github: 'GitHub',
  spotify: 'Spotify', soundcloud: 'SoundCloud', mixcloud: 'Mixcloud', twitch: 'Twitch', discord: 'Discord',
  whatsapp: 'WhatsApp', email: 'Email', rss: 'RSS feed', other: 'Website', reddit: 'Reddit',
};

/** The display name of a network ("LinkedIn"); a profile's label defaults to it. */
export function networkLabel(network: SocialNetwork | ShareNetwork): string {
  return NAMES[network] ?? network;
}

/** Hosts a profile URL must be on (or a subdomain of). Networks not listed take any https host. */
const HOSTS: Partial<Record<SocialNetwork, string[]>> = {
  instagram: ['instagram.com'],
  facebook: ['facebook.com', 'fb.com'],
  x: ['x.com', 'twitter.com'],
  threads: ['threads.net', 'threads.com'],
  bluesky: ['bsky.app'],
  linkedin: ['linkedin.com'],
  youtube: ['youtube.com', 'youtu.be'],
  tiktok: ['tiktok.com'],
  pinterest: ['pinterest.com'],
  github: ['github.com'],
  spotify: ['spotify.com'],
  soundcloud: ['soundcloud.com'],
  mixcloud: ['mixcloud.com'],
  twitch: ['twitch.tv'],
  discord: ['discord.gg', 'discord.com'],
  whatsapp: ['wa.me', 'whatsapp.com'],
};

/** Hosts reserved for documentation (RFC 2606): fine for any network, so samples never point at real accounts. */
function isReservedHost(host: string): boolean {
  return /(^|\.)example$/.test(host) || /(^|\.)example\.(com|net|org)$/.test(host);
}

const onHost = (host: string, allowed: string) => host === allowed || host.endsWith(`.${allowed}`);

/** Why a profile URL does not suit its network, or null when it does. Loose by design: a host check where obvious. */
export function socialUrlProblem(network: SocialNetwork, url: string): string | null {
  if (network === 'email') {
    return /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(url) ? null : 'An email link must be mailto: followed by an address';
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'Must be a full https:// URL';
  }
  if (parsed.protocol !== 'https:') return 'Must be an https:// URL';
  const host = parsed.hostname.toLowerCase();
  const hosts = HOSTS[network];
  if (!hosts || isReservedHost(host) || hosts.some((h) => onHost(host, h))) return null;
  return `A ${networkLabel(network)} link must be on ${hosts.join(' or ')}`;
}

export const DEFAULT_SHARING: Required<{ networks: ShareNetwork[]; enabled_on: ShareKind[]; via: string | null }> = {
  networks: ['x', 'linkedin', 'facebook', 'bluesky', 'email'],
  enabled_on: ['posts'],
  via: null,
};

/** The sharing options with defaults filled in; `via` without its "@". */
export function resolveSharing(sharing: SiteSharing | null | undefined): typeof DEFAULT_SHARING {
  const s = sharing ?? {};
  const via = typeof s.via === 'string' && s.via.trim() ? s.via.trim().replace(/^@/, '') : null;
  return {
    networks: Array.isArray(s.networks) ? [...s.networks] : [...DEFAULT_SHARING.networks],
    enabled_on: Array.isArray(s.enabled_on) ? [...s.enabled_on] : [...DEFAULT_SHARING.enabled_on],
    via,
  };
}

/** The organization's sameAs: its own list when set, else the site's profiles except email and rss. */
export function derivedSameAs(site: Pick<SiteSettings, 'social' | 'organization'>): string[] {
  const own = site.organization?.same_as;
  if (own?.length) return own;
  return (site.social ?? []).filter((p) => p.network !== 'email' && p.network !== 'rss').map((p) => p.url);
}
