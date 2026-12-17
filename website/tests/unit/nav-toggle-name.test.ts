import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// On small phones the menu button shows only its icon; its "Menu" label must stay in the accessibility tree
// (visually hidden, never display: none), or the button has no accessible name (Lighthouse button-name).
describe('menu button name', () => {
  const header = readFileSync(join(__dirname, '../../src/components/Header.astro'), 'utf8');
  it('the label is visually hidden, not removed', () => {
    const rule = header.match(/\.nav-toggle__label\s*\{[^}]*\}/g) ?? [];
    expect(rule.length).toBeGreaterThan(0);
    for (const r of rule) expect(r).not.toMatch(/display:\s*none/);
    expect(rule.join('\n')).toMatch(/clip:\s*rect\(0 0 0 0\)/);
  });
});

// Without JavaScript the button can't open anything, so two links stand in for it (lib/loomwork/nav.ts).
describe('menu without JavaScript', () => {
  const header = readFileSync(join(__dirname, '../../src/components/Header.astro'), 'utf8');
  it('renders the open and close links before the button, with the same icon and label', () => {
    const open = header.indexOf('{...fallback.open}');
    const close = header.indexOf('{...fallback.close}');
    const button = header.indexOf('data-lw-nav-toggle');
    expect(header).toContain('<header class="site-header" id="site-header" data-lw-nav');
    expect(header).toContain("navFallbackAttrs('site-header', 'site-menu')");
    expect(open).toBeGreaterThan(0);
    expect(open).toBeLessThan(close);
    expect(close).toBeLessThan(button);
    expect(header.match(/<span class="nav-toggle__label">Menu<\/span>/g)).toHaveLength(3);
    expect(header.match(/<path class="cross"/g)).toHaveLength(3);
  });

  it('CSS swaps the links for the button once the script marks the header, and opens the panel for :target', () => {
    expect(header).toMatch(/\.site-header:not\(\[data-nav-enhanced\]\) \[data-lw-nav-toggle\],\s*\.site-header\[data-nav-enhanced\] \.nav-toggle\[data-lw-nav-fallback\],\s*\.nav-toggle\[data-lw-nav-fallback='close'\] \{\s*display: none;/);
    expect(header).toContain(".site-header:not([data-nav-enhanced]):target .nav-toggle[data-lw-nav-fallback='close'] {\n    display: var(--nav-toggle-display);");
    expect(header).toContain('.site-header:is(:where(:not([data-nav-enhanced]):target), [data-nav-open]) .site-nav {');
    expect(header).not.toMatch(/\.site-header\[data-nav-open\]/);
    expect(header).toContain(".nav-toggle:is([aria-expanded='true'], [data-lw-nav-fallback='close']) .cross");
  });
});

