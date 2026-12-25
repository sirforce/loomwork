/**
 * www's own content (samples/loomwork-site): the product videos are CMS media, described once in the `videos`
 * collection and placed on the home page (a `video` section), beside their features and on the /tour/ page.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLES_DIR, buildPack, mediaUrl } from '../lib/pack.mjs';
import { MEDIA_BUDGETS } from '../lib/media.mjs';

const slug = 'loomwork-site';
const dir = path.join(SAMPLES_DIR, slug);
const read = (p) => JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8'));
const TOPICS = ['overview-reel', 'edit-page', 'blogging', 'forms', 'shopping', 'site-settings', 'media', 'trust-operations', 'content-model', 'form-endings-uploads', 'version-history', 'schedule-publish', 'preview-links'];
/** The videos added after the first eight (17 December 2026), with the day each was added. */
const ADDED_LATER = { 'content-model': '2026-12-24', 'form-endings-uploads': '2026-12-24', 'version-history': '2026-12-25', 'schedule-publish': '2026-12-25', 'preview-links': '2026-12-25' };
/** Which feature (features collection) shows which video on /features/. */
const FEATURE_VIDEOS = {
  'admin-ui': 'edit-page',
  'content-modeling': 'content-model',
  publishing: 'version-history',
  forms: 'forms',
  commerce: 'shopping',
  seo: 'site-settings',
  media: 'media',
  operations: 'trust-operations',
};

describe('loomwork-site: video files', () => {
  const generated = read('media/generated.json');
  const files = fs.readdirSync(path.join(dir, 'media'));

  for (const topic of TOPICS) {
    test(`${topic}: a 1280×720 web cut within the video budget, with a poster, both described in generated.json`, () => {
      const video = `video-${topic}.mp4`;
      const poster = `video-${topic}-poster.jpg`;
      assert.ok(files.includes(video) && files.includes(poster), `${video} and ${poster}`);
      assert.ok(fs.statSync(path.join(dir, 'media', video)).size <= MEDIA_BUDGETS.video, `${video} over 4 MB`);
      const g = generated.find((x) => x.file === video);
      assert.equal(g?.kind, 'video');
      assert.ok(g.duration > 30 && g.duration < 120, `${video}: duration ${g.duration}`);
      assert.equal(g.width, 1280);
      assert.equal(g.height, 720);
      assert.ok(g.alt && g.title, `${video}: alt and title`);
      assert.equal(generated.find((x) => x.file === poster)?.kind, 'video-poster');
    });
  }

  test('only the 16:9 cuts: no square or vertical copies on the website', () => {
    assert.deepEqual(files.filter((f) => /1x1|9x16/.test(f)), []);
  });
});

describe('loomwork-site: video media records', () => {
  const { pkg, errors } = buildPack(slug);

  test('the package builds without errors', () => assert.deepEqual(errors, []));

  test('videos carry their duration, width and height into the media library', () => {
    for (const topic of TOPICS) {
      const m = pkg.media.find((x) => x.filename === `video-${topic}.mp4`);
      assert.equal(m?.mime_type, 'video/mp4');
      assert.ok(m.duration > 0, `${topic}: duration`);
      assert.equal(m.width, 1280, `${topic}: width`);
      assert.equal(m.height, 720, `${topic}: height`);
      assert.ok(m.credit && m.license, `${topic}: credit and licence`);
    }
  });
});

describe('loomwork-site: the videos collection', () => {
  const schema = read('content/schema.json');
  const videos = read('content/items/videos.json');
  const generated = read('media/generated.json');
  const { pkg } = buildPack(slug);
  const refOf = (collection, id) => pkg.collection_items.find((i) => i.collection === collection && i.versions[0].fields.slug === id)?.ref;

  test('is the last collection, so the numbers of existing items never change', () => {
    assert.equal(schema.collections.at(-1).key, 'videos');
  });

  test('has one item per video, with its own media, poster, duration, upload date and transcript', () => {
    assert.deepEqual(videos.map((v) => v.fields.slug), TOPICS);
    for (const { fields: f } of videos) {
      assert.equal(f.video, `media:video-${f.slug}.mp4`);
      assert.equal(f.poster, `media:video-${f.slug}-poster.jpg`);
      assert.equal(f.duration, generated.find((g) => g.file === `video-${f.slug}.mp4`).duration, `${f.slug}: duration`);
      assert.equal(f.upload_date, ADDED_LATER[f.slug] ?? '2026-12-17');
      assert.ok(f.title && f.caption && f.description && f.poster_alt, `${f.slug}: texts`);
      assert.ok(f.transcript.split('\n').length >= 5, `${f.slug}: transcript`);
    }
  });

  test('the home page shows the overview reel in a video section near the top', () => {
    const home = pkg.pages.find((p) => p.slug === 'home').versions[0].fields.sections;
    const i = home.findIndex((s) => s.type === 'video');
    assert.ok(i >= 0 && i <= 1, `video section at ${i}`);
    assert.equal(home[i].fields.video, refOf('videos', 'overview-reel'));
    assert.equal(home[i].fields.link_url, '/tour/');
  });

  test('each feature video sits on its feature', () => {
    for (const [feature, video] of Object.entries(FEATURE_VIDEOS)) {
      const item = pkg.collection_items.find((i) => i.collection === 'features' && i.versions[0].fields.slug === feature);
      assert.equal(item?.versions[0].fields.video, refOf('videos', video), feature);
    }
  });

  test('the tour page lists every video', () => {
    const tour = pkg.pages.find((p) => p.slug === 'tour');
    assert.equal(tour?.page_type, 'landing-page');
    const sections = tour.versions[0].fields.sections;
    assert.ok(sections.some((s) => s.type === 'collection_list' && s.fields.collection === 'videos'));
  });

  test('video files are referenced through the package media', () => {
    const urls = new Set(pkg.media.map((m) => m.url));
    for (const item of pkg.collection_items.filter((i) => i.collection === 'videos')) {
      const f = item.versions[0].fields;
      assert.ok(urls.has(f.video) && urls.has(f.poster), f.slug);
      assert.equal(f.video, mediaUrl(slug, `video-${f.slug}.mp4`));
    }
  });
});
