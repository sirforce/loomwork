// @ts-check
/**
 * A rehype plugin for the Markdown rendered from the repository (changelog, docs): links to loomwork.link that say
 * http:// become https://. GFM turns a bare "www.loomwork.link" in the text into an http:// link.
 */
const OWN = /^http:\/\/((?:[a-z0-9-]+\.)*loomwork\.link)(?=[/:?#]|$)/i;

/** @returns {(tree: any) => void} */
export function rehypeHttpsLinks() {
  /** @param {any} node */
  const visit = (node) => {
    if (node.type === 'element' && node.tagName === 'a' && typeof node.properties?.href === 'string') {
      node.properties.href = node.properties.href.replace(OWN, 'https://$1');
    }
    for (const child of node.children ?? []) visit(child);
  };
  return visit;
}
