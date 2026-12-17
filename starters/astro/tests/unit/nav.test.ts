/**
 * The responsive header navigation (src/lib/loomwork/nav.ts): the size class from the labels, and the menu
 * button's behaviour (aria-expanded, Esc, click outside, links, focus, scroll lock, one row vs menu), and the hand-over
 * from the no-JavaScript fallback (a link to the header, which opens the menu as the :target) to the button.
 * A tiny fake DOM keeps it free of browser dependencies. Identical in every JavaScript starter.
 */
import { describe, expect, it } from 'vitest';
import { enhanceNav, navFallbackAttrs, navFit, navToggleAttrs } from '../../src/lib/loomwork/nav';

type Listener = (e: any) => void;
class FakeTarget {
  listeners = new Map<string, Listener[]>();
  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  dispatch(type: string, e: Record<string, unknown> = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn({ type, preventDefault() {}, ...e });
  }
}
class FakeEl extends FakeTarget {
  attrs = new Map<string, string>();
  children: FakeEl[] = [];
  parentElement: FakeEl | null = null;
  classes = new Set<string>();
  props = new Map<string, string>();
  scrollWidth = 100;
  clientWidth = 100;
  constructor(public doc: FakeDoc, public tag: string, attrs: Record<string, string> = {}) {
    super();
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v);
  }
  get ownerDocument() {
    return this.doc;
  }
  append(...kids: FakeEl[]) {
    for (const k of kids) {
      k.parentElement = this;
      this.children.push(k);
    }
    return this;
  }
  getAttribute(n: string) {
    return this.attrs.get(n) ?? null;
  }
  setAttribute(n: string, v: string) {
    this.attrs.set(n, v);
  }
  removeAttribute(n: string) {
    this.attrs.delete(n);
  }
  hasAttribute(n: string) {
    return this.attrs.has(n);
  }
  contains(other: unknown): boolean {
    for (let n = other as FakeEl | null; n; n = n.parentElement) if (n === this) return true;
    return false;
  }
  closest(sel: string): FakeEl | null {
    for (let n: FakeEl | null = this; n; n = n.parentElement) if (n.matches(sel)) return n;
    return null;
  }
  matches(sel: string) {
    if (sel === 'a[href]') return this.tag === 'a' && this.attrs.has('href');
    const m = /^\[([\w-]+)\]$/.exec(sel);
    return !!m && this.attrs.has(m[1]);
  }
  querySelector(sel: string): FakeEl | null {
    for (const c of this.children) {
      if (c.matches(sel)) return c;
      const found = c.querySelector(sel);
      if (found) return found;
    }
    return null;
  }
  focus() {
    this.doc.activeElement = this;
  }
  getBoundingClientRect() {
    return { bottom: 68, top: 0, left: 0, right: 400, width: 400, height: 68 };
  }
  get classList() {
    return { add: (c: string) => this.classes.add(c), remove: (c: string) => this.classes.delete(c), contains: (c: string) => this.classes.has(c) };
  }
  get style() {
    return { setProperty: (k: string, v: string) => this.props.set(k, v) };
  }
}
class FakeWin extends FakeTarget {
  replaced: string[] = [];
  location: { hash: string; pathname: string; search: string };
  history = { state: { kept: true } as unknown, replaceState: (_s: unknown, _t: string, url: string) => this.replaced.push(url) };
  constructor(hash: string) {
    super();
    this.location = { hash, pathname: '/about', search: '?a=1' };
  }
}
class FakeDoc extends FakeTarget {
  activeElement: FakeEl | null = null;
  documentElement: FakeEl;
  defaultView: FakeWin | null = null;
  constructor() {
    super();
    this.documentElement = new FakeEl(this, 'html');
  }
}

