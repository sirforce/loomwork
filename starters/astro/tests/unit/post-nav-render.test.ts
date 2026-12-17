/**
 * Blog posts: previous / next links at the bottom (src/lib/loomwork/post-nav.ts, tested in the Next.js starter),
 * and the post body as a lightbox scope.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import PageBody from '../../src/components/PageBody.astro';
import { buildPageModel } from '@/lib/loomwork/page-model';
import { resolveRoute } from '@/lib/loomwork/routing';
import { fixture, SAMPLE_SETS } from '../fixtures';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

describe.each(SAMPLE_SETS.filter((s) => fixture(s).posts.length > 2))('%s', (slug) => {
  const f = fixture(slug);
  const render = async (postSlug: string) => {
    const model = await buildPageModel(f.index, resolveRoute(f.index, `${f.index.postsBase}/${postSlug}`)!, f.ds);
    if (model?.view !== 'post') throw new Error('not a post');
    return { model, html: await container.renderToString(PageBody, { props: { model } }) };
  };

  it('links to the older (rel=prev) and newer (rel=next) post after the body and author', async () => {
    const { model, html } = await render(f.posts[1]!.slug);
    expect(model.nav.previous?.title).toBe(f.posts[2]!.title);
    expect(model.nav.next?.title).toBe(f.posts[0]!.title);
    expect(html).toContain('<nav class="post-nav" aria-label="More posts">');
    expect(html).toContain(`<a class="post-nav__link" href="${model.nav.previous!.href}" rel="prev">`);
    expect(html).toContain(`<a class="post-nav__link" href="${model.nav.next!.href}" rel="next">`);
    expect(html.indexOf('class="post-nav"')).toBeGreaterThan(html.indexOf('post__body'));
  });

  it('the newest post has no next link', async () => {
    const { html } = await render(f.posts[0]!.slug);
    expect(html).toContain('post-nav__item--previous');
    expect(html).not.toContain('post-nav__item--next');
  });

  it('the post body is a lightbox scope and its images link to their full size', async () => {
    const withImage = f.posts.find((p) => /<img\b[^>]*alt="[^"]+"/.test(p.body ?? '')) ?? f.posts[0]!;
    const { html } = await render(withImage.slug);
    expect(html).toMatch(/<div class="prose post__body" data-lightbox-scope[ >]/);
    if (withImage.body?.includes('<img')) expect(html).toMatch(/post__body[^]*<a class="lw-lightbox-link" href="[^"]+" data-lightbox="auto"/);
  });
});
