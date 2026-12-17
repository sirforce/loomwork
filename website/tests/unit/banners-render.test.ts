/** Notification banners on www (spec 061): from the site settings, above the header, scoped by path. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ banners: undefined as unknown, fail: false }));
vi.mock('../../src/lib/cms', () => ({
  getSiteSettings: async () => {
    if (state.fail) throw new Error('CMS down');
    return { name: 'Loomwork', banners: state.banners };
  },
}));

import Base from '../../src/layouts/Base.astro';
import { GET } from '../../src/pages/lw-banners.js';
import { BANNER_SCRIPT } from '../../src/lib/loomwork/banners';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const render = (path: string) =>
  container.renderToString(Base, { props: { title: 'x', description: 'y' }, slots: { default: '<p>Hi</p>' }, request: new Request(`https://www.loomwork.link${path}`) });

const release = { id: 'release', message: 'Loomwork 1.0 is out. [Read the notes](/changelog/)', tone: 'success', scope: 'site', exclude_paths: ['/docs/*'], dismissible: true, updated_at: 'u1' };

describe('Base.astro banners', () => {
  it('renders active banners above the header and loads the script', async () => {
    state.fail = false;
    state.banners = [release];
    const html = await render('/');
    const stack = html.indexOf('<div class="lw-banners" data-lw-banners="" tabindex="-1"');
    expect(stack).toBeGreaterThan(-1);
    expect(html.indexOf('<header')).toBeGreaterThan(stack);
    expect(html).toContain('<a href="/changelog/">Read the notes</a>');
    expect(html).toContain('<script src="/lw-banners.js"></script>');
  });

  it('respects exclusions', async () => {
    state.banners = [release];
    expect(await render('/docs/quick-start/')).not.toContain('class="lw-banners"');
  });

  it('renders nothing without banners or without the CMS', async () => {
    state.banners = undefined;
    expect(await render('/')).not.toContain('lw-banners');
    state.fail = true;
    expect(await render('/')).not.toContain('lw-banners');
    state.fail = false;
  });

  it('serves the shared script', async () => {
    expect(await GET().text()).toBe(BANNER_SCRIPT);
  });
});