function setup({ fits = true, hash = null as string | null, focusFallback = false } = {}) {
  const doc = new FakeDoc();
  if (hash !== null) doc.defaultView = new FakeWin(hash);
  const header = new FakeEl(doc, 'header', { id: 'site-header', 'data-lw-nav': '' });
  const row = new FakeEl(doc, 'div', { 'data-lw-nav-row': '' });
  const fallback = navFallbackAttrs('site-header', 'site-menu');
  const openLink = new FakeEl(doc, 'a', fallback.open);
  const closeLink = new FakeEl(doc, 'a', fallback.close);
  const toggle = new FakeEl(doc, 'button', { 'data-lw-nav-toggle': '', ...navToggleAttrs('site-menu') });
  const menu = new FakeEl(doc, 'nav', { 'data-lw-nav-menu': '', id: 'site-menu' });
  const list = new FakeEl(doc, 'ul', { 'data-lw-nav-list': '' });
  const link = new FakeEl(doc, 'a', { href: '/about' });
  const outside = new FakeEl(doc, 'main');
  list.append(link);
  menu.append(list);
  row.append(openLink, closeLink, toggle, menu);
  header.append(row);
  if (!fits) list.scrollWidth = 900;
  if (focusFallback) closeLink.focus();
  const cleanup = enhanceNav(header as unknown as HTMLElement);
  return { doc, header, toggle, menu, list, link, outside, openLink, closeLink, cleanup };
}

describe('navFit', () => {
  it('keeps a short menu on one row on tablets and up', () => {
    expect(navFit('Relay', ['Product', 'Pricing', 'Blog'])).toBe('sm');
  });

  it('needs a wide screen for a long menu (nine items) and a cart', () => {
    const labels = ['About us', 'Brew guides', 'Coffee subscriptions', 'Our cafés', 'Shop coffee', 'Wholesale', 'Journal', 'Frequently asked questions', 'Contact us'];
    expect(['2xl', '3xl']).toContain(navFit('Ember & Oak Coffee', labels, ['Cart']));
  });

  it('never fits an enormous menu on one row', () => {
    expect(navFit('Site', Array.from({ length: 30 }, (_, i) => `Section number ${i}`))).toBe('never');
  });
});

