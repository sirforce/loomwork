/**
 * Embedded media metadata (spec 063 §1): records from credits.json / generated.json, stamping with ExifTool,
 * privacy stripping, and the check that every committed media file carries its metadata.
 */
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listSets, SAMPLES_DIR } from '../lib/pack.mjs';
import { loadSharp } from '../lib/media.mjs';
import {
  LOOMWORK,
  checkFile,
  checkSet,
  checkWebsite,
  closeExiftool,
  loomworkRecord,
  photoRecord,
  readMetadata,
  setRecords,
  stampFile,
  STAMPABLE,
  websiteRecords,
} from '../lib/metadata.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'loomwork-metadata-'));
after(async () => {
  fs.rmSync(tmp, { recursive: true, force: true });
  await closeExiftool();
});

const PHOTO_CREDIT = {
  file: 'harbor.jpg',
  title: 'Boats in a harbour at dawn',
  creator: 'Ada Example',
  creator_url: 'https://photos.example/ada',
  license: 'cc0',
  license_name: 'CC0 1.0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  source_url: 'https://photos.example/harbor',
  provider: 'flickr',
  alt: 'Fishing boats moored in a calm harbour',
};

/** A JPEG with the kind of EXIF a phone camera leaves behind: GPS, serial number, owner. */
async function cameraJpeg(file) {
  const sharp = await loadSharp();
  await sharp({ create: { width: 64, height: 48, channels: 3, background: '#336699' } }).jpeg().toFile(file);
  const { exiftool } = await import('exiftool-vendored');
  await exiftool.write(
    file,
    {},
    {
      writeArgs: [
        '-overwrite_original',
        '-GPSLatitude=51.5', '-GPSLatitudeRef=N', '-GPSLongitude=0.12', '-GPSLongitudeRef=W',
        '-SerialNumber=CAM-0042', '-OwnerName=Jane Private', '-Artist=Jane Private', '-Make=ExampleCam', '-Model=X100',
        '-XMP-iptcExt:LocationShownCity=Somewhere',
      ],
    }
  );
}

