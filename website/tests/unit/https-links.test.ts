import { describe, expect, it } from 'vitest';
import { rehypeHttpsLinks } from '../../src/integrations/https-links.mjs';

const link = (href: string) => ({ type: 'element', tagName: 'a', properties: { href }, children: [] });

describe('rehypeHttpsLinks', () => {
  it('upgrades http links to our own hosts (GFM turns a bare www.loomwork.link into http://)', () => {
    const tree = { type: 'root', children: [{ type: 'element', tagName: 'p', properties: {}, children: [link('http://www.loomwork.link/'), link('http://loomwork.link/docs/'), link('http://example.com/'), link('/docs/')] }] };
    rehypeHttpsLinks()(tree);
    const hrefs = (tree.children[0] as { children: Array<{ properties: { href: string } }> }).children.map((c) => c.properties.href);
    expect(hrefs).toEqual(['https://www.loomwork.link/', 'https://loomwork.link/docs/', 'http://example.com/', '/docs/']);
  });
});
