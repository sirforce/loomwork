/**
 * Spec 063: credit and licence fields on media records (API output, edits, packages).
 */
import { describe, it, expect } from 'vitest';
import type { Media } from '@prisma/client';
import { formatMediaDetail, formatMediaListItem } from '../../../src/modules/media/media.types.js';
import { creditsData, creditsFromPackage, mediaCreditsSchema } from '../../../src/modules/media/media-credits.js';

const row: Media = {
  id: 'm1',
  filename: 'beans.jpg',
  mimeType: 'image/jpeg',
  size: 1000,
  url: 'https://cdn.example/beans.jpg',
  storageKey: 'org/beans.jpg',
  width: 1600,
  height: 1067,
  duration: null,
  metadata: { alt: 'Beans' },
  credit: 'Photo: Ada Example (CC0 1.0), via Flickr',
  creator: 'Ada Example',
  creatorUrl: 'https://photos.example/ada',
  license: 'CC0 1.0',
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  acquireLicensePage: 'https://photos.example/beans',
  organizationId: 'org',
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  deletedAt: null,
};

const CREDITS = {
  credit: 'Photo: Ada Example (CC0 1.0), via Flickr',
  creator: 'Ada Example',
  creator_url: 'https://photos.example/ada',
  license: 'CC0 1.0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  acquire_license_page: 'https://photos.example/beans',
};

describe('media credit fields', () => {
  it('are part of list and detail responses (snake_case)', () => {
    expect(formatMediaListItem(row)).toMatchObject(CREDITS);
    expect(formatMediaDetail(row)).toMatchObject(CREDITS);
    expect(formatMediaListItem({ ...row, credit: null, creator: null, creatorUrl: null, license: null, licenseUrl: null, acquireLicensePage: null })).toMatchObject({
      credit: null,
      creator: null,
      creator_url: null,
      license: null,
      license_url: null,
      acquire_license_page: null,
    });
  });

  it('accept partial edits; empty strings clear a field; URLs must be http(s)', () => {
    expect(creditsData(mediaCreditsSchema.parse({ credit: ' Loomwork (loomwork.link) ', license_url: '' }))).toEqual({ credit: 'Loomwork (loomwork.link)', licenseUrl: null });
    expect(mediaCreditsSchema.safeParse({ creator_url: 'javascript:alert(1)' }).success).toBe(false);
    expect(mediaCreditsSchema.safeParse({ acquire_license_page: 'ftp://x.example' }).success).toBe(false);
    expect(mediaCreditsSchema.safeParse({ credit: 'x'.repeat(501) }).success).toBe(false);
    expect(mediaCreditsSchema.safeParse({ filename: 'other.jpg' }).success).toBe(false);
    expect(mediaCreditsSchema.safeParse({}).success).toBe(false);
  });

  it('come from a package media entry, ignoring missing or invalid values', () => {
    expect(creditsFromPackage({ ...CREDITS })).toEqual({
      credit: CREDITS.credit,
      creator: 'Ada Example',
      creatorUrl: 'https://photos.example/ada',
      license: 'CC0 1.0',
      licenseUrl: CREDITS.license_url,
      acquireLicensePage: CREDITS.acquire_license_page,
    });
    expect(creditsFromPackage({ credit: 'X', creator_url: 'javascript:x', license: 5 })).toEqual({
      credit: 'X',
      creator: null,
      creatorUrl: null,
      license: null,
      licenseUrl: null,
      acquireLicensePage: null,
    });
    expect(creditsFromPackage({})).toEqual({ credit: null, creator: null, creatorUrl: null, license: null, licenseUrl: null, acquireLicensePage: null });
  });
});
