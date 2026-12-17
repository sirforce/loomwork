/**
 * Media metadata and discovery (spec 063): a product page and a post carry an ImageObject with creditText in their
 * JSON-LD, Halcyon Hart's video hero carries a VideoObject, and the sitemaps list image entries (www's own and a
 * demo's, through its /sitemap.xml index).
 */
import { test } from '../lib/fixtures';
import type { Page } from '@playwright/test';
import { check } from '../lib/record';
import { site, type Site } from '../lib/sites';

const C = (siteId: string, name: string, ok: boolean, ev?: string, url?: string) => check('media', siteId, name, ok, ev, url);

type Node = Record<string, unknown>;

/** Every JSON-LD node on the page, nested ones included (an ImageObject inside a Product's image). */
async function jsonLdNodes(page: Page): Promise<Node[]> {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const out: Node[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      out.push(v as Node);
      Object.values(v).forEach(walk);
    }
  };
  for (const b of blocks) {
    try {
      walk(JSON.parse(b));
    } catch {
      // a broken block is reported by the crawl
    }
  }
  return out;
}

const credited = (nodes: Node[]) => nodes.filter((n) => n['@type'] === 'ImageObject' && typeof n.creditText === 'string' && n.creditText.trim());

/** The first link on a listing page that goes one level below it (a post, a product). */
async function firstChild(page: Page, s: Site, listing: string): Promise<string | null> {
  await page.goto(`${s.base}${listing}`);
  const hrefs = await page.locator('main a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  const prefix = `${new URL(page.url()).origin}${listing}/`;
  return hrefs.find((h) => h.startsWith(prefix) && h.length > prefix.length && !/^\/(page|category|tag|author)\/|^\/(cart|checkout|thanks|order)(\/|$)/.test(h.slice(prefix.length - 1)) && !h.includes('#')) ?? null;
}

test.describe('media', () => {
  const coffee = site('coffee');

  test('Ember & Oak: a product page has an ImageObject with creditText', async ({ page }) => {
    const product = await firstChild(page, coffee, '/shop');
    C(coffee.id, 'found a product', !!product, undefined, `${coffee.base}/shop`);
    if (!product) return;
    await page.goto(product);
    const nodes = await jsonLdNodes(page);
    const images = credited(nodes);
    C(coffee.id, 'product JSON-LD has an ImageObject with creditText', images.length > 0, `${nodes.length} nodes, none a credited ImageObject`, product);
    const productNode = nodes.find((n) => n['@type'] === 'Product');
    const img = productNode ? (Array.isArray(productNode.image) ? productNode.image[0] : productNode.image) : null;
    C(coffee.id, "the Product's image is an ImageObject", !!img && typeof img === 'object' && (img as Node)['@type'] === 'ImageObject', JSON.stringify(img)?.slice(0, 200), product);
  });

  test('Ember & Oak: a post has an ImageObject with creditText', async ({ page }) => {
    const post = await firstChild(page, coffee, '/journal');
    C(coffee.id, 'found a post', !!post, undefined, `${coffee.base}/journal`);
    if (!post) return;
    await page.goto(post);
    const images = credited(await jsonLdNodes(page));
    C(coffee.id, 'post JSON-LD has an ImageObject with creditText', images.length > 0, undefined, post);
    // a photo's credit names its photographer, never Loomwork as creator of someone else's photo
    const photo = images.find((i) => /^Photo:/.test(String(i.creditText)));
    if (photo) C(coffee.id, 'a photo is credited to its photographer', (photo.creator as Node | undefined)?.name !== 'Loomwork', JSON.stringify(photo.creator), post);
  });

  test('Halcyon Hart: the video hero has a VideoObject', async ({ page }) => {
    const dj = site('dj');
    const url = `${dj.base}/`;
    await page.goto(url);
    const video = (await jsonLdNodes(page)).find((n) => n['@type'] === 'VideoObject');
    C(dj.id, 'home has a VideoObject', !!video, undefined, url);
    if (!video) return;
    const lack = ['name', 'description', 'thumbnailUrl', 'contentUrl', 'uploadDate'].filter((k) => !video[k]);
    C(dj.id, 'the VideoObject has name, description, thumbnail, content URL and upload date', lack.length === 0, lack.join(', '), url);
  });

  test('www: the sitemap lists image entries', async ({ request }) => {
    const www = site('www');
    const url = `${www.base}/sitemap-0.xml`;
    const xml = await (await request.get(url)).text();
    C(www.id, 'sitemap declares the image namespace', xml.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'), xml.slice(0, 200), url);
    const n = (xml.match(/<image:image>/g) ?? []).length;
    C(www.id, 'sitemap lists images', n > 0, `${n} image entries`, url);
  });

  test('Ember & Oak: the pages sitemap lists image entries', async ({ request }) => {
    const index = `${coffee.base}/sitemap.xml`;
    const xml = await (await request.get(index)).text();
    const children = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
    const pages = children.find((c) => /pages\.xml$/.test(c)) ?? children[0];
    C(coffee.id, 'sitemap index lists child sitemaps', !!pages, xml.slice(0, 200), index);
    if (!pages) return;
    // the index may carry the public host; fetch the same path from the local site
    const local = `${coffee.base}${new URL(pages).pathname}`;
    const child = await (await request.get(local)).text();
    const n = (child.match(/<image:image>/g) ?? []).length;
    C(coffee.id, 'pages sitemap lists images', n > 0 && child.includes('xmlns:image='), `${n} image entries`, local);
  });
});