describe('enhanceNav', () => {
  it('server markup starts closed, controlling the menu', () => {
    expect(navToggleAttrs('m')).toEqual({ 'aria-expanded': 'false', 'aria-controls': 'm' });
  });

  it('shows one row when everything fits, the menu button when it does not', () => {
    expect(setup({ fits: true }).header.getAttribute('data-nav-compact')).toBe('false');
    expect(setup({ fits: false }).header.getAttribute('data-nav-compact')).toBe('true');
  });

  it('opens and closes with the button, locking page scroll while open', () => {
    const { doc, header, toggle } = setup({ fits: false });
    toggle.dispatch('click');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(header.hasAttribute('data-nav-open')).toBe(true);
    expect(header.props.get('--lw-nav-top')).toBe('68px');
    expect(doc.documentElement.classes.has('lw-nav-locked')).toBe(true);
    toggle.dispatch('click');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(header.hasAttribute('data-nav-open')).toBe(false);
    expect(doc.documentElement.classes.has('lw-nav-locked')).toBe(false);
  });

  it('Esc closes the menu and returns focus to the button', () => {
    const { doc, toggle, link } = setup({ fits: false });
    toggle.dispatch('click');
    link.focus();
    doc.dispatch('keydown', { key: 'Escape' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(doc.activeElement).toBe(toggle);
  });

  it('other keys leave it open', () => {
    const { doc, toggle } = setup({ fits: false });
    toggle.dispatch('click');
    doc.dispatch('keydown', { key: 'Tab' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('closes on a click outside the header, and when a link is followed', () => {
    const a = setup({ fits: false });
    a.toggle.dispatch('click');
    a.doc.dispatch('click', { target: a.outside });
    expect(a.toggle.getAttribute('aria-expanded')).toBe('false');
    const b = setup({ fits: false });
    b.toggle.dispatch('click');
    b.menu.dispatch('click', { target: b.link });
    expect(b.toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes when focus leaves the header, not when it moves inside it', () => {
    const { header, toggle, link, outside } = setup({ fits: false });
    toggle.dispatch('click');
    header.dispatch('focusout', { relatedTarget: link });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    header.dispatch('focusout', { relatedTarget: outside });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('cleanup removes the listeners and unlocks the page', () => {
    const { doc, toggle, cleanup } = setup({ fits: false });
    toggle.dispatch('click');
    cleanup();
    expect(doc.documentElement.classes.has('lw-nav-locked')).toBe(false);
    toggle.dispatch('click');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('without JavaScript (the fallback) and the hand-over to the button', () => {
  it('the fallback is a link that targets the header (opens) and one that targets the menu (closes), named for screen readers', () => {
    expect(navFallbackAttrs('site-header', 'site-menu')).toEqual({
      open: { href: '#site-header', 'data-lw-nav-fallback': 'open' },
      close: { href: '#site-menu', 'data-lw-nav-fallback': 'close', 'aria-label': 'Close menu' },
    });
    expect(navFallbackAttrs('h', 'm', 'Fermer le menu').close['aria-label']).toBe('Fermer le menu');
  });

  it('marks the header enhanced, so CSS hides the links and shows the button; cleanup undoes it', () => {
    const { header, cleanup } = setup({ fits: false });
    expect(header.hasAttribute('data-nav-enhanced')).toBe(true);
    cleanup();
    expect(header.hasAttribute('data-nav-enhanced')).toBe(false);
  });

  it('a menu the fallback opened (#site-header) stays open, now as the button, and the hash goes', () => {
    const { doc, header, toggle } = setup({ fits: false, hash: '#site-header', focusFallback: true });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(header.hasAttribute('data-nav-open')).toBe(true);
    expect(doc.defaultView?.replaced).toEqual(['/about?a=1']);
    expect(doc.activeElement).toBe(toggle);
  });

  it('on a one-row header the hash goes but nothing opens', () => {
    const { doc, toggle } = setup({ fits: true, hash: '#site-header' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(doc.defaultView?.replaced).toEqual(['/about?a=1']);
  });

  it('re-measuring while the menu is open measures the one-row layout, not the open panel, so it stays open', () => {
    const { doc, header, list, toggle } = setup({ fits: false, hash: '#site-header' });
    // The open panel stacks the links, so they would "fit" if it were measured.
    Object.defineProperty(list, 'scrollWidth', { get: () => (header.hasAttribute('data-nav-open') ? 100 : 900) });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    doc.defaultView?.dispatch('resize');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(header.hasAttribute('data-nav-open')).toBe(true);
    expect(header.getAttribute('data-nav-compact')).toBe('true');
  });

  it('a theme that always shows the button (minimal header) gets the hand-over too, and re-measuring keeps it open', () => {
    const doc = new FakeDoc();
    doc.defaultView = new FakeWin('#site-header');
    const header = new FakeEl(doc, 'header', { id: 'site-header', 'data-lw-nav': '' });
    const toggle = Object.assign(new FakeEl(doc, 'button', { 'data-lw-nav-toggle': '', ...navToggleAttrs('site-menu') }), { getClientRects: () => [{}] });
    const menu = new FakeEl(doc, 'nav', { 'data-lw-nav-menu': '', id: 'site-menu' });
    header.append(new FakeEl(doc, 'div', { 'data-lw-nav-row': '' }).append(toggle, menu.append(new FakeEl(doc, 'ul', { 'data-lw-nav-list': '' }))));
    enhanceNav(header as unknown as HTMLElement);
    expect(header.getAttribute('data-nav-compact')).toBe('false'); // the links would fit, but CSS shows the button
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    doc.defaultView?.dispatch('resize');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('the hand-over survives an immediate cleanup and re-run on the same header (React strict mode), once', () => {
    const { doc, header, toggle, cleanup } = setup({ fits: false, hash: '#site-header' });
    cleanup();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(doc.defaultView?.replaced).toEqual(['/about?a=1']);
    doc.defaultView!.location.hash = '';
    const again = enhanceNav(header as unknown as HTMLElement);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    again();
    enhanceNav(header as unknown as HTMLElement);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('leaves other hashes alone', () => {
    const { doc, toggle } = setup({ fits: false, hash: '#site-menu' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(doc.defaultView?.replaced).toEqual([]);
  });
});
