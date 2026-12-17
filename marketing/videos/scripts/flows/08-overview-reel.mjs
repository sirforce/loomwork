/**
 * 08 · Overview reel: the best moments of 01–07, cut from their recordings (the highlights each flow marks),
 * with a caption per moment and the Loomwork end card. Nothing is recorded for this one: run 01–07 first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const video = {
  id: '08',
  dir: '08-overview-reel',
  slug: 'overview-reel',
  kicker: 'Loomwork in 80 seconds',
  title: 'One CMS behind seven very different sites',
  subtitle: 'Pages, posts, forms, shopping, theming, media and an audit trail: self-hosted and open source.',
};

/** [video dir, highlight label, seconds, caption, { tail }] */
const CUTS = [
  ['01-edit-page', 'Edit the headline', 6, 'Edit a page — typed fields, autosave'],
  ['01-edit-page', 'The site updates', 5, 'Save, and the site refreshes itself'],
  ['02-blogging', 'Write', 5.5, 'Write in a rich-text editor'],
  ['02-blogging', 'Share bar', 4, 'Share links with no tracking scripts'],
  ['02-blogging', 'Lightbox', 4, 'Images open in a lightbox'],
  ['03-forms', 'Form builder', 6, 'Build forms by drag and drop'],
  ['03-forms', 'Pipeline', 6, 'Branch, assign and notify every entry'],
  ['03-forms', 'Fill the form', 6, 'Multi-step forms with live calculations', { tail: true }],
  ['03-forms', 'Inbox', 5, 'Entries arrive scored, tagged and assigned'],
  ['04-shopping', 'Shop', 7, 'Variants, stock and a cart on the site'],
  ['04-shopping', 'Commerce settings', 4, 'Hosted checkout; card data never touches the CMS'],
  ['05-site-settings', 'Theme presets', 6, 'Theme the site with a live preview'],
  ['05-site-settings', 'Contrast fix', 5, 'Contrast checked against WCAG AA, fixed in a click'],
  ['06-media', 'Gallery', 5, 'Galleries from the media library'],
  ['07-trust-operations', 'Audit log', 5, 'An audit trail of every change, never the values'],
  ['07-trust-operations', 'Demo visitor', 4.5, 'A read-only demo login with personal data masked'],
];

export function reel(workRoot) {
  const segments = [];
  const captions = [];
  const cursor = [];
  let t = 0;
  for (const [dir, label, secs, text, opts = {}] of CUTS) {
    const file = resolve(workRoot, dir, 'timeline.json');
    const master = resolve(workRoot, dir, 'master.mp4');
    if (!existsSync(file) || !existsSync(master))
      throw new Error(`record ${dir} first (no ${existsSync(file) ? 'master.mp4' : 'timeline.json'})`);
    const tl = JSON.parse(readFileSync(file, 'utf8'));
    const h = tl.highlights.find((x) => x.label === label);
    if (!h) throw new Error(`${dir}: no highlight "${label}"`);
    const end = h.end ?? tl.duration;
    const start = opts.tail ? Math.max(h.start, end - secs) : h.start;
    const stop = Math.min(end, start + secs);
    segments.push({ master, start, end: stop });
    captions.push({ start: t, end: t + (stop - start), text, min: 0 });
    for (const c of tl.cursor ?? []) if (c.t >= start && c.t <= stop) cursor.push({ ...c, t: t + c.t - start });
    t += stop - start;
  }
  return { segments, captions, cursor };
}

export const posterAt = (captions) => captions[0].start + 1.5;