describe('records', () => {
  test('Loomwork-made media carries Loomwork as creator, credit, copyright and licensor', () => {
    const r = loomworkRecord({ file: 'og-home.png', alt: 'Ember & Oak: coffee from bean to cup', license: 'cc0', fictional: true });
    assert.equal(r.ours, true);
    assert.equal(r.creator, 'Loomwork');
    assert.equal(r.credit, 'Loomwork (loomwork.link)');
    assert.equal(r.copyright, '© 2026 Brent Ferree / Loomwork');
    assert.equal(r.web_statement, 'https://www.loomwork.link');
    assert.equal(r.licensor_url, 'https://www.loomwork.link');
    assert.equal(r.license, 'CC0 1.0');
    assert.equal(r.license_url, 'https://creativecommons.org/publicdomain/zero/1.0/');
    assert.equal(r.description, 'Ember & Oak: coffee from bean to cup');
    assert.match(r.usage_terms, /fictional/i, 'a fictional set says so; nothing claims the business is real');
    assert.equal(LOOMWORK.credit, r.credit);
  });

  test('a real site (fictional: false) does not call itself fictional', () => {
    const r = loomworkRecord({ file: 'hero.webp', alt: 'A content model', license: 'cc0', fictional: false });
    assert.doesNotMatch(r.usage_terms, /fictional/i);
  });

  test('third-party photos keep their real creator, source and licence, never Loomwork', () => {
    const r = photoRecord(PHOTO_CREDIT);
    assert.equal(r.ours, false);
    assert.equal(r.creator, 'Ada Example');
    assert.equal(r.creator_url, 'https://photos.example/ada');
    assert.equal(r.license, 'CC0 1.0');
    assert.equal(r.source, 'https://photos.example/harbor');
    assert.equal(r.acquire_license_page, 'https://photos.example/harbor');
    assert.equal(r.title, 'Boats in a harbour at dawn');
    assert.equal(r.description, 'Fishing boats moored in a calm harbour');
    for (const v of Object.values(r)) if (typeof v === 'string') assert.doesNotMatch(v, /loomwork/i, `photo metadata mentions Loomwork: ${v}`);
    assert.match(r.copyright, /public domain/i);
  });

  test('an unknown photographer is not invented, and public-domain photos say so', () => {
    const r = photoRecord({ ...PHOTO_CREDIT, creator: 'Unknown', creator_url: null, license: 'pdm', license_name: 'Public Domain Mark 1.0', license_url: 'https://creativecommons.org/publicdomain/mark/1.0/' });
    assert.equal(r.creator, null);
    assert.match(r.credit, /unknown/i);
    assert.match(r.copyright, /public domain/i);
    assert.equal(r.license, 'Public Domain Mark 1.0');
  });

  for (const slug of listSets()) {
    test(`${slug}: every photo is credited to its photographer, every other file to Loomwork`, () => {
      const records = setRecords(slug);
      const creditsFile = path.join(SAMPLES_DIR, slug, 'media', 'credits.json');
      const credits = fs.existsSync(creditsFile) ? JSON.parse(fs.readFileSync(creditsFile, 'utf8')) : [];
      for (const c of credits) {
        const r = records.get(c.file);
        assert.ok(r, `${c.file} has no record`);
        assert.equal(r.ours, false, `${c.file} is a third-party photo`);
        assert.notEqual(r.creator, 'Loomwork');
        assert.doesNotMatch(`${r.creator} ${r.credit} ${r.copyright}`, /loomwork/i);
      }
      for (const [file, r] of records) if (!credits.some((c) => c.file === file)) assert.equal(r.creator, 'Loomwork', file);
    });
  }

  test('www images are Loomwork-made, described by their alt text, under the website licence', () => {
    const records = websiteRecords();
    assert.ok(records.size > 50);
    const hero = [...records.entries()].find(([f]) => f.endsWith('hero/hero-light.webp'))?.[1];
    assert.ok(hero, 'hero-light.webp has a record');
    assert.equal(hero.creator, 'Loomwork');
    assert.ok(hero.description && hero.description.length > 10);
    assert.equal(hero.license, 'AGPL-3.0-only');
  });
});

