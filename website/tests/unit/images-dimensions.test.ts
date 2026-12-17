import { describe, expect, it } from 'vitest';
import { dimensionsFor } from '../../src/lib/images';

describe('dimensionsFor', () => {
  it('finds a generated graphic by its file name, including CMS media URLs with an id prefix', () => {
    expect(dimensionsFor('/images/hero/hero-light.webp')).toEqual({ width: 1600, height: 1000 });
    expect(dimensionsFor('http://localhost:10170/devstoreaccount1/media/x/imported/96a34002-36e9-4330-ba80-3510e70c6a52-hero-dark.webp')).toEqual({ width: 1600, height: 1000 });
  });

  it('returns null for unknown or empty URLs', () => {
    expect(dimensionsFor('https://cdn.example/other.jpg')).toBeNull();
    expect(dimensionsFor(null)).toBeNull();
  });
});
