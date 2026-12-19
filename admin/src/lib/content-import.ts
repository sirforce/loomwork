/** Importing a site from a blog export file (spec 074): what the API answers, and how the report is worded. */

export interface ImportReport {
  site: { title: string; host: string };
  counts: { posts: number; pages: number; media: number; authors: number; categories: number; tags: number };
  skipped: { comments: number; trashed: number; other_types: Record<string, number>; media_on_other_hosts: number; media_over_limit: number; cannot_import: number };
  statuses: Record<string, number>;
  with_password: number;
  authors: Array<{ login: string; name: string; email: string | null; posts: number; match: { slug: string; name: string } | null }>;
  already_imported: number;
  slug_conflicts: { count: number; first: Array<{ type: 'post' | 'page'; title: string; slug: string; becomes: string }> };
  shortcodes: Record<string, number>;
  captions_converted: number;
  embeds_removed: number;
  media: { to_fetch: number; other_hosts: string[] };
  redirects: { to_create: number; without_a_path: number; address_in_use: number; first: Array<{ from: string; to: string }> };
  problems: { count: number; first: Array<{ type: string; source_id: string; title: string; reason: string }> };
}

export type ImportStatus = 'ready' | 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';

export interface ContentImport {
  id: string;
  status: ImportStatus;
  file_name: string | null;
  file_bytes: number;
  site: { title: string | null; host: string };
  report: ImportReport;
  options: { status: 'draft' | 'keep'; authors: Record<string, string | null>; media: boolean; redirects: boolean } | null;
  progress: { total: number; processed: number; percent: number; created: number; updated: number; skipped: number; failed: number; redirects: number };
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface ImportItem {
  id: string;
  kind: 'author' | 'category' | 'tag' | 'media' | 'post' | 'page';
  source_id: string;
  title: string | null;
  status: 'pending' | 'done' | 'skipped' | 'failed';
  action: 'created' | 'updated' | null;
  message: string | null;
}

export const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/** What will be brought in, as lines for the report */
export function willImport(report: ImportReport): string[] {
  const c = report.counts;
  return [
    [c.posts, n(c.posts, 'post')],
    [c.pages, n(c.pages, 'page')],
    [c.media, n(c.media, 'media file')],
    [c.authors, n(c.authors, 'author')],
    [c.categories, n(c.categories, 'category', 'categories')],
    [c.tags, n(c.tags, 'tag')],
  ]
    .filter(([count]) => (count as number) > 0)
    .map(([, text]) => text as string);
}

/** What will be left out or changed, each with its reason */
export function notes(report: ImportReport): string[] {
  const s = report.skipped;
  const out: string[] = [];
  if (report.already_imported) out.push(`${n(report.already_imported, 'item')} ${report.already_imported === 1 ? 'was' : 'were'} imported from this site before and will be updated, not added again.`);
  if (s.comments) out.push(`${n(s.comments, 'comment')} will not be imported. Loomwork has no comments.`);
  if (s.trashed) out.push(`${n(s.trashed, 'item')} in the old site's trash will not be imported.`);
  const other = Object.entries(s.other_types).sort((a, b) => b[1] - a[1]);
  if (other.length) out.push(`Not content, and left out: ${other.map(([type, count]) => `${count.toLocaleString('en-US')} × ${type}`).join(', ')}.`);
  if (report.with_password) out.push(`${n(report.with_password, 'item')} had a password on the old site and will be ${report.with_password === 1 ? 'a draft' : 'drafts'} here.`);
  if (s.media_on_other_hosts) out.push(`${n(s.media_on_other_hosts, 'file')} on other hosts${report.media.other_hosts.length ? ` (${report.media.other_hosts.slice(0, 5).join(', ')})` : ''} will not be fetched. Files are fetched only from ${report.site.host}.`);
  if (s.media_over_limit) out.push(`${n(s.media_over_limit, 'file')} over the limit of 5,000 files an import will not be fetched.`);
  if (report.embeds_removed) out.push(`${n(report.embeds_removed, 'embed')} (frames, scripts) will be removed from the text.`);
  if (report.captions_converted) out.push(`${n(report.captions_converted, 'image caption')} will become ${report.captions_converted === 1 ? 'a figure with a caption' : 'figures with captions'}.`);
  const codes = Object.entries(report.shortcodes).sort((a, b) => b[1] - a[1]);
  if (codes.length) out.push(`Shortcodes will stay in the text as they are written: ${codes.slice(0, 12).map(([name, count]) => `[${name}] × ${count.toLocaleString('en-US')}`).join(', ')}.`);
  if (report.redirects.to_create) out.push(`${n(report.redirects.to_create, 'redirect')} from old addresses will be made.`);
  if (report.redirects.address_in_use) out.push(`${n(report.redirects.address_in_use, 'old address', 'old addresses')} ${report.redirects.address_in_use === 1 ? 'is' : 'are'} in use here (by other content, or by a redirect someone made) and will be left as ${report.redirects.address_in_use === 1 ? 'it is' : 'they are'}.`);
  if (report.redirects.without_a_path) out.push(`${n(report.redirects.without_a_path, 'item')} had an old address that cannot be redirected (no path, only "?p=").`);
  return out;
}

export const fileSize = (bytes: number): string => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export const STATUS_WORDS: Record<ImportStatus, string> = {
  ready: 'Ready to start',
  queued: 'Waiting to start',
  running: 'Importing',
  completed: 'Finished',
  cancelled: 'Cancelled',
  failed: 'Stopped',
};

/** Whether a file can be sent at all, before anything is uploaded */
export function fileProblem(file: { name: string; size: number }): string | null {
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_IMPORT_BYTES) return `This file is ${fileSize(file.size)}. The most an import takes is 100 MB: split the export (by date or by author) and import the parts.`;
  if (!/\.xml$/i.test(file.name)) return 'Choose the export file itself: an .xml file. If you have a .zip, open it first.';
  return null;
}
