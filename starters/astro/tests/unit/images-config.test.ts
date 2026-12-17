/**
 * LOOMWORK_IMAGES_UNOPTIMIZED: media the server can't reach (e.g. the local showcase, where media is on the host's
 * localhost) is served straight from storage, without Astro's image endpoint. Production keeps optimisation.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { imageConfig } from '../../src/integrations/images.mjs';
import Img from '../../src/components/Img.astro';

describe('imageConfig', () => {
  it('optimises remote media from the allowed origins by default', () => {
    const c = imageConfig({ LOOMWORK_MEDIA_ORIGINS: 'http://localhost:10170, https://media.example.com' });
    expect(c.image.service).toBeUndefined();
    expect(c.image.remotePatterns).toEqual([
      { protocol: 'http', hostname: 'localhost', port: '10170' },
      { protocol: 'https', hostname: 'media.example.com' },
    ]);
    expect(c.vite.define['import.meta.env.LOOMWORK_IMAGES_UNOPTIMIZED']).toBe('"false"');
  });

  it('falls back to the API origin', () => {
    expect(imageConfig({ LOOMWORK_API_URL: 'https://cms.example.com' }).image.remotePatterns).toEqual([{ protocol: 'https', hostname: 'cms.example.com' }]);
  });

  it('LOOMWORK_IMAGES_UNOPTIMIZED=true: the passthrough service and plain <img> tags', () => {
    const c = imageConfig({ LOOMWORK_IMAGES_UNOPTIMIZED: 'true', LOOMWORK_MEDIA_ORIGINS: 'http://localhost:10170' });
    expect(c.image.service?.entrypoint).toBe('astro/assets/services/noop');
    expect(c.vite.define['import.meta.env.LOOMWORK_IMAGES_UNOPTIMIZED']).toBe('"true"');
  });
});

describe('<Img>', () => {
  afterEach(() => vi.unstubAllEnvs());
  const image = { src: 'http://localhost:10170/media/a.jpg', alt: 'A', width: 1200, height: 800 };

  it('unoptimised: the original URL, never /_image', async () => {
    vi.stubEnv('LOOMWORK_IMAGES_UNOPTIMIZED', 'true');
    const container = await AstroContainer.create();
    const out = await container.renderToString(Img, { props: { image } });
    expect(out).toContain('src="http://localhost:10170/media/a.jpg"');
    expect(out).not.toContain('/_image');
    expect(out).toContain('width="1200"');
  });
});
