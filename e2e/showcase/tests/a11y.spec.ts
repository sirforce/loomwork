/**
 * 8. Accessibility smoke checks (no axe: @axe-core is MPL-2.0, which this project doesn't allow). Basic,
 * deterministic rules on each site's key pages: lang, one h1, image alt, labelled form controls, named links
 * and buttons, a skip link.
 */
import { test } from '../lib/fixtures';
import { check } from '../lib/record';
import { SITES } from '../lib/sites';

for (const s of SITES) {
  const paths = ['/', s.id === 'www' ? '/contact/' : '/contact', ...s.listings.slice(0, 1)];
  for (const path of paths) {
    test(`a11y ${s.id} ${path}`, async ({ page }) => {
      const url = s.base + path;
      const res = await page.goto(url);
      if ((res?.status() ?? 0) >= 400) {
        check('a11y', s.id, 'page loads', false, `status ${res?.status()}`, url);
        return;
      }
      await page.waitForTimeout(800);
      const r = await page.evaluate(() => {
        const vis = (e: Element) => {
          const h = e as HTMLElement;
          if (h.closest('[aria-hidden="true"], [hidden]')) return false;
          const rect = h.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && getComputedStyle(h).visibility !== 'hidden';
        };
        const name = (e: Element) =>
          (e.getAttribute('aria-label') ?? '').trim() ||
          (e.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim() ||
          ((e as HTMLElement).innerText ?? '').trim() ||
          (e.textContent ?? '').trim() ||
          [...e.querySelectorAll('img[alt]')].map((i) => i.getAttribute('alt')).join(' ').trim() ||
          (e.getAttribute('title') ?? '').trim();
        const controls = [...document.querySelectorAll('input, select, textarea')].filter(
          (e) => vis(e) && !['hidden', 'submit', 'button', 'reset', 'image'].includes((e as HTMLInputElement).type) && (e as HTMLInputElement).name !== 'website'
        );
        const unlabelled = controls.filter((e) => {
          const id = e.id;
          return !(
            (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) ||
            e.closest('label') ||
            e.getAttribute('aria-label') ||
            e.getAttribute('aria-labelledby') ||
            e.getAttribute('title')
          );
        });
        return {
          lang: document.documentElement.getAttribute('lang') ?? '',
          h1: document.querySelectorAll('h1').length,
          noAlt: [...document.images].filter((i) => !i.hasAttribute('alt') && vis(i)).map((i) => (i.currentSrc || i.src).slice(-80)),
          unlabelled: unlabelled.map((e) => `${e.tagName.toLowerCase()}[name=${e.getAttribute('name')}]`),
          unnamedLinks: [...document.querySelectorAll('a[href]')].filter((a) => vis(a) && !name(a)).map((a) => a.getAttribute('href')),
          unnamedButtons: [...document.querySelectorAll('button')].filter((b) => vis(b) && !name(b)).map((b) => b.outerHTML.slice(0, 80)),
          skip: !!document.querySelector('a[href="#main"], a[href="#content"], a.skip-link, a[class*="skip"]'),
        };
      });
      check('a11y', s.id, '<html lang> set', !!r.lang, 'missing', url);
      check('a11y', s.id, 'exactly one <h1>', r.h1 === 1, `${r.h1} h1`, url);
      check('a11y', s.id, 'images have an alt attribute', r.noAlt.length === 0, r.noAlt.join(' | '), url);
      check('a11y', s.id, 'form controls are labelled', r.unlabelled.length === 0, r.unlabelled.join(' | '), url);
      check('a11y', s.id, 'links have accessible names', r.unnamedLinks.length === 0, r.unnamedLinks.join(' | '), url);
      check('a11y', s.id, 'buttons have accessible names', r.unnamedButtons.length === 0, r.unnamedButtons.join(' | '), url);
      check('a11y', s.id, 'skip link present', r.skip, 'no skip link', url);
    });
  }
}
