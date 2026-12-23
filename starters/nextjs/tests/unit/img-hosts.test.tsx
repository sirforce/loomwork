import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Img } from '@/components/Img';
import { imageHostAllowed } from '@/lib/image-hosts';

describe('image hosts', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('matches a URL against the configured media origins the way next.config builds remotePatterns', () => {
    const origins = 'https://media.example.com, http://localhost:10160';
    expect(imageHostAllowed('https://media.example.com/a/b.jpg', origins)).toBe(true);
    expect(imageHostAllowed('http://localhost:10160/media/a.jpg', origins)).toBe(true);
    expect(imageHostAllowed('http://localhost:9999/media/a.jpg', origins)).toBe(false);
    expect(imageHostAllowed('http://media.example.com/a.jpg', origins)).toBe(false);
    expect(imageHostAllowed('https://elsewhere.example/a.jpg', origins)).toBe(false);
    expect(imageHostAllowed('https://elsewhere.example/a.jpg', '')).toBe(false);
    // Files the site serves itself need no entry
    expect(imageHostAllowed('/placeholder.jpg', '')).toBe(true);
    expect(imageHostAllowed('not a url', origins)).toBe(false);
  });

  it('serves an image from a host outside LOOMWORK_MEDIA_ORIGINS directly, so next/image does not throw', () => {
    vi.stubEnv('LOOMWORK_IMAGE_ORIGINS', 'https://media.example.com');
    const known = renderToStaticMarkup(<Img image={{ src: 'https://media.example.com/a.jpg', alt: 'A', width: 800, height: 600 }} />);
    expect(known).toContain('/_next/image?url=');
    const other = renderToStaticMarkup(<Img image={{ src: 'https://elsewhere.example/a.jpg', alt: 'B', width: 800, height: 600 }} />);
    expect(other).toContain('src="https://elsewhere.example/a.jpg"');
    expect(other).not.toContain('/_next/image');
  });
});
