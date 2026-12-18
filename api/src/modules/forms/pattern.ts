/**
 * Run an author-supplied RegExp against visitor input with a hard timeout (Node only).
 * packages/forms stays free of Node imports; this is the API-side ReDoS guard (M4).
 */
import { Script, createContext } from 'node:vm';
import { isSafeAuthorPattern, PATTERN_INPUT_MAX } from '@loomwork-cms/forms';

const TIMEOUT_MS = 50;

/**
 * Test `pattern` against `value`. Returns false when the pattern is unsafe, the input is too long,
 * the match fails, or the run exceeds TIMEOUT_MS.
 */
export function testAuthorPattern(pattern: string, value: string): boolean {
  if (!isSafeAuthorPattern(pattern)) return false;
  if (value.length > PATTERN_INPUT_MAX) return false;
  try {
    const script = new Script('re.test(input)');
    const context = createContext({ re: new RegExp(pattern), input: value });
    return script.runInContext(context, { timeout: TIMEOUT_MS }) === true;
  } catch {
    return false;
  }
}
