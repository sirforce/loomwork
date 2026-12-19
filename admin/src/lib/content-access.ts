/** Who among a site's visitors may read an item (spec 073). */
export interface ContentAccess {
  mode: 'public' | 'restricted';
  tags: string[];
}

export const MAX_ACCESS_TAGS = 20;
/** Lower-case letters, digits, `-` and `_`, starting with a letter or digit, at most 50 long: as the API checks */
export const ACCESS_TAG = /^[a-z0-9][a-z0-9_-]{0,49}$/;

/** "Gold Members!" → "gold-members": what someone typed, as a tag */
export function accessTag(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_]+|-+$/g, '')
    .slice(0, 50);
}

export const sameAccess = (a: ContentAccess, b: ContentAccess): boolean =>
  a.mode === b.mode && a.tags.length === b.tags.length && a.tags.every((t, i) => t === b.tags[i]);

export const PUBLIC_ACCESS: ContentAccess = { mode: 'public', tags: [] };

export interface VisitorAccessStatus {
  configured: boolean;
  audience: string;
  secret: { hint: string; created_at: string } | null;
  previous: { hint: string; expires_at: string } | null;
  /** Only in the answer to making or rotating the secret */
  signing_secret?: string;
}
