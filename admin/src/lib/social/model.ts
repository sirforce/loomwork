/**
 * Settings → Social (spec 062): the site's social profiles (`site.social`) and share buttons (`site.sharing`).
 *
 * The network lists and URL checks mirror the API's `api/src/modules/seo/social.ts` (the Admin UI cannot import
 * API code), so problems show inline before a save; the API checks again and its 422 errors map back here.
 */

export const SOCIAL_NETWORKS = [
  'instagram', 'facebook', 'x', 'threads', 'bluesky', 'mastodon', 'linkedin', 'youtube', 'tiktok', 'pinterest',
  'github', 'spotify', 'soundcloud', 'mixcloud', 'twitch', 'discord', 'whatsapp', 'email', 'rss', 'other',
] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

/** Share targets a site can offer (copy link and the device's share sheet are always added). */
export const SHARE_NETWORKS = ['x', 'linkedin', 'facebook', 'bluesky', 'threads', 'whatsapp', 'reddit', 'email'] as const;
export type ShareNetwork = (typeof SHARE_NETWORKS)[number];

/** Page kinds that can show share buttons. */
export const SHARE_KINDS = ['posts', 'pages', 'items', 'products'] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

export const SHARE_KIND_LABELS: Record<ShareKind, string> = {
  posts: 'Blog posts',
  pages: 'Pages',
  items: 'Collection items',
  products: 'Products',
};

export const MAX_SOCIAL = 12;

export interface SocialProfile {
  network: SocialNetwork;
  /** https URL; mailto: for email (the editor also takes a bare address). */
  url: string;
  label?: string | null;
  handle?: string | null;
}

export interface SiteSharing {
  networks?: ShareNetwork[] | null;
  enabled_on?: ShareKind[] | null;
  via?: string | null;
}

/** Sharing as the editor holds it: every field present, `via` a string ('' = none). */
export interface SharingDraft {
  networks: ShareNetwork[];
  enabled_on: ShareKind[];
  via: string;
}

export const DEFAULT_SHARING: SharingDraft = {
  networks: ['x', 'linkedin', 'facebook', 'bluesky', 'email'],
  enabled_on: ['posts'],
  via: '',
};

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

