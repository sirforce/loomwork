/** `npx @loomwork-cms/mcp --help` once printed nothing and waited for a client forever. */
import { describe, it, expect } from 'vitest';
import { usageFor } from '../src/usage.js';

describe('command line of the stdio server', () => {
  it('prints usage for --help and -h, naming every setting and how to add it to an agent', () => {
    for (const flag of ['--help', '-h']) {
      const text = usageFor([flag], '0.1.0')!;
      for (const word of ['LOOMWORK_API_URL', 'LOOMWORK_READ_TOKEN', 'LOOMWORK_WRITE_TOKEN', 'LOOMWORK_MCP_MAX_RESULT_CHARS', 'claude mcp add', 'npx -y @loomwork-cms/mcp']) expect(text).toContain(word);
      expect(text).toMatch(/development environment/i);
    }
  });

  it('prints the version for --version and -v', () => {
    expect(usageFor(['--version'], '0.1.0')).toBe('0.1.0');
    expect(usageFor(['-v'], '1.2.3')).toBe('1.2.3');
  });

  it('says so when given something it does not know, instead of starting silently', () => {
    expect(usageFor(['serve'], '0.1.0')).toMatch(/Unknown argument "serve"/);
  });

  it('starts the server when given nothing', () => {
    expect(usageFor([], '0.1.0')).toBeNull();
  });
});
