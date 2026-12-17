import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// A checkbox's error showed beside it, one word per line, and nothing marked the checkbox: errors sit under their
// field at full width, the field gets a bar, checkboxes an outline.
describe('form error styles', () => {
  const css = readFileSync(join(__dirname, '../../src/styles/global.css'), 'utf8');
  it('the consent field stacks its error under the checkbox', () => {
    expect(css).not.toMatch(/\.lw-choice,\s*\.lw-consent\s*\{[^}]*inline-flex/);
    expect(css).toMatch(/\.lw-consent\s*\{[^}]*display:\s*grid/);
  });
  it('marks the field and the checkbox that need attention', () => {
    expect(css).toMatch(/\.lw-field:has\(\[aria-invalid='true'\]\)\s*\{[^}]*border-left/);
    expect(css).toMatch(/input\[type='checkbox'\]\[aria-invalid='true'\][^{]*\{[^}]*outline:/);
  });
});