/** An example URL for the URL field's placeholder. */
export function urlPlaceholder(network: SocialNetwork): string {
  if (network === 'email') return 'hello@yoursite.com';
  if (network === 'rss') return 'https://yoursite.com/feed.xml';
  if (network === 'other' || network === 'mastodon') return network === 'mastodon' ? 'https://mastodon.social/@you' : 'https://yoursite.com';
  const host = HOSTS[network]?.[0] ?? 'example.com';
  return `https://${host}/you`;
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

/** Why a profile URL does not suit its network, or null when it does (same rules and wording as the API). */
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

// --- profiles ---------------------------------------------------------------------------------------------------

/** The address of a mailto: URL (what the email field shows). */
export function emailFromUrl(url: string): string {
  return url.replace(/^mailto:/i, '');
}

/** A profile as saved: trimmed, empty label/handle left out, email stored as mailto:. */
export function cleanProfile(profile: SocialProfile): SocialProfile {
  let url = String(profile.url ?? '').trim();
  if (profile.network === 'email' && url && !/^mailto:/i.test(url)) url = `mailto:${url}`;
  const out: SocialProfile = { network: profile.network, url };
  const label = profile.label?.trim();
  const handle = profile.handle?.trim();
  if (label) out.label = label;
  if (handle) out.handle = handle;
  return out;
}

/** Problems by profile index (and `count` when there are too many); empty when the list can be saved. */
export function validateSocial(profiles: readonly SocialProfile[]): Record<number, string> & { count?: string } {
  const errors: Record<number, string> & { count?: string } = {};
  profiles.forEach((p, i) => {
    const clean = cleanProfile(p);
    if (!clean.url) errors[i] = 'Add the profile URL';
    else {
      const problem = socialUrlProblem(clean.network, clean.url);
      if (problem) errors[i] = problem;
    }
  });
  if (profiles.length > MAX_SOCIAL) errors.count = `Up to ${MAX_SOCIAL} profiles; remove ${profiles.length - MAX_SOCIAL}.`;
  return errors;
}

/** Move one entry; out-of-range moves change nothing. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// --- sharing ----------------------------------------------------------------------------------------------------

/** The stored sharing options with the defaults filled in. */
export function resolveSharing(sharing: SiteSharing | null | undefined): SharingDraft {
  const s = sharing ?? {};
  return {
    networks: Array.isArray(s.networks) ? s.networks.filter((n) => (SHARE_NETWORKS as readonly string[]).includes(n)) : [...DEFAULT_SHARING.networks],
    enabled_on: Array.isArray(s.enabled_on) ? s.enabled_on.filter((k) => (SHARE_KINDS as readonly string[]).includes(k)) : [...DEFAULT_SHARING.enabled_on],
    via: typeof s.via === 'string' ? s.via : '',
  };
}

/** Sharing as saved: `via` trimmed, null when empty. */
export function cleanSharing(draft: SharingDraft): { networks: ShareNetwork[]; enabled_on: ShareKind[]; via: string | null } {
  const via = draft.via.trim();
  return { networks: [...draft.networks], enabled_on: [...draft.enabled_on], via: via || null };
}

/** Turn a share network on (added at the end) or off. */
export function toggleShareNetwork(networks: readonly ShareNetwork[], network: ShareNetwork): ShareNetwork[] {
  return networks.includes(network) ? networks.filter((n) => n !== network) : [...networks, network];
}

/** Why a via handle is not an X handle, or null (empty is fine). */
export function viaProblem(via: string): string | null {
  const v = via.trim();
  if (!v) return null;
  return /^@?[A-Za-z0-9_]{1,15}$/.test(v) ? null : 'An X handle, e.g. @loomwork (letters, numbers and _, up to 15)';
}

// --- saving -----------------------------------------------------------------------------------------------------

/** The whole site object with only `social` and `sharing` replaced (the endpoint replaces the site). */
export function mergeSocialIntoSite<T extends Record<string, unknown>>(
  site: T,
  social: readonly SocialProfile[],
  sharing: SharingDraft
): T & { social: SocialProfile[]; sharing: ReturnType<typeof cleanSharing> } {
  return { ...site, social: social.map(cleanProfile), sharing: cleanSharing(sharing) };
}

export interface SocialErrors {
  messages: string[];
  /** Inline URL (or other field) problems by profile index */
  profiles: Record<number, string>;
  via: string | null;
}

/** Turn an API error body (422 `details.errors`, keyed e.g. `social.1.url` or `sharing.via`) into messages. */
export function socialErrorsFromResponse(body: unknown): SocialErrors {
  const out: SocialErrors = { messages: [], profiles: {}, via: null };
  const b = (body ?? {}) as { details?: Record<string, unknown>; message?: string; error?: string };
  const details = (b.details ?? {}) as Record<string, unknown>;
  const errors = (details.errors && typeof details.errors === 'object' ? details.errors : details) as Record<string, unknown>;
  for (const [key, value] of Object.entries(errors)) {
    const message = ([] as unknown[]).concat(value).map(String).join(', ');
    const profile = /^social\.(\d+)\.?(.*)$/.exec(key);
    if (profile) {
      const index = Number(profile[1]);
      out.profiles[index] = out.profiles[index] ? `${out.profiles[index]}, ${message}` : message;
      out.messages.push(`Profile ${index + 1}${profile[2] && profile[2] !== 'url' ? ` ${profile[2]}` : ''}: ${message}`);
    } else if (key === 'sharing.via') {
      out.via = message;
      out.messages.push(`Share via: ${message}`);
    } else if (key === 'social') out.messages.push(`Profiles: ${message}`);
    else if (key.startsWith('sharing')) out.messages.push(`Sharing${key.length > 7 ? ` ${key.slice(8)}` : ''}: ${message}`);
    else out.messages.push(`${key}: ${message}`);
  }
  if (!out.messages.length) {
    const fallback = b.message ?? b.error;
    if (fallback) out.messages.push(fallback);
  }
  return out;
}
