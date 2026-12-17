import { describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { handleRevalidate } from '../../src/lib/cms/revalidate';
import { CmsUnavailableError } from '../../src/lib/cms/cache';
import { unavailablePage } from '../../src/lib/cms/unavailable';
import { preflight } from '../../src/lib/cms/preflight';
import { fieldImages, fieldVideos, sitemapIndexXml, urlsetXml } from '../../src/lib/sitemap';
import { signWebhook } from '../../src/lib/loomwork/site';

describe('revalidation webhook', () => {
  const body = JSON.stringify({ event: 'page.published', data: { slug: 'home', page_type: 'home' } });
  const req = (headers: Record<string, string>, b = body) => new Request('https://www.loomwork.link/api/revalidate', { method: 'POST', body: b, headers });

  it('clears the cache on a correctly signed request', async () => {
    const invalidate = vi.fn();
    const res = await handleRevalidate(req(signWebhook(body, 's3cret')), { secret: 's3cret', invalidate });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, event: 'page.published' });
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('rejects a bad signature, a missing secret and bad JSON without clearing', async () => {
    const invalidate = vi.fn();
    expect((await handleRevalidate(req(signWebhook(body, 'wrong')), { secret: 's3cret', invalidate })).status).toBe(401);
    expect((await handleRevalidate(req(signWebhook(body, 's3cret')), { secret: '', invalidate })).status).toBe(401);
    expect((await handleRevalidate(req(signWebhook('{', 's3cret'), '{'), { secret: 's3cret', invalidate })).status).toBe(400);
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe('CMS unavailable page', () => {
  it('is a loud, self-contained 503 that never caches', async () => {
    const res = unavailablePage(new CmsUnavailableError('page:home/home', new Error('connect ECONNREFUSED 10.0.0.1:3800')));
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    expect(html).toMatch(/<title>Content temporarily unavailable/);
    expect(html).toMatch(/noindex/);
    expect(html).not.toMatch(/10\.0\.0\.1/); // internals stay in the logs
  });
});

describe('build preflight', () => {
  it('skips when no CMS is configured', async () => {
    expect(await preflight({ apiUrl: '', token: '' })).toEqual({ ok: true, skipped: true, message: expect.stringMatching(/not set/) });
  });
  it('passes when the home page can be read', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { slug: 'home' } }), { status: 200 }));
    expect(await preflight({ apiUrl: 'https://api.example', token: 'cms_read_x', fetch })).toMatchObject({ ok: true, skipped: false });
    expect(fetch.mock.calls[0][0]).toBe('https://api.example/v2/pages/home/home/');
  });
  it('fails loudly when the CMS is unreachable or the key is wrong', async () => {
    const down = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    expect(await preflight({ apiUrl: 'https://api.example', token: 't', fetch: down })).toMatchObject({ ok: false, message: expect.stringMatching(/ECONNREFUSED/) });
    const denied = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }));
    expect(await preflight({ apiUrl: 'https://api.example', token: 't', fetch: denied })).toMatchObject({ ok: false, message: expect.stringMatching(/401/) });
  });
});

describe('sitemaps', () => {
  it('writes a sitemap index and a urlset with absolute, escaped URLs', () => {
    expect(sitemapIndexXml('https://www.loomwork.link', ['/sitemap-0.xml'])).toContain('<loc>https://www.loomwork.link/sitemap-0.xml</loc>');
    const xml = urlsetXml('https://www.loomwork.link', [{ path: '/' }, { path: '/blog/a&b/', lastmod: new Date('2026-12-16T00:00:00Z') }]);
    expect(xml).toContain('<loc>https://www.loomwork.link/</loc>');
    expect(xml).toContain('<loc>https://www.loomwork.link/blog/a&amp;b/</loc><lastmod>2026-12-16</lastmod>');
  });

  it('adds image and video entries with their namespaces (spec 063)', () => {
    const xml = urlsetXml('https://www.loomwork.link', [
      {
        path: '/',
        images: [{ loc: '/images/hero/hero-light.webp', title: 'A content model' }, { loc: 'https://cdn.example/a&b.png' }],
        videos: [{ thumbnail_loc: '/images/poster.jpg', title: 'Tour', description: 'A <short> tour', content_loc: 'https://cdn.example/tour.mp4', duration: 12 }],
      },
    ]);
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(xml).toContain('xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"');
    expect(xml).toContain('<image:image><image:loc>https://www.loomwork.link/images/hero/hero-light.webp</image:loc><image:title>A content model</image:title></image:image>');
    expect(xml).toContain('<image:image><image:loc>https://cdn.example/a&amp;b.png</image:loc></image:image>');
    expect(xml).toContain(
      '<video:video><video:thumbnail_loc>https://www.loomwork.link/images/poster.jpg</video:thumbnail_loc><video:title>Tour</video:title><video:description>A &lt;short&gt; tour</video:description><video:content_loc>https://cdn.example/tour.mp4</video:content_loc><video:duration>12</video:duration></video:video>'
    );
  });

  it('finds the main images of a page: hero, image, screenshot and gallery fields (light and dark), once each', () => {
    const fields = {
      hero_image: 'https://cdn.example/hero-light.webp',
      hero_image_alt: 'The hero',
      hero_image_dark: 'https://cdn.example/hero-dark.webp',
      icon: 'https://cdn.example/icon.svg',
      sections: [
        { type: 'features', fields: { items: [{ title: 'A', image: 'https://cdn.example/a.webp', image_alt: 'Feature A' }, { image: { url: 'https://cdn.example/b.webp', alt: 'B' } }] } },
        { type: 'gallery', fields: { gallery: ['https://cdn.example/g1.jpg', 'https://cdn.example/hero-light.webp'], screenshot: 'https://cdn.example/s.jpg' } },
        { type: 'video', fields: { video_mp4: 'https://cdn.example/v.mp4', poster: 'https://cdn.example/p.jpg', caption: 'A clip', title: 'Clip' } },
      ],
    };
    expect(fieldImages(fields)).toEqual([
      { loc: 'https://cdn.example/hero-light.webp', title: 'The hero' },
      { loc: 'https://cdn.example/hero-dark.webp', title: null },
      { loc: 'https://cdn.example/a.webp', title: 'Feature A' },
      { loc: 'https://cdn.example/b.webp', title: 'B' },
      { loc: 'https://cdn.example/g1.jpg', title: null },
      { loc: 'https://cdn.example/s.jpg', title: null },
      { loc: 'https://cdn.example/p.jpg', title: null },
    ]);
    expect(fieldVideos(fields)).toEqual([
      { thumbnail_loc: 'https://cdn.example/p.jpg', title: 'Clip', description: 'A clip', content_loc: 'https://cdn.example/v.mp4' },
    ]);
    expect(fieldImages({ gallery: Array.from({ length: 1200 }, (_, i) => `https://cdn.example/${i}.jpg`) })).toHaveLength(1000);
  });
});

describe('shared core', () => {
  // src/lib/loomwork is the starters' framework-neutral core, copied: keep it identical to the Astro starter's.
  const here = resolve(__dirname, '..', '..', 'src', 'lib', 'loomwork');
  const starter = resolve(__dirname, '..', '..', '..', 'starters', 'astro', 'src', 'lib', 'loomwork');
  it.skipIf(!existsSync(starter))('matches the Astro starter', () => {
    expect(readdirSync(here).sort()).toEqual(readdirSync(starter).sort());
    for (const f of readdirSync(here)) expect(readFileSync(join(here, f), 'utf8'), f).toBe(readFileSync(join(starter, f), 'utf8'));
  });
});
