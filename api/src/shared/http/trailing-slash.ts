/**
 * A single page type or collection is `/v2/admin/page-types/:id` in the router, without the trailing slash every
 * other path has. Both forms are answered: the one with the slash is read as the one without.
 */
const SINGLE = /^(\/v2\/admin\/(?:page-types|collections)\/[^/?]+)\/(\?.*)?$/;

export function singleTypePath(url: string): string {
  const found = SINGLE.exec(url);
  return found ? `${found[1]}${found[2] ?? ''}` : url;
}
