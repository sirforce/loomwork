/**
 * Which text a share card can draw (spec 070). A character none of the fallback fonts has would be drawn as an
 * empty box, so a text that has one gets no card.
 *
 * What the fonts cover is read from the fonts themselves (their character maps), once per process: the font
 * packages ship subsets, and a table of Unicode blocks written by hand claimed arrows and symbols they do not
 * have.
 */
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cmapRanges, woffTable } from './woff.js';

/** The fonts every card falls back to, whatever the theme (see fonts.ts). */
export const COVERAGE_PACKAGES = ['inter', 'noto-sans-arabic', 'noto-sans-hebrew', 'noto-emoji'];

type Range = [number, number];

/** Characters that draw nothing and need no glyph: joiners, direction marks, variation selectors, emoji tags. */
const INVISIBLE: Range[] = [
  [0x00ad, 0x00ad],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xe0020, 0xe007f],
];

const RTL: Range[] = [
  [0x0590, 0x08ff],
  [0xfb1d, 0xfdff],
  [0xfe70, 0xfefc],
];

const within = (ranges: Range[], cp: number): boolean => ranges.some(([a, b]) => cp >= a && cp <= b);

function merge(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: Range[] = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

let covered: Range[] | null = null;

/** Every code point one of the fallback fonts has a glyph for, as sorted, merged ranges. */
export function fontCoverage(): Range[] {
  if (covered) return covered;
  const require = createRequire(import.meta.url);
  const ranges: Range[] = [];
  for (const name of COVERAGE_PACKAGES) {
    const files = join(dirname(require.resolve(`@fontsource/${name}/package.json`)), 'files');
    // Both weights hold the same characters: one is enough
    for (const file of readdirSync(files)) {
      if (!file.endsWith('-400-normal.woff')) continue;
      const cmap = woffTable(readFileSync(join(files, file)), 'cmap');
      if (cmap) ranges.push(...cmapRanges(cmap));
    }
  }
  covered = merge(ranges);
  return covered;
}

function inCoverage(cp: number): boolean {
  const ranges = fontCoverage();
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const [start, end] = ranges[mid]!;
    if (cp < start) high = mid - 1;
    else if (cp > end) low = mid + 1;
    else return true;
  }
  return false;
}

/** The first character the bundled fonts cannot draw, or null when the whole text can be drawn. */
export function unsupportedCharacter(text: string): string | null {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x20 || within(INVISIBLE, cp)) continue;
    if (!inCoverage(cp)) return ch;
  }
  return null;
}

/** Whether a text has anything to see: a title of spaces, joiners or direction marks alone has not. */
export function hasVisibleText(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (!/\s/u.test(ch) && !within(INVISIBLE, cp)) return true;
  }
  return false;
}

/** Base direction: that of the first letter with a direction (the rule browsers use for dir="auto"). */
export function direction(text: string): 'ltr' | 'rtl' {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (within(RTL, cp)) return 'rtl';
    if (/\p{L}/u.test(ch)) return 'ltr';
  }
  return 'ltr';
}

/**
 * One line of plain text: control characters and line breaks become spaces, runs of spaces collapse, cut at
 * `max`. A text with nothing to see (only spaces and invisible characters) is the empty string.
 */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const flat = value.replace(/[\u0000-\u001f\u007f-\u009f\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!hasVisibleText(flat)) return '';
  const chars = [...flat];
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : flat;
}

/** Escape text for the layout engine's markup. */
export function escapeMarkup(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