describe('stamping', () => {
  test('a JPEG is stamped and read back, and camera GPS, serial and owner data are removed', async () => {
    const file = path.join(tmp, 'camera.jpg');
    await cameraJpeg(file);
    const before = await readMetadata(file);
    assert.ok(Object.keys(before).some((k) => /GPS/.test(k)), 'the fixture has GPS to begin with');

    const result = await stampFile(file, photoRecord(PHOTO_CREDIT));
    assert.equal(result, 'stamped');
    const tags = await readMetadata(file);
    assert.equal(tags['XMP-dc:Creator'], 'Ada Example');
    assert.equal(tags['XMP-dc:Title'], 'Boats in a harbour at dawn');
    assert.equal(tags['XMP-dc:Description'], 'Fishing boats moored in a calm harbour');
    assert.equal(tags['IPTC:By-line'], 'Ada Example');
    assert.match(tags['XMP-photoshop:Credit'], /Ada Example/);
    assert.equal(tags['XMP-xmpRights:WebStatement'], 'https://creativecommons.org/publicdomain/zero/1.0/');
    assert.equal(tags['XMP-plus:LicensorURL'], 'https://photos.example/harbor');
    for (const k of Object.keys(tags)) {
      assert.doesNotMatch(k, /GPS|Serial|Owner|^IFD0:(Artist|Make|Model)|Location/, `still has ${k}`);
    }
    assert.deepEqual(await checkFile(file, photoRecord(PHOTO_CREDIT)), []);
  });

  test('stamping is idempotent: a second run leaves the bytes alone', async () => {
    const file = path.join(tmp, 'again.jpg');
    await cameraJpeg(file);
    const record = loomworkRecord({ file: 'again.jpg', alt: 'A blue square', license: 'cc0', fictional: true });
    assert.equal(await stampFile(file, record), 'stamped');
    const first = fs.readFileSync(file);
    assert.equal(await stampFile(file, record), 'unchanged');
    assert.ok(first.equals(fs.readFileSync(file)));
  });

  test('PNG and WebP get XMP (IPTC Core) metadata', async () => {
    const sharp = await loadSharp();
    const record = loomworkRecord({ file: 'x', alt: 'A generated tile', license: 'cc0', fictional: true });
    for (const ext of ['png', 'webp']) {
      const file = path.join(tmp, `tile.${ext}`);
      await sharp({ create: { width: 32, height: 32, channels: 4, background: '#ff8800' } })[ext]().toFile(file);
      assert.equal(await stampFile(file, record), 'stamped');
      const tags = await readMetadata(file);
      assert.equal(tags['XMP-dc:Creator'], 'Loomwork', ext);
      assert.equal(tags['XMP-photoshop:Credit'], 'Loomwork (loomwork.link)', ext);
      assert.equal(tags['XMP-dc:Rights'], '© 2026 Brent Ferree / Loomwork', ext);
      assert.deepEqual(await checkFile(file, record), [], ext);
    }
  });

  test('checkFile reports missing metadata and GPS', async () => {
    const file = path.join(tmp, 'unstamped.jpg');
    await cameraJpeg(file);
    const problems = await checkFile(file, photoRecord(PHOTO_CREDIT));
    assert.ok(problems.some((p) => /metadata/i.test(p)), problems.join('; '));
    assert.ok(problems.some((p) => /GPS/.test(p)), problems.join('; '));
  });

  test('stampable formats are images, MP4/M4A/WebM and PDF', () => {
    for (const ext of ['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.m4a', '.webm', '.pdf']) assert.ok(STAMPABLE.has(ext), ext);
    for (const ext of ['.svg', '.zip', '.gif']) assert.ok(!STAMPABLE.has(ext), ext);
  });
});

describe('committed media carry their metadata (pack check)', () => {
  for (const slug of listSets()) {
    test(`${slug}: every media file has its metadata and no GPS`, async () => {
      assert.deepEqual(await checkSet(slug), []);
    });
  }
  test('www: every image in website/public/images has its metadata and no GPS', async () => {
    assert.deepEqual(await checkWebsite(), []);
  });
});

describe('packages carry credit and licence per media file (imported into the media library)', () => {
  test('a photo carries its photographer, a generated file Loomwork', async () => {
    const { buildPack } = await import('../lib/pack.mjs');
    const { pkg } = buildPack('ember-and-oak', { inlineMedia: false, exportedAt: '2026-12-16T00:00:00.000Z' });
    const credits = JSON.parse(fs.readFileSync(path.join(SAMPLES_DIR, 'ember-and-oak', 'media', 'credits.json'), 'utf8'));
    const photo = pkg.media.find((m) => m.filename === credits.find((c) => c.creator !== 'Unknown').file);
    const c = credits.find((x) => x.file === photo.filename);
    assert.equal(photo.creator, c.creator);
    assert.equal(photo.license, c.license_name);
    assert.equal(photo.license_url, c.license_url);
    assert.equal(photo.acquire_license_page, c.source_url);
    assert.match(photo.credit, new RegExp(c.creator));
    const logo = pkg.media.find((m) => m.filename === 'logo.png');
    assert.equal(logo.creator, 'Loomwork');
    assert.equal(logo.credit, 'Loomwork (loomwork.link)');
    assert.equal(logo.license, 'CC0 1.0');
    for (const m of pkg.media) assert.ok(m.credit, `${m.filename} has a credit line`);
  });
});
