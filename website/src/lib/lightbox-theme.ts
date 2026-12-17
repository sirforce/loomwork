/**
 * Browser half of src/lib/lightbox-site.ts, kept free of imports so the page script stays small: point themed
 * lightbox links (`data-lightbox-light`, `data-lightbox-dark`) at the variant the theme shows.
 */
type Theme = 'light' | 'dark';

/** The URL of a themed link for a theme. */
export function themedHref(link: { light: string; dark: string | null }, theme: Theme): string {
  return theme === 'dark' && link.dark ? link.dark : link.light;
}

type AttrEl = Pick<Element, 'getAttribute' | 'setAttribute' | 'hasAttribute'>;

/** Point every themed lightbox link at the variant of `theme` (a switched-off link keeps it for later). */
export function syncThemedLinks(theme: Theme, root: ParentNode = document): void {
  for (const a of Array.from(root.querySelectorAll('a[data-lightbox-dark]')) as unknown as AttrEl[]) {
    const href = themedHref({ light: a.getAttribute('data-lightbox-light') ?? '', dark: a.getAttribute('data-lightbox-dark') }, theme);
    a.setAttribute(a.hasAttribute('data-lightbox-off') ? 'data-lightbox-href' : 'href', href);
  }
}
