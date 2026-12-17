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
